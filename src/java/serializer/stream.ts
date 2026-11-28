import {InputObjectStream, OutputObjectStream} from 'java.io';
import {GenericJObject, JClass} from './interfaces';
import {decodeModifiedUtf8, encodeModifiedUtf8} from './modified-utf8';

const TC_STRING = 0x74;
const TC_LONGSTRING = 0x7c;

/** the parts of java.io 2.4.0's OutputStream internals that write strings */
interface OutputInternals {
    out: {put(value: Buffer | number): void, putUInt16(value: number): void, putInt64(value: number): void}
    _newHandle(obj: unknown): void
}

/** the parts of java.io 2.4.0's InputStream internals that read strings */
interface InputInternals {
    in: {read(length: number): Buffer, getUInt16(): number, getLong(): {toNumber(): number}}
}

/**
 * java.io writes and reads strings as standard UTF-8; Java uses modified UTF-8 (see modified-utf8.ts).
 * These subclasses replace the three methods that convert strings.
 */
class ModifiedUtf8OutputStream extends OutputObjectStream {}
Object.assign(ModifiedUtf8OutputStream.prototype, {
    // class and field names
    _writeUTF(this: OutputInternals, str: string): void {
        const bytes = encodeModifiedUtf8(str);
        if (bytes.length > 0xffff) {
            throw new Error('UTFDataFormatException');
        }
        this.out.putUInt16(bytes.length);
        this.out.put(bytes);
    },
    // String objects
    _writeString(this: OutputInternals, str: string): void {
        const bytes = encodeModifiedUtf8(str);
        this._newHandle(str);
        if (bytes.length <= 0xffff) {
            this.out.put(TC_STRING);
            this.out.putUInt16(bytes.length);
        } else {
            this.out.put(TC_LONGSTRING);
            this.out.putInt64(bytes.length);
        }
        this.out.put(bytes);
    },
});

class ModifiedUtf8InputStream extends InputObjectStream {}
Object.assign(ModifiedUtf8InputStream.prototype, {
    _readUTFString(this: InputInternals, isLong: boolean): string {
        const length = isLong ? this.in.getLong().toNumber() : this.in.getUInt16();
        return decodeModifiedUtf8(this.in.read(length));
    },
});

/** Deserialize a Java object graph (Java Object Serialization Stream Protocol), as plain values. */
export function readJavaObject(buf: Buffer): unknown {
    return new ModifiedUtf8InputStream(buf, false).readObject();
}

/**
 * Serialize a Java object graph to bytes (Java Object Serialization Stream Protocol).
 *
 * Works around three problems with java.io 2.4.0's OutputObjectStream:
 *  - `writeObject()` returns a copy of the stream's initial 1 MiB buffer. Once the output outgrows it,
 *    the underlying ByteBuffer moves to a larger allocation, so everything past 1 MiB came back as zeros:
 *    larger `.a3s/sync` files were written corrupt, without any error. We read from the ByteBuffer instead.
 *  - java.io only back-references a class descriptor if it is the same object. Our serializers create a
 *    fresh `$class` per object, which re-emitted every descriptor for every node (2-3x the size Java writes).
 *    Identical descriptors are now shared, so each class is described once, like Java does.
 *  - it writes strings as standard UTF-8, which Java can't read for characters outside the Basic Multilingual
 *    Plane (ex. emoji in a file name or event description).
 */
export function writeJavaObject(obj: GenericJObject): Buffer {
    shareClassDescriptors(obj);
    const stream = new ModifiedUtf8OutputStream();
    stream.writeObject(obj);

    return stream.out.copy();
}

function shareClassDescriptors(root: GenericJObject): void {
    const canonical = new Map<string, JClass<any>>();
    const seen = new Set<object>();
    const share = (desc: JClass<any>): JClass<any> => {
        const key = JSON.stringify(desc);
        const existing = canonical.get(key);
        if (existing) {
            return existing;
        }
        canonical.set(key, desc);
        return desc;
    };
    const visit = (value: unknown): void => {
        if (!value || typeof value !== 'object' || seen.has(value)) {
            return;
        }
        seen.add(value);
        const obj = value as Partial<GenericJObject>;
        if (obj.$class) {
            obj.$class = share(obj.$class);
        }
        Object.values(obj.$ || {}).forEach(visit);
        if (obj._$ && typeof obj._$ === 'object') {
            Object.values(obj._$).forEach(visit);
        }
    };
    visit(root);
}
