import {UpdateResult, ZSyncGenerationService} from './ZSyncGenerationService';
import {readdirSync} from 'fs';
import {existsSync, utimesSync, mkdirSync, symlinkSync, writeFileSync, promises as fsPromises} from 'fs';
import {zsyncmake} from './zsyncmake';

const stoneAge = new Date('1981-10-11');
const notOld = new Date('1996-12-30');


async function prepareFixture(): Promise<string> {
    const tmp = `/tmp/${Math.random()}`;
    await fsPromises.cp(__dirname + '/../../../resources/test/zsync-mock-fs', tmp, {recursive: true});
    // real zsync files are never empty (empty ones get rewritten)
    for (const zsync of ['does-not-need-update.zsync', 'does-not-need-update2.zsync', 'foo/bar/needs-update.zsync']) {
        writeFileSync(`${tmp}/${zsync}`, 'zsync');
    }
    utimesSync(`${tmp}/does-not-need-update`, stoneAge, stoneAge);
    utimesSync(`${tmp}/does-not-need-update.zsync`, stoneAge, stoneAge);
    utimesSync(`${tmp}/does-not-need-update2`, stoneAge, stoneAge);
    utimesSync(`${tmp}/does-not-need-update2.zsync`, notOld, notOld);
    utimesSync(`${tmp}/foo/missing`, stoneAge, stoneAge);
    utimesSync(`${tmp}/foo/orphaned.zsync`, stoneAge, stoneAge);
    utimesSync(`${tmp}/foo/bar/needs-update.zsync`, stoneAge, stoneAge);
    utimesSync(`${tmp}/foo/bar/needs-update`, notOld, notOld);

    return tmp;
}

