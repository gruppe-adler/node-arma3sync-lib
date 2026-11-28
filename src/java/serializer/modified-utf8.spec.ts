import {decodeModifiedUtf8, encodeModifiedUtf8} from './modified-utf8';

describe(encodeModifiedUtf8.name, () => {
    it.each([
        ['ascii', 'abc', '616263'],
        ['two-byte characters', 'é', 'c3a9'],
        ['three-byte characters', '€', 'e282ac'],
        ['NUL as two bytes', '\0', 'c080'],
        // U+1F389 is the surrogate pair D83C DF89, written as two 3-byte sequences
        ['characters outside the BMP as surrogate pairs', '🎉', 'eda0bcedbe89'],
    ])('encodes %s', (_, str, hex) => {
        expect(encodeModifiedUtf8(str).toString('hex')).toBe(hex);
    });
});

describe(decodeModifiedUtf8.name, () => {
    it.each(['', 'abc', 'é ü €', '\0', 'Op 🎉 𝄞', '@ünï cödé'])('reverses encoding of %j', (str) => {
        expect(decodeModifiedUtf8(encodeModifiedUtf8(str))).toBe(str);
    });

    it('also reads standard 4-byte UTF-8, as written by earlier versions', () => {
        expect(decodeModifiedUtf8(Buffer.from('Op 🎉', 'utf8'))).toBe('Op 🎉');
    });

    it('decodes long strings', () => {
        const str = 'é🎉'.repeat(50000);
        expect(decodeModifiedUtf8(encodeModifiedUtf8(str))).toBe(str);
    });

    it.each([
        ['a lone continuation byte', '80'],
        ['a truncated sequence', 'e282'],
        ['an invalid lead byte', 'ff'],
    ])('rejects %s', (_, hex) => {
        expect(() => decodeModifiedUtf8(Buffer.from(hex, 'hex'))).toThrow('malformed modified UTF-8');
    });
});
