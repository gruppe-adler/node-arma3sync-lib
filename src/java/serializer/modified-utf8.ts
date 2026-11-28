/**
 * "Modified UTF-8", the string encoding of Java serialization (java.io.DataOutput#writeUTF).
 * It differs from standard UTF-8 in two ways:
 *  - characters outside the Basic Multilingual Plane (ex. emoji) are written as their two UTF-16
 *    surrogates, 3 bytes each, instead of one 4-byte sequence;
 *  - U+0000 is written as the two bytes C0 80.
 * Java rejects standard 4-byte sequences (UTFDataFormatException), and Node decodes the surrogate
 * bytes as U+FFFD.
 */
export function encodeModifiedUtf8(str: string): Buffer {
    let length = 0;
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        length += (c >= 0x01 && c <= 0x7f) ? 1 : (c <= 0x7ff ? 2 : 3);
    }

    const buf = Buffer.allocUnsafe(length);
    let pos = 0;
    for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        if (c >= 0x01 && c <= 0x7f) {
            buf[pos++] = c;
        } else if (c <= 0x7ff) {
            buf[pos++] = 0xc0 | (c >> 6);
            buf[pos++] = 0x80 | (c & 0x3f);
        } else {
            buf[pos++] = 0xe0 | (c >> 12);
            buf[pos++] = 0x80 | ((c >> 6) & 0x3f);
            buf[pos++] = 0x80 | (c & 0x3f);
        }
    }

    return buf;
}

/**
 * Decodes modified UTF-8 (see `encodeModifiedUtf8`). Also accepts standard 4-byte UTF-8 sequences, which
 * earlier versions of this library wrote, so those files can still be read (and are fixed on the next write).
 */
export function decodeModifiedUtf8(buf: Buffer): string {
    const units: number[] = [];
    let pos = 0;
    const continuation = (): number => {
        const b = buf[pos++];
        if (b === undefined || (b & 0xc0) !== 0x80) {
            throw new Error(`malformed modified UTF-8 at byte ${pos - 1}`);
        }
        return b & 0x3f;
    };

    while (pos < buf.length) {
        const b = buf[pos++];
        if (b < 0x80) {
            units.push(b);
        } else if ((b & 0xe0) === 0xc0) {
            units.push(((b & 0x1f) << 6) | continuation());
        } else if ((b & 0xf0) === 0xe0) {
            units.push(((b & 0x0f) << 12) | (continuation() << 6) | continuation());
        } else if ((b & 0xf8) === 0xf0) {
            const codePoint = ((b & 0x07) << 18) | (continuation() << 12) | (continuation() << 6) | continuation();
            const offset = codePoint - 0x10000;
            units.push(0xd800 | (offset >> 10), 0xdc00 | (offset & 0x3ff));
        } else {
            throw new Error(`malformed modified UTF-8 at byte ${pos - 1}`);
        }
    }

    // in chunks: String.fromCharCode(...units) overflows the stack for very long strings
    let str = '';
    for (let i = 0; i < units.length; i += 0x8000) {
        str += String.fromCharCode(...units.slice(i, i + 0x8000));
    }
    return str;
}