describe(ZSyncGenerationService.name, () => {

    let args: IArguments[];
    beforeEach(() => {
        args = [];
    });

    describe('writeSingle', () => {

        it('passes correct value to zsyncmake', (done) => {
            let service = new ZSyncGenerationService(
                'http://foo',
                '/var/lib/foo',
                function () {
                    args.push(arguments);
                    return Promise.resolve();
                },
            );
            service.writeSingle('/@mod/x.pbo').then(() => {
                expect(args).toHaveLength(1);
                expect(args[0]).toHaveLength(1);
                expect(args[0][0]).toEqual('/@mod/x.pbo');
                done();
            });
        });
        it('fails when the command fails', async () => {
            let service = new ZSyncGenerationService(
                'http://foo',
                '/var/lib/foo',
                function () {
                    args.push(arguments);
                    return Promise.reject({stdout: ['aaaah'], stderr: []});
                },
            );
            await expect(service.writeSingle('/@mod/x.pbo')).rejects.toEqual({stdout: ['aaaah'], stderr: []});
        });
        it('refuses paths that escape the repository', async () => {
            const zsyncmake = jest.fn();
            const service = new ZSyncGenerationService('http://foo', '/var/lib/foo', zsyncmake);

            await expect(service.writeSingle('/@mod/../../etc/passwd')).rejects.toThrow('dont try to escape the repository');
            expect(zsyncmake).not.toHaveBeenCalled();
        });
        it('accepts file names that contain two dots', async () => {
            const zsyncmake = jest.fn();
            const service = new ZSyncGenerationService('http://foo', '/var/lib/foo', zsyncmake);

            await service.writeSingle('/@mod/addons/foo..bar.pbo');
            expect(zsyncmake).toHaveBeenCalledWith('/@mod/addons/foo..bar.pbo');
        });
    });
    describe('clearAll', () => {

        it('recursively deletes everything named *.zsync', async () => {
            const dir = await prepareFixture();

            let service = new ZSyncGenerationService(
                'http://foo',
                dir,
                zsyncmake,
            );

            const nDeleted = await service.clear('/');

            expect(nDeleted).toBe(4);

            expect(readdirSync(`${dir}/`)).toEqual(['does-not-need-update', 'does-not-need-update2', 'foo']);
            expect(readdirSync(`${dir}/foo`)).toEqual(['bar', 'missing']);
            expect(readdirSync(`${dir}/foo/bar`)).toEqual(['needs-update']);

        });

        it('follows symlinked directories', async () => {
            const dir = await prepareFixture();
            mkdirSync(`${dir}-target`);
            writeFileSync(`${dir}-target/l.pbo.zsync`, 'zsync');
            symlinkSync(`${dir}-target`, `${dir}/@linked`, 'junction');

            const nDeleted = await new ZSyncGenerationService('http://foo', dir, zsyncmake).clear('/');

            expect(nDeleted).toBe(5);
            expect(existsSync(`${dir}-target/l.pbo.zsync`)).toBe(false);
        });
    });

    describe('update', () => {

        let service: ZSyncGenerationService;
        let dir: string;
        beforeEach(async () => {
            dir = await prepareFixture();
            service = new ZSyncGenerationService(
                'http://foo',
                dir,
                function () {
                    args.push(arguments);
                    return Promise.resolve({stdout: [], stderr: []});
                },
            );
        });

        it('returns good create/update/delete/skip counts', async () => {
            const counts = await service.update();
            expect(counts).toEqual(new UpdateResult(1, 1, 1, 2));
        });
        it('updates files older than certain date', async () => {
            await service.update();
            expect(args[0]).toContain('/foo/bar/needs-update');
        });
        it('generates missing files', async () => {
            await service.update();
            expect(args[1]).toContain('/foo/missing');

        });
        it('rewrites the zsync of a changed file, even if it looks up to date', async () => {
            // ex. replaced by an older copy of the file: mv from a staging folder, rsync -a, unzip
            const counts = await service.update('', new Set(['/does-not-need-update']));

            expect(counts).toEqual(new UpdateResult(1, 2, 1, 1));
            expect(args.map(argset => argset[0])).toContain('/does-not-need-update');
        });
        it('passes changed files on to subdirectories', async () => {
            writeFileSync(`${dir}/foo/bar/up-to-date`, '');
            writeFileSync(`${dir}/foo/bar/up-to-date.zsync`, 'zsync');
            utimesSync(`${dir}/foo/bar/up-to-date`, stoneAge, stoneAge);

            const counts = await service.update('', new Set(['/foo/bar/up-to-date']));

            expect(counts).toEqual(new UpdateResult(1, 2, 1, 2));
            expect(args.map(argset => argset[0])).toContain('/foo/bar/up-to-date');
        });
        it('rewrites empty zsync files', async () => {
            writeFileSync(`${dir}/does-not-need-update.zsync`, '');
            utimesSync(`${dir}/does-not-need-update.zsync`, notOld, notOld);

            const counts = await service.update();

            expect(counts).toEqual(new UpdateResult(1, 2, 1, 1));
            expect(args.map(argset => argset[0])).toContain('/does-not-need-update');
        });
        it('creates zsync files only for files that are in the sync', async () => {
            writeFileSync(`${dir}/foo/x.pbo.zip`, 'zip');
            writeFileSync(`${dir}/foo/x.pbo.zip.zsync`, 'zsync');
            writeFileSync(`${dir}/foo/y.zsync.bak`, 'backup');

            const counts = await service.update();

            expect(counts).toEqual(new UpdateResult(1, 1, 2, 2));
            expect(args.map(argset => argset[0])).not.toEqual(expect.arrayContaining(['/foo/x.pbo.zip']));
            expect(existsSync(`${dir}/foo/x.pbo.zip.zsync`)).toBe(false);
        });
        it('skips symlinks to parent folders', async () => {
            symlinkSync(dir, `${dir}/foo/loop`, 'junction');

            const counts = await service.update();

            expect(counts).toEqual(new UpdateResult(1, 1, 1, 2));
            // 3 zsync files are left after the update (the orphaned one was deleted), each counted once
            expect(await new ZSyncGenerationService('http://foo', dir, zsyncmake).clear('')).toBe(3);
        });
        it('follows symlinked directories and files', async () => {
            mkdirSync(`${dir}-target/addons`, {recursive: true});
            writeFileSync(`${dir}-target/addons/l.pbo`, 'l');
            symlinkSync(`${dir}-target`, `${dir}/@linked`, 'junction');
            writeFileSync(`${dir}-shared.bikey`, 'key');
            symlinkSync(`${dir}-shared.bikey`, `${dir}/foo/shared.bikey`, 'file');
            symlinkSync(`${dir}-does-not-exist`, `${dir}/foo/dangling`, 'file');

            const counts = await service.update();

            expect(counts).toEqual(new UpdateResult(3, 1, 1, 2));
            expect(args.map(argset => argset[0])).toEqual(expect.arrayContaining(['/@linked/addons/l.pbo', '/foo/shared.bikey']));
        });
        it('does *not* walk into the .a3s directory, because that would be stupid', async () => {
            mkdirSync(dir + '/.a3s');
            writeFileSync(dir + '/.a3s/autoconfig', 'foo content');
            await service.update();
            expect(args.every(argset => {
                return argset[0].indexOf('.a3s') === -1;
            })).toBeTruthy();
        });
    });
});

describe(UpdateResult.name, () => {
    it('adds up counts', () => {
        expect(new UpdateResult(1, 2, 3, 4).add(new UpdateResult(10, 20, 30, 40))).toEqual(new UpdateResult(11, 22, 33, 44));
    });

    it('compares counts', () => {
        expect(new UpdateResult(1, 2, 3, 4).equals(new UpdateResult(1, 2, 3, 4))).toBe(true);
        expect(new UpdateResult(1, 2, 3, 4).equals(new UpdateResult(1, 2, 3, 5))).toBe(false);
        expect(UpdateResult.Created.equals(new UpdateResult(1, 0, 0, 0))).toBe(true);
    });
});

describe(ZSyncGenerationService.name + ' with the filesystem root as repo path', () => {
    it.each(['', '/'])('refuses to clear or update %j', async (repoPath) => {
        const service = new ZSyncGenerationService('http://foo', repoPath, jest.fn());

        await expect(service.clear('')).rejects.toThrow('repo path is filesystem root');
        await expect(service.update()).rejects.toThrow('repo path is filesystem root');
    });
});
