import {mkdirSync, mkdtempSync, symlinkSync, writeFileSync} from 'fs';
import {tmpdir} from 'os';
import {join} from 'path';
import {enterDirectory, escapesRepository, listDirectory} from './fs';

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

describe(enterDirectory.name, () => {
    it('detects a symlink to an ancestor, but allows two links to the same folder', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'a3s-loop-'));
        mkdirSync(`${dir}/@a/addons`, {recursive: true});
        mkdirSync(`${dir}/shared`);
        symlinkSync(dir, `${dir}/@a/loop`, 'junction');
        symlinkSync(`${dir}/shared`, `${dir}/@a/one`, 'junction');
        symlinkSync(`${dir}/shared`, `${dir}/@a/two`, 'junction');

        const root = (await enterDirectory(dir, new Set()))!;
        const a = (await enterDirectory(`${dir}/@a`, root))!;

        expect(a.size).toBe(2);
        expect(await enterDirectory(`${dir}/@a/loop`, a)).toBeNull();
        expect(await enterDirectory(`${dir}/@a/one`, a)).not.toBeNull();
        expect(await enterDirectory(`${dir}/@a/two`, a)).not.toBeNull();
    });
});
