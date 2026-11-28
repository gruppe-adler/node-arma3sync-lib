import {execFile, spawnSync} from 'child_process';
import {createHash} from 'crypto';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'fs';
import {tmpdir} from 'os';
import {join} from 'path';
import {gzipSync} from 'zlib';
import {zsyncmakeWithExecFile} from './zsyncmake';

const hasZsyncmake = spawnSync('zsyncmake', ['-V']).status === 0;

function header(zsyncFile: string): Record<string, string> {
    const text = readFileSync(zsyncFile).toString('latin1');
    const lines = text.slice(0, text.indexOf('\n\n')).split('\n');
    return Object.fromEntries(lines.map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
}

// runs the real zsyncmake; installed in CI on Linux, skipped where it is missing
(hasZsyncmake ? describe : describe.skip)('zsyncmake (real)', () => {
    let repo: string;
    beforeEach(() => {
        repo = mkdtempSync(join(tmpdir(), 'a3s-zsyncmake-'));
        mkdirSync(join(repo, '@mod x/addons'), {recursive: true});
    });

    it.each([
        ['a regular file', 'big file.pbo', Buffer.alloc(100000, 'x')],
        // without -Z, zsyncmake describes the decompressed content, which the ArmA3Sync client rejects
        ['a gzip file, as it is', 'data.gz', gzipSync(Buffer.alloc(100000, 'y'))],
    ])('describes %s in a format the ArmA3Sync client reads', async (_, name, content) => {
        const file = join(repo, '@mod x/addons', name);
        writeFileSync(file, content);

        await zsyncmakeWithExecFile(`/@mod x/addons/${name}`, execFile, 'http://foo', repo);

        const zsync = header(`${file}.zsync`);
        expect(zsync['Filename']).toBe(name);
        expect(zsync['Length']).toBe(String(content.length));
        expect(zsync['SHA-1']).toBe(createHash('sha1').update(content).digest('hex'));
        expect(zsync['URL']).toBe(`http://foo/@mod x/addons/${name}`);
        expect(Object.keys(zsync).filter(key => key.startsWith('Z-') || key === 'Safe' || key === 'Recompress')).toEqual([]);
    });
});
