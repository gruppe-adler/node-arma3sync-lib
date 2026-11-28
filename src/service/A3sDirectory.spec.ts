import {existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync} from 'fs';
import {tmpdir} from 'os';
import {readFileSync} from 'fs';
import {A3sSyncTreeDirectoryDto, stripCircularReferences} from '../model/a3sSync';
import {A3sDirectory} from './A3sDirectory';
import {A3sEventsDto} from '../model/A3sEventsDto';
import {A3sServerInfoDto} from '../model/A3sServerInfoDto';
import {A3sChangelogsDto} from '../model/A3sChangelogsDto';
import {A3sAutoconfigDto} from '../dto/A3sAutoconfigDto';
import {SyncTreeBranch} from '../model/SyncTreeBranch';

const a3sExamplesDir = __dirname + '/../../resources/test/repo/.a3s';
const testSyncJsonFile = __dirname + '/../../resources/test/sync-deserialized.json';
const testEventsJsonFile = __dirname + '/../../resources/test/events-deserialized.json';
const testServerInfoJsonFile = __dirname + '/../../resources/test/serverinfo-deserialized.json';
const testChangelogJsonFile = __dirname + '/../../resources/test/changelog-deserialized.json';
const testAutoconfigJsonFile = __dirname + '/../../resources/test/autoconfig-deserialized.json';

Error.stackTraceLimit = 50;

function addParents(obj: any) {
    obj.parent = null;
    Object.getOwnPropertyNames(obj).forEach(name => {
        if (obj[name] && typeof obj[name] === 'object') {
            addParents(obj[name]);
            obj[name].parent = obj;
        }
    });
}

function getExampleSync(withParent: boolean = false): A3sSyncTreeDirectoryDto {
    const exampleSync = JSON.parse(readFileSync(testSyncJsonFile).toString());
    if (withParent) {
        addParents(exampleSync);
    }
    return exampleSync
}

function getExampleEvents(): A3sEventsDto {
    return JSON.parse(readFileSync(testEventsJsonFile).toString());
}

function getExampleServerInfo(): A3sServerInfoDto {
    const exampleServerInfo = JSON.parse(readFileSync(testServerInfoJsonFile).toString()) as A3sServerInfoDto;
    exampleServerInfo.buildDate = new Date(exampleServerInfo.buildDate);

    return exampleServerInfo;
}

function getExampleChangelogs(): A3sChangelogsDto {
    const changelogs = JSON.parse(readFileSync(testChangelogJsonFile).toString()) as A3sChangelogsDto;
    changelogs.list.forEach(changelog => {
        changelog.buildDate = new Date(changelog.buildDate);
    });

    return changelogs;
}

function getExampleAutoconfig(): A3sAutoconfigDto {
    return JSON.parse(readFileSync(testAutoconfigJsonFile).toString()) as A3sAutoconfigDto;
}


