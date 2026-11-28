import {mkdirSync, mkdtempSync, symlinkSync, writeFileSync} from 'fs';
import {tmpdir} from 'os';
import {join} from 'path';
import {escapesRepository, listDirectory} from './fs';

describe(listDirectory.name, () => {
    it('resolves symlinks to what they point at', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'a3s-fs-'));
        mkdirSync(`${dir}/dir`);
        writeFileSync(`${dir}/file`, 'x');
        symlinkSync(`${dir}/dir`, `${dir}/linkToDir`, 'junction');
        symlinkSync(`${dir}/file`, `${dir}/linkToFile`, 'file');
        symlinkSync(`${dir}/does-not-exist`, `${dir}/dangling`, 'file');

        const entries = await listDirectory(dir);

        expect(entries.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
            {name: 'dangling', kind: 'other'},
            {name: 'dir', kind: 'directory'},
            {name: 'file', kind: 'file'},
            {name: 'linkToDir', kind: 'directory'},
            {name: 'linkToFile', kind: 'file'},
        ]);
    });

    it('rejects when the directory cannot be read', async () => {
        await expect(listDirectory(join(tmpdir(), 'does-not-exist-' + Math.random()))).rejects.toMatchObject({code: 'ENOENT'});
    });
});

describe(escapesRepository.name, () => {
    it.each([
        ['/..', true],
        ['/@mod/../../etc/passwd', true],
        ['/@mod\\..\\..\\Windows', true],
        ['..', true],
        ['/@mod/addons/foo..bar.pbo', false],
        ['/@mod/...', false],
        ['/@mod/..hidden', false],
        ['/@mod/addons/x.pbo', false],
    ])('%j: %j', (path, expected) => {
        expect(escapesRepository(path)).toBe(expected);
    });
});
