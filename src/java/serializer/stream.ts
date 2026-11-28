import {OutputObjectStream} from 'java.io';
import {GenericJObject, JClass} from './interfaces';

/**
 * Serialize a Java object graph to bytes (Java Object Serialization Stream Protocol).
 *
 * Works around two problems with java.io 2.4.0's OutputObjectStream:
 *  - `writeObject()` returns a copy of the stream's initial 1 MiB buffer. Once the output outgrows it,
 *    the underlying ByteBuffer moves to a larger allocation, so everything past 1 MiB came back as zeros:
 *    larger `.a3s/sync` files were written corrupt, without any error. We read from the ByteBuffer instead.
 *  - java.io only back-references a class descriptor if it is the same object. Our serializers create a
 *    fresh `$class` per object, which re-emitted every descriptor for every node (2-3x the size Java writes).
 *    Identical descriptors are now shared, so each class is described once, like Java does.
 */
export function writeJavaObject(obj: GenericJObject): Buffer {
    shareClassDescriptors(obj);
    const stream = new OutputObjectStream();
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
