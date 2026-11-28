import {InputObjectStream} from 'java.io';
import {writeJavaObject} from './stream';
import {java as serializers} from './implementation';
import {serializeA3sSyncTreeDirectory} from '../A3sSyncTreeDirectory';
import {A3sSyncTreeDirectoryDto, A3sSyncTreeLeafDto} from '../../model/a3sSync';
import {GenericJObject} from './interfaces';

function read(buffer: Buffer): any {
    return new InputObjectStream(buffer, false).readObject();
}

function countOccurrences(buffer: Buffer, text: string): number {
    let count = 0;
    for (let i = buffer.indexOf(text); i !== -1; i = buffer.indexOf(text, i + 1)) {
        count++;
    }
    return count;
}

function leaf(name: string): A3sSyncTreeLeafDto {
    return {name, sha1: `sha1-of-${name}`, size: 1, compressedSize: 0, compressed: false, deleted: false, updated: false};
}

function directory(name: string, list: (A3sSyncTreeDirectoryDto | A3sSyncTreeLeafDto)[]): A3sSyncTreeDirectoryDto {
    return {name, list, markAsAddon: false, hidden: false, deleted: false, updated: false};
}

describe(writeJavaObject.name, () => {
    it('writes output larger than 1 MiB completely', () => {
        // java.io's own writeObject() returns zeros past its initial 1 MiB buffer
        const strings = Array.from({length: 20}, (_, i) => `${i}`.padEnd(60000, 'x'));
        const buffer = writeJavaObject(serializers.util.ArrayList(strings, s => s));

        expect(buffer.length).toBeGreaterThan(1 << 20);
        expect(read(buffer)).toEqual(strings);
    });

    it('describes each class only once', () => {
        const dto = directory('racine', [
            directory('@mod1', [leaf('a.pbo'), leaf('b.pbo')]),
            directory('@mod2', [leaf('c.pbo'), directory('addons', [leaf('d.pbo')])]),
        ]);
        const buffer = writeJavaObject(serializeA3sSyncTreeDirectory(dto));

        expect(countOccurrences(buffer, 'fr.soe.a3s.domain.repository.SyncTreeLeaf')).toBe(1);
        expect(countOccurrences(buffer, 'fr.soe.a3s.domain.repository.SyncTreeDirectory')).toBe(1);
        expect(countOccurrences(buffer, 'java.util.ArrayList')).toBe(1);

        const result = read(buffer);
        expect(result.list[1].list[1].list[0].sha1).toBe('sha1-of-d.pbo');
        expect(result.list[1].list[1].list[0].parent).toBe(result.list[1].list[1]);
    });

    it('keeps differing descriptors of the same class apart', () => {
        const withUid = (uid: string): GenericJObject => ({
            $: {},
            $class: {name: 'some.Clazz', serialVersionUID: uid, flags: 2, fields: [], superClass: null},
        });
        const buffer = writeJavaObject(serializers.util.ArrayList([withUid('1'), withUid('2')], o => o));

        expect(countOccurrences(buffer, 'some.Clazz')).toBe(2);
    });
});

describe(writeJavaObject.name + ' with oversized names', () => {
    it('refuses class names longer than Java allows', () => {
        const obj: GenericJObject = {$: {}, $class: {name: 'x'.repeat(0x10000), serialVersionUID: '1', flags: 2, fields: [], superClass: null}};

        expect(() => writeJavaObject(obj)).toThrow('UTFDataFormatException');
    });
});
