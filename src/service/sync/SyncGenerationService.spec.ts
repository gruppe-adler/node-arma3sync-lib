import {SyncGenerationService} from './SyncGenerationService';
import {readFileSync, unlinkSync, symlinkSync} from 'fs';
import {resolve} from 'path';
import {SyncTreeBranch} from '../../model/SyncTreeBranch';
import {getLogger, setLogger} from '../../config';

const a3sExampleModsDir = __dirname + '/../../../resources/test/repo';
const testSyncJsonFile = __dirname + '/../../../resources/test/sync-deserialized.json';
const exampleSync = JSON.parse(readFileSync(testSyncJsonFile).toString());

describe(SyncGenerationService.name, () => {
    describe('generateSync', function () {
        const service = new SyncGenerationService(a3sExampleModsDir);
        const generatingSync = service.generateSync();
        it('walks the directory tree', async () => {
            const sync = await generatingSync;

            expect(sync).toBeTruthy();
            expect(sync.isAddon).toBeFalsy();
            expect(sync.name).toBe('');
            expect(Object.keys(sync.branches)).toHaveLength(2);
            expect(sync.branches['@tfar_autoswitch'].name).toBe('@tfar_autoswitch');
            const tfar = sync.branches['@tfar_autoswitch'] as SyncTreeBranch;
            expect(tfar.isAddon).toBe(true);
            const addons = tfar.branches['addons'] as SyncTreeBranch;
            expect(addons).toBeInstanceOf(SyncTreeBranch);
            expect(addons.isAddon).toBe(false);
        });
        it('follows symlinks!', async () => {
            const sync = await generatingSync;

            expect(sync).toBeTruthy();
            expect(sync.branches['@symlinkedMod']).toBeInstanceOf(SyncTreeBranch);
            expect(sync.branches['@symlinkedMod'].name).toBe('@symlinkedMod');
            expect(sync.branches['@symlinkedMod'].isAddon).toBe(true);
            expect(sync.branches['@symlinkedMod'].branches['addons'].name).toBe('addons');
        });
        it('follows symlinks and correctly sha1s an empty file to "0" (yeah thats stupid)', async () => {
            const sync = await generatingSync;

            expect(sync).toBeTruthy();
            expect(sync.branches['@symlinkedMod'].name).toBe('@symlinkedMod');
            expect(sync.branches['@symlinkedMod'].branches['addons'].leaves['foo'].sha1).toBe("0");
        });
        it('lists & checksums files', async () => {
            const sync: SyncTreeBranch = await generatingSync;
            const addons = sync.branches['@tfar_autoswitch'].branches['addons'];
            expect(addons).toBeInstanceOf(SyncTreeBranch);
            expect(addons.leaves['tfar_autoswitch.pbo'].name).toEqual("tfar_autoswitch.pbo");
            expect(addons.leaves['tfar_autoswitch.pbo'].sha1).toBe("ee33a9355460a034896ba06a545fdae14e54c70f");
            expect(addons.leaves['tfar_autoswitch.pbo'].size).toBe(2144);
            const modCpp = sync.branches['@tfar_autoswitch'].leaves['mod.cpp'];
            expect(modCpp.size).toBe(192);
            expect(modCpp.sha1).toBe("fbfdc8d4006332b93c0a1bc913f96346919ea576");

        });
        it('perfectly reproduces the test file', async () => {
            const sync = await generatingSync;
            expect(sync).toEqual(SyncTreeBranch.fromSyncTreeRoot(exampleSync));
        });
        it('declares an empty file to have a sha1 of "0" (yes thats how Arma3Sync does it)', async () => {
            const sync = await generatingSync;
            const tfar = sync.branches['@tfar_autoswitch'];
            const emptyFile = tfar.leaves['emptyFile.md'];

            expect(emptyFile.size).toBe(0);
            expect(emptyFile.sha1).toBe("0");
        });
    });
    describe('generateSync#brokenLink', () => {
        beforeEach(() => {
            symlinkSync('/tmp/i-most-definitely-do-not-exist' + Math.random(), `${a3sExampleModsDir}/@doesNotExist`);
        });
        afterEach(() => {
            unlinkSync(`${a3sExampleModsDir}/@doesNotExist`);
        });
        it('does not fail if symlink target does not exist', async () => {
            const service = new SyncGenerationService(a3sExampleModsDir);
            await expect(service.generateSync()).resolves.toBeTruthy();
        });
        it('follows symlinks with an absolute target', async () => {
            const link = `${a3sExampleModsDir}/@absoluteLink`;
            symlinkSync(resolve(a3sExampleModsDir, '../symlinkedMod'), link, 'junction');
            try {
                const sync = await new SyncGenerationService(a3sExampleModsDir).generateSync();

                expect(sync.branches['@absoluteLink']).toBeInstanceOf(SyncTreeBranch);
                expect(sync.branches['@absoluteLink'].isAddon).toBe(true);
            } finally {
                unlinkSync(link);
            }
        });
        it('follows symlinks to files', async () => {
            const target = resolve(a3sExampleModsDir, '../symlinkedMod/addons/foo');
            const link = `${a3sExampleModsDir}/@tfar_autoswitch/linked.bikey`;
            symlinkSync(target, link, 'file');
            try {
                const sync = await new SyncGenerationService(a3sExampleModsDir).generateSync();
                const linked = sync.branches['@tfar_autoswitch'].leaves['linked.bikey'];

                expect(linked.path).toBe('/@tfar_autoswitch/linked.bikey');
                expect(linked.addon).toBe('@tfar_autoswitch');
                expect(linked.sha1).toBe('0');
            } finally {
                unlinkSync(link);
            }
        });
        it('does not list symlink target that does not exist', async () => {
            const service = new SyncGenerationService(a3sExampleModsDir);
            const sync = await service.generateSync();

            expect(sync.branches['@doesNotExist']).toBeFalsy();
        });
    });
});

describe(SyncGenerationService.name + ' errors', () => {
    const defaultLogger = getLogger();

    afterEach(() => {
        setLogger(defaultLogger);
    });

    it('requires partial sync paths to start with a slash', () => {
        const service = new SyncGenerationService(a3sExampleModsDir);

        expect(() => service.generatePartialSync('@tfar_autoswitch')).toThrow('subdir needs to be absolute');
    });

    it('logs and rejects when a directory cannot be read', async () => {
        const logger = {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()};
        setLogger(logger);
        const service = new SyncGenerationService(a3sExampleModsDir);

        await expect(service.generatePartialSync('/does-not-exist')).rejects.toMatchObject({code: 'ENOENT'});
        expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('ENOENT'));
    });
});

describe('defaultHashConcurrency', () => {
    const original = process.env.UV_THREADPOOL_SIZE;

    afterEach(() => {
        if (original === undefined) {
            delete process.env.UV_THREADPOOL_SIZE;
        } else {
            process.env.UV_THREADPOOL_SIZE = original;
        }
    });

    function loadDefault(): number {
        let value: number | undefined;
        jest.isolateModules(() => {
            value = require('./SyncGenerationService').defaultHashConcurrency;
        });
        return value!;
    }

    it.each([
        [undefined, 4],
        ['8', 8],
        ['0', 4],
        ['not a number', 4],
    ])('is %j -> %i', (uvThreadpoolSize, expected) => {
        if (uvThreadpoolSize === undefined) {
            delete process.env.UV_THREADPOOL_SIZE;
        } else {
            process.env.UV_THREADPOOL_SIZE = uvThreadpoolSize;
        }

        expect(loadDefault()).toBe(expected);
    });
});