describe(A3sDirectory.name, () => {
    const examplesDirectory = new A3sDirectory(a3sExamplesDir);
    describe('setEvents', () => {
        it('aaand saving events will produce the same file again', (done) => {
            const access = new A3sDirectory('/tmp');
            const expectedFile = readFileSync(a3sExamplesDir + '/events');
            const expectedSize = expectedFile.length;
            const events: A3sEventsDto = getExampleEvents();
            access.setEvents(events).then(() => {
                const actualFile = readFileSync('/tmp/events');
                expect(actualFile.length).toBeGreaterThan(expectedSize / 2);
                expect(actualFile.length).toBeLessThan(expectedSize * 2);

                access.getEvents().then(writtenAndReReadEvents => {
                    expect(writtenAndReReadEvents).toEqual(events);
                    done();
                });
            });
        });
    });
    describe('getEvents', () => {
        it('gets events from example file', (done) => {
            examplesDirectory.getEvents().then(events => {
                expect(events).toHaveProperty('list');
                expect(events.list.length).toBeGreaterThan(0);
                expect(events.list[0].name).toBe('foo');
                expect(events.list[1].name).toBe('event 2');
                expect(events.list[1].addonNames).toStrictEqual({'@tfar_autoswitch': false, GM: false});
                done();
            });
        });
    });

    describe('getRawSync', function () {
        it('reads the example sync file', async () => {
            const sync: A3sSyncTreeDirectoryDto = await examplesDirectory.getRawSync();

            stripCircularReferences(sync);

            expect(sync).toEqual(getExampleSync());
        })
    });

    describe('getSync', () => {
        it('skips on the /racine as root name', async () => {
            const sync: SyncTreeBranch = await examplesDirectory.getSync();
            expect(sync.name).toBe('');
            expect(sync.path).toBe('');
            expect(sync.branches['@tfar_autoswitch'].name).toBe('@tfar_autoswitch');
            expect(sync.branches['@tfar_autoswitch'].path).toBe('/@tfar_autoswitch');
        });
    });

    describe('setSync', () => {
        it('nicely puts everything into the dto etc', async () => {
            const sync: SyncTreeBranch = await examplesDirectory.getSync();

            const dtoTree = sync.toDto();

            expect(dtoTree).toEqual(getExampleSync());

        });
    });

    describe('setRawSync', () => {
        it('works', (done) => {
            const access = new A3sDirectory('/tmp');
            access.setRawSync(getExampleSync()).then(() => {
                // re-read to check
                access.getRawSync().then((writtenSync) => {
                    stripCircularReferences(writtenSync);
                    expect(writtenSync).toEqual(getExampleSync());
                    done();
                });
            });
        });
    });

    describe('getServerInfo', () => {
        it('does shit', async () => {
            const serverInfo = await examplesDirectory.getServerInfo();
            expect(serverInfo).toEqual(getExampleServerInfo());

        });
    });
    describe('setServerInfo', () => {
        it('does shit', async () => {
            const access = new A3sDirectory('/tmp');
            const serverInfo: A3sServerInfoDto = getExampleServerInfo();

            await access.setServerInfo(serverInfo);
            const reReadServerInfo = await access.getServerInfo();
            expect(reReadServerInfo).toEqual(getExampleServerInfo());
        });
    });

    describe('setChangelogs', () => {
        it('writes changelog entries', async () => {
            const access = new A3sDirectory('/tmp');
            const changelogs: A3sChangelogsDto = getExampleChangelogs();

            await access.setChangelogs(changelogs);
            const reReadChangelog = await access.getChangelogs();
            expect(reReadChangelog).toEqual(getExampleChangelogs());
        });
    });

    describe('setAutoconfig', () => {
        it('writes autoconfig, defaulting validateSSLCertificate to true', async () => {
            const access = new A3sDirectory('/tmp');
            const autoconfig = getExampleAutoconfig();
            expect(autoconfig.protocole.validateSSLCertificate).toBeUndefined();
            await access.setAutoconfig(autoconfig);
            const reReadAutoconfig = await access.getAutoconfig();
            const expected = getExampleAutoconfig();
            expect(reReadAutoconfig).toEqual({...expected, protocole: {...expected.protocole, validateSSLCertificate: true}});
        });
    });
});

describe(A3sDirectory.name + ' (writing to a fresh directory)', () => {
    let a3sPath: string;

    beforeEach(() => {
        a3sPath = mkdtempSync(`${tmpdir()}/arma3sync-lib-a3s-`) + '/.a3s';
    });

    it('creates the directory if it does not exist', () => {
        expect(existsSync(a3sPath)).toBe(false);
        new A3sDirectory(a3sPath);
        expect(existsSync(a3sPath)).toBe(true);
    });

    it('setEvents keeps addon and userconfig folder names', async () => {
        const events: A3sEventsDto = {list: [{
            name: 'training',
            description: 'tuesday',
            addonNames: {'@ace': true, '@cba': false},
            userconfigFolderNames: {'ace': true, 'tfar': false},
        }]};
        const directory = new A3sDirectory(a3sPath);

        await directory.setEvents(events);

        expect(await directory.getEvents()).toEqual(events);
    });

    it('setEvents writes missing userconfig folder names as empty', async () => {
        const directory = new A3sDirectory(a3sPath);

        await directory.setEvents({list: [{name: 'x', description: '', addonNames: {}, userconfigFolderNames: null as any}]});

        expect((await directory.getEvents()).list[0].userconfigFolderNames).toEqual({});
    });

    it('writes characters outside the BMP so that they read back unchanged', async () => {
        const events: A3sEventsDto = {list: [{
            name: 'Op 🎉',
            description: 'é ü 🎉 \0 ' + '𝄞'.repeat(20000), // long enough for a TC_LONGSTRING
            addonNames: {'@ünï cödé': true},
            userconfigFolderNames: {},
        }]};
        const directory = new A3sDirectory(a3sPath);

        await directory.setEvents(events);

        expect(await directory.getEvents()).toEqual(events);
    });

    it('is initialized once it has a serverinfo', async () => {
        const directory = new A3sDirectory(a3sPath);
        expect(await directory.isInitialized()).toBe(false);

        await directory.setServerInfo({
            revision: 0, buildDate: new Date(), numberOfFiles: 0, totalFilesSize: 0, hiddenFolderPaths: [],
            numberOfConnections: 1, noPartialFileTransfer: false, repositoryContentUpdated: false, compressedPboFilesOnly: false,
        });

        expect(await directory.isInitialized()).toBe(true);
    });

    it('leaves no temporary files behind', async () => {
        const directory = new A3sDirectory(a3sPath);

        await directory.setEvents({list: []});
        await directory.setEvents({list: []});

        expect(readdirSync(a3sPath)).toEqual(['events']);
    });

    it('removes the temporary file and rejects when the file cannot be replaced', async () => {
        const directory = new A3sDirectory(a3sPath);
        // a non-empty directory where the file should go: rename fails on every platform
        mkdirSync(`${a3sPath}/events`);
        writeFileSync(`${a3sPath}/events/blocker`, '');

        await expect(directory.setEvents({list: []})).rejects.toThrow();
        expect(readdirSync(a3sPath)).toEqual(['events']);
    });

    it('setSync writes a sync tree that getSync reads back', async () => {
        const sync = SyncTreeBranch.fromSyncTreeRoot(getExampleSync());
        const directory = new A3sDirectory(a3sPath);

        await directory.setSync(sync);

        expect(await directory.getSync()).toEqual(sync);
    });
});

describe(A3sDirectory.name + ' with strings written by ArmA3Sync', () => {
    it('reads characters outside the BMP (modified UTF-8)', async () => {
        // written by ArmA3Sync 1.6.92's own classes (A3SFilesAccessor.write)
        const events = await new A3sDirectory(__dirname + '/../../resources/test/a3s-java-unicode').getEvents();

        expect(events.list[0].name).toBe('Op 🎉');
        expect(events.list[0].description).toBe('é ü 🎉');
    });
});

describe(A3sDirectory.name + ' with an autoconfig written by ArmA3Sync 1.7', () => {
    const a3s17Dir = __dirname + '/../../resources/test/a3s-1.7';

    it('reads validateSSLCertificate', async () => {
        const autoconfig = await new A3sDirectory(a3s17Dir).getAutoconfig();

        expect(autoconfig.repositoryName).toBe('[A] Gruppe Adler');
        expect(autoconfig.protocole.validateSSLCertificate).toBe(true);
        expect(autoconfig.protocole.protocolType.name).toBe('HTTP');
    });

    it('writes it back unchanged', async () => {
        const autoconfig = await new A3sDirectory(a3s17Dir).getAutoconfig();
        const target = new A3sDirectory(mkdtempSync(`${tmpdir()}/arma3sync-lib-a3s17-`));

        await target.setAutoconfig(autoconfig);

        expect(await target.getAutoconfig()).toEqual(autoconfig);
    });
});
