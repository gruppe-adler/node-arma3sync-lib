import {RepoBuildService} from './RepoBuildService';
import {A3sDirectory} from './A3sDirectory';
import {SyncGenerationService} from './sync/SyncGenerationService';
import {UpdateResult, ZSyncGenerationService} from './zsync/ZSyncGenerationService';
import {A3sServerInfoDto} from '../model/A3sServerInfoDto';
import {A3sChangelogsDto} from '../model/A3sChangelogsDto';
import {SyncTreeBranch} from '../model/SyncTreeBranch';
import {SyncTreeLeaf} from '../model/SyncTreeLeaf';
import {SyncComparisonService} from './sync/SyncComparisonService';
import {Changelogs} from '../model/Changelogs';
import {A3sEventsDto} from '../model/A3sEventsDto';
import {A3sAutoconfigDto} from '../dto/A3sAutoconfigDto';

/** what reading a file that does not exist rejects with */
const noFile = () => Promise.reject(Object.assign(new Error('ENOENT: no such file'), {code: 'ENOENT'}));

const publicURL = 'http://foo';
const repoName = 'arma3sync';

const oldServerInfo: A3sServerInfoDto = {
    revision: 1,
    buildDate: new Date('1970-01-01'),
    numberOfFiles: 42,
    totalFilesSize: 137,
    noPartialFileTransfer: false,
    numberOfConnections: 3,
    hiddenFolderPaths: [],
    repositoryContentUpdated: false,
    compressedPboFilesOnly: false,
};

describe(RepoBuildService.name, () => {

    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('update', () => {
        it('uses zsyncservice to walk over everything', async () => {
            const a3sDirectory = {
                getAutoconfig: jest.fn(noFile),
                setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
                getSync: jest.fn(() => Promise.resolve(new SyncTreeBranch('', '', false, {}, {}))),
                setSync: jest.fn(() => Promise.resolve()),
                getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                setServerInfo: jest.fn(() => Promise.resolve()),
                getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
                getEvents: jest.fn(() => Promise.resolve({list: []} as A3sEventsDto)),
                setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
                setChangelogs: jest.fn(() => Promise.resolve()),
            };
            const expectedSyncTree: SyncTreeBranch = new SyncTreeBranch('', '', false, {
                    '@cba' : new SyncTreeBranch('@cba', '/@cba', true, {}, {
                        'cba.file': new SyncTreeLeaf('cba.file', '@cba', '/@cba/cba.file', 'sha1', 1337)
                    }),
                    '@ace': new SyncTreeBranch('@ace', '/@ace', true, {}, {
                        'ace.file': new SyncTreeLeaf('ace.file', '@ace', '/@ace/ace.file', 'sha1', 42)
                    }),
                } ,{});

            const syncGenerationService = {
                generateSync: jest.fn(() => Promise.resolve(expectedSyncTree))
            };

            const expectedZsyncResult = new UpdateResult(1, 3, 3, 7);
            const zsyncGenerationService = {
                update: jest.fn(() => Promise.resolve(expectedZsyncResult))
            };
            const syncComparisonService = new SyncComparisonService();

            const now = Date.now();
            const repoBuildService = new RepoBuildService(
                a3sDirectory as unknown as A3sDirectory,
                syncGenerationService as unknown as SyncGenerationService,
                zsyncGenerationService as unknown as ZSyncGenerationService,
                syncComparisonService,
                publicURL,
                repoName,
            );

            const updateResult = await repoBuildService.update();
            expect(updateResult.zsyncUpdateInfo).toEqual(expectedZsyncResult);
            expect(zsyncGenerationService.update.mock.calls).toHaveLength(1);
            // new and changed files get their zsync rewritten even if their mtime looks older
            expect(zsyncGenerationService.update.mock.calls[0]).toEqual(['', new Set(['/@cba/cba.file', '/@ace/ace.file'])]);

            expect(updateResult.syncUpdateInfo).toEqual(expectedSyncTree);
            expect(syncGenerationService.generateSync.mock.calls).toHaveLength(1);
            expect(syncGenerationService.generateSync.mock.calls[0]).toHaveLength(0);

            expect(a3sDirectory.setSync.mock.calls).toHaveLength(1);
            expect(a3sDirectory.setSync.mock.calls[0]).toEqual([expectedSyncTree]);
            expect(a3sDirectory.setServerInfo.mock.calls).toHaveLength(1);
            expect(a3sDirectory.setServerInfo.mock.calls[0]).toHaveLength(1);

            // @ts-ignore
            const newServerInfo = a3sDirectory.setServerInfo.mock.calls[0][0] as A3sServerInfoDto;
            expect(newServerInfo.revision).toEqual(2);
            expect(newServerInfo.buildDate.valueOf()).toBeGreaterThanOrEqual(now);
            expect(newServerInfo.numberOfConnections).toBe(3);
            expect(newServerInfo.totalFilesSize).toBe(1379);
            expect(newServerInfo.numberOfFiles).toBe(2);
            expect(newServerInfo.repositoryContentUpdated).toBe(true);

            expect(updateResult.serverInfo).toEqual(newServerInfo);

            // @ts-ignore
            const changelogs = a3sDirectory.setChangelogs.mock.calls[0][0] as A3sChangelogsDto;
            expect(changelogs).toBeInstanceOf(Changelogs);
            expect(changelogs.list).toHaveLength(1);
            const newChangelog = changelogs.list[0];
            expect(newChangelog.revision).toBe(2);
            expect(newChangelog.newAddons).toEqual(['@cba', '@ace']);
            expect(newChangelog.addons).toEqual(['@cba', '@ace']);
            expect(newChangelog.updatedAddons).toEqual([]);
            expect(newChangelog.deletedAddons).toEqual([]);
            // only new mods, no changed ones: the launcher must still report an update
            expect(newChangelog.contentUpdated).toBe(true);

        });

        it('writes serverinfo only after sync and changelogs are written', async () => {
            const written: string[] = [];
            const write = (name: string) => jest.fn(async () => {
                await new Promise(resolve => setTimeout(resolve, 10));
                written.push(name);
            });
            const a3sDirectory = {
                getAutoconfig: jest.fn(noFile),
                setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
                getSync: jest.fn(() => Promise.resolve(SyncTreeBranch.root({}, {}))),
                setSync: write('sync'),
                getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                setServerInfo: jest.fn(async () => { written.push('serverinfo'); }),
                getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
                getEvents: jest.fn(() => Promise.resolve({list: []} as A3sEventsDto)),
                setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
                setChangelogs: write('changelogs'),
            };
            await new RepoBuildService(
                a3sDirectory as unknown as A3sDirectory,
                {generateSync: () => Promise.resolve(SyncTreeBranch.root({}, {}))} as unknown as SyncGenerationService,
                {update: () => Promise.resolve(new UpdateResult())} as unknown as ZSyncGenerationService,
                new SyncComparisonService(),
                publicURL,
                repoName,
            ).update();

            expect(written).toHaveLength(3);
            expect(written[2]).toBe('serverinfo');
        });

        describe('events', () => {
            const mod = (name: string) => new SyncTreeBranch(name, '/' + name, true, {}, {});
            const event = (addonNames: {[name: string]: boolean}) => ({name: 'ev', description: 'd', addonNames, userconfigFolderNames: {cfg: true}});

            async function build(events: A3sEventsDto) {
                const a3sDirectory = {
                    getAutoconfig: jest.fn(noFile),
                    setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
                    getSync: jest.fn(() => Promise.resolve(SyncTreeBranch.root({}, {}))),
                    setSync: jest.fn(() => Promise.resolve()),
                    getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                    setServerInfo: jest.fn(() => Promise.resolve()),
                    getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
                    setChangelogs: jest.fn(() => Promise.resolve()),
                    getEvents: jest.fn(() => Promise.resolve(events)),
                    setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
                };
                await new RepoBuildService(
                    a3sDirectory as unknown as A3sDirectory,
                    {generateSync: () => Promise.resolve(SyncTreeBranch.root({'@ace': mod('@ace'), '@cba': mod('@cba')}, {}))} as unknown as SyncGenerationService,
                    {update: () => Promise.resolve(new UpdateResult())} as unknown as ZSyncGenerationService,
                    new SyncComparisonService(),
                    publicURL,
                    repoName,
                ).update();
                return a3sDirectory.setEvents;
            }

            it('removes addons that are no longer in the repository, like ArmA3Sync', async () => {
                const setEvents = await build({list: [event({'@ace': true, '@gone': false}), event({'@cba': false})]});

                expect(setEvents).toHaveBeenCalledWith({list: [event({'@ace': true}), event({'@cba': false})]});
            });

            it('does not rewrite events if all their addons still exist', async () => {
                const setEvents = await build({list: [event({'@ace': true, '@cba': false})]});

                expect(setEvents).not.toHaveBeenCalled();
            });
        });

        describe('content updated flag', () => {
            const leaf = (name: string, sha1: string) => new SyncTreeLeaf(name, '', `/${name}`, sha1, 1);
            const tree = (...leaves: SyncTreeLeaf[]) => SyncTreeBranch.root({}, Object.fromEntries(leaves.map(l => [l.name, l])));

            async function build(oldSync: SyncTreeBranch, newSync: SyncTreeBranch) {
                const a3sDirectory = {
                    getAutoconfig: jest.fn(noFile),
                    setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
                    getSync: jest.fn(() => Promise.resolve(oldSync)),
                    setSync: jest.fn(() => Promise.resolve()),
                    getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo, repositoryContentUpdated: true})),
                    setServerInfo: jest.fn((_serverInfo: A3sServerInfoDto) => Promise.resolve()),
                    getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
                    getEvents: jest.fn(() => Promise.resolve({list: []} as A3sEventsDto)),
                    setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
                    setChangelogs: jest.fn((_changelogs: A3sChangelogsDto) => Promise.resolve()),
                };
                const zsyncGenerationService = {update: jest.fn((_path: string, _changed: Set<string>) => Promise.resolve(new UpdateResult()))};
                await new RepoBuildService(
                    a3sDirectory as unknown as A3sDirectory,
                    {generateSync: () => Promise.resolve(newSync)} as unknown as SyncGenerationService,
                    zsyncGenerationService as unknown as ZSyncGenerationService,
                    new SyncComparisonService(),
                    publicURL,
                    repoName,
                ).update();
                return {
                    serverInfo: a3sDirectory.setServerInfo.mock.calls[0][0],
                    changelog: a3sDirectory.setChangelogs.mock.calls[0][0].list[0],
                    changedFiles: zsyncGenerationService.update.mock.calls[0][1],
                };
            }

            it.each([
                ['nothing changed', tree(leaf('a', '1')), false],
                ['a file outside of any addon changed', tree(leaf('a', '2')), true],
                ['a file was added', tree(leaf('a', '1'), leaf('b', '1')), true],
                ['a file was removed', tree(), true],
            ])('is set correctly when %s', async (_, newSync, expected) => {
                const {serverInfo, changelog} = await build(tree(leaf('a', '1')), newSync);

                expect(serverInfo.repositoryContentUpdated).toBe(expected);
                expect(changelog.contentUpdated).toBe(expected);
            });

            it('passes only changed files to the zsync update', async () => {
                const {changedFiles} = await build(tree(leaf('a', '1'), leaf('b', '1')), tree(leaf('a', '1'), leaf('b', '2'), leaf('c', '1')));

                expect(changedFiles).toEqual(new Set(['/b', '/c']));
            });
        });

        it('updates isAddon correctly when addons folder is added to mod', async () => {
            const initialSyncTree: SyncTreeBranch = new SyncTreeBranch('', '', false, {
                    '@empty' : new SyncTreeBranch('@empty', '/@empty', false, {}, {
                        'empty.file': new SyncTreeLeaf('empty.file', '', '/@empty/empty.file', 'sha1', 1337)
                    })
                }, {});
            const expectedSyncTree: SyncTreeBranch = new SyncTreeBranch('', '', false, {
                    '@empty' : new SyncTreeBranch('@empty', '/@empty', true, {
                        'addons': new SyncTreeBranch('addons', '/@empty/addons', false, {}, {})
                    }, {
                        'empty.file': new SyncTreeLeaf('empty.file', '@empty', '/@empty/empty.file', 'sha1', 1337)
                    })
                } ,{});

            const a3sDirectory = {
                getAutoconfig: jest.fn(noFile),
                setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
                getSync: jest.fn(() => Promise.resolve(initialSyncTree)),
                setSync: jest.fn(() => Promise.resolve()),
                getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                setServerInfo: jest.fn(() => Promise.resolve()),
                getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
                getEvents: jest.fn(() => Promise.resolve({list: []} as A3sEventsDto)),
                setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
                setChangelogs: jest.fn(() => Promise.resolve()),
            };

            const syncGenerationService = {
                generateSync: jest.fn(() => Promise.resolve(expectedSyncTree))
            };

            const expectedZsyncResult = new UpdateResult(1, 3, 3, 7);
            const zsyncGenerationService = {
                update: jest.fn(() => Promise.resolve(expectedZsyncResult))
            };
            const syncComparisonService = new SyncComparisonService();

            const repoBuildService = new RepoBuildService(
                a3sDirectory as unknown as A3sDirectory,
                syncGenerationService as unknown as SyncGenerationService,
                zsyncGenerationService as unknown as ZSyncGenerationService,
                syncComparisonService,
                publicURL,
                repoName,
            );

            await repoBuildService.update();

            expect(a3sDirectory.setSync.mock.calls).toHaveLength(1);
            expect(a3sDirectory.setSync.mock.calls[0]).toEqual([expectedSyncTree]);

        });

        it('updates isAddon correctly when addons folder is removed from mod', async () => {
            const initialSyncTree: SyncTreeBranch = new SyncTreeBranch('', '', false, {
                    '@empty' : new SyncTreeBranch('@empty', '/@empty', true, {
                        'addons': new SyncTreeBranch('addons', '/@empty/addons', false, {}, {})
                    }, {
                        'empty.file': new SyncTreeLeaf('empty.file', '@empty', '/@empty/empty.file', 'sha1', 1337)
                    })
                } ,{});
            const expectedSyncTree: SyncTreeBranch = new SyncTreeBranch('', '', false, {
                    '@empty' : new SyncTreeBranch('@empty', '/@empty', false, {}, {
                        'empty.file': new SyncTreeLeaf('empty.file', '', '/@empty/empty.file', 'sha1', 1337)
                    })
                }, {});

            const a3sDirectory = {
                getAutoconfig: jest.fn(noFile),
                setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
                getSync: jest.fn(() => Promise.resolve(initialSyncTree)),
                setSync: jest.fn(() => Promise.resolve()),
                getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                setServerInfo: jest.fn(() => Promise.resolve()),
                getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
                getEvents: jest.fn(() => Promise.resolve({list: []} as A3sEventsDto)),
                setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
                setChangelogs: jest.fn(() => Promise.resolve()),
            };

            const syncGenerationService = {
                generateSync: jest.fn(() => Promise.resolve(expectedSyncTree))
            };

            const expectedZsyncResult = new UpdateResult(1, 3, 3, 7);
            const zsyncGenerationService = {
                update: jest.fn(() => Promise.resolve(expectedZsyncResult))
            };
            const syncComparisonService = new SyncComparisonService();

            const repoBuildService = new RepoBuildService(
                a3sDirectory as unknown as A3sDirectory,
                syncGenerationService as unknown as SyncGenerationService,
                zsyncGenerationService as unknown as ZSyncGenerationService,
                syncComparisonService,
                publicURL,
                repoName,
            );

            await repoBuildService.update();

            expect(a3sDirectory.setSync.mock.calls).toHaveLength(1);
            expect(a3sDirectory.setSync.mock.calls[0]).toEqual([expectedSyncTree]);

        });
    });

    describe('initializeRepository', () => {
        it('only writes the autoconfig, like creating a repository in ArmA3Sync', async () => {
            const a3sDirectory = {
                getAutoconfig: jest.fn(noFile),
                setRawSync: jest.fn(() => Promise.resolve()),
                getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                setServerInfo: jest.fn(() => Promise.resolve()),
                setAutoconfig: jest.fn((_args) => Promise.resolve()),
                setEvents: jest.fn(() => Promise.resolve()),
                setChangelogs: jest.fn(() => Promise.resolve()),
            };
            const zsyncGenerationService = {};
            const syncGenerationService = {};
            const syncComparisonService = new SyncComparisonService();

            const repoBuildService = new RepoBuildService(a3sDirectory as unknown as A3sDirectory,
                syncGenerationService as unknown as SyncGenerationService,
                zsyncGenerationService as unknown as ZSyncGenerationService,
                syncComparisonService as SyncComparisonService,
                publicURL,
                repoName,
            );
            await repoBuildService.initializeRepository();

            // a revision 0 would make clients at a higher revision miss updates on an existing repository
            expect(a3sDirectory.setServerInfo).not.toHaveBeenCalled();
            expect(a3sDirectory.setRawSync).not.toHaveBeenCalled();
            expect(a3sDirectory.setEvents).not.toHaveBeenCalled();
            expect(a3sDirectory.setChangelogs).not.toHaveBeenCalled();
            expect(a3sDirectory.setAutoconfig.mock.calls).toHaveLength(1);

            const {protocole, favoriteServers, repositoryName} = a3sDirectory.setAutoconfig.mock.calls[0][0];
            expect(repositoryName).toBe(repoName);
            expect(favoriteServers).toEqual([]);
            expect(protocole.login).toBe('anonymous');
            expect(protocole.connectionTimeOut).toBe('300000');
            expect(protocole.validateSSLCertificate).toBe(true);
            expect(protocole.port).toBe('80');
            expect(protocole.url).toBe('foo');

            const { protocolType } = protocole;
            expect(protocolType.defaultPort).toBe('80');
            expect(protocolType.description).toBe('HTTP');
            expect(protocolType.name).toBe('HTTP');
            expect(protocolType.prompt).toBe('http://');

        });

        it('supports HTTPS', async () => {
            const publicURL = 'https://foo'

            const a3sDirectory = {
                getAutoconfig: jest.fn(noFile),
                setRawSync: jest.fn(() => Promise.resolve()),
                getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
                setServerInfo: jest.fn(() => Promise.resolve()),
                setAutoconfig: jest.fn((_args) => Promise.resolve()),
                setEvents: jest.fn(() => Promise.resolve()),
                setChangelogs: jest.fn(() => Promise.resolve()),
            };
            const zsyncGenerationService = {};
            const syncGenerationService = {};
            const syncComparisonService = new SyncComparisonService();

            const repoBuildService = new RepoBuildService(a3sDirectory as unknown as A3sDirectory,
                syncGenerationService as unknown as SyncGenerationService,
                zsyncGenerationService as unknown as ZSyncGenerationService,
                syncComparisonService as SyncComparisonService,
                publicURL,
                repoName,
            );
            await repoBuildService.initializeRepository();

            expect(a3sDirectory.setAutoconfig.mock.calls).toHaveLength(1);

            const { protocole } = a3sDirectory.setAutoconfig.mock.calls[0][0];
            expect(protocole.port).toBe('443');
            expect(protocole.url).toBe('foo');

            const { protocolType } = protocole;
            expect(protocolType.defaultPort).toBe('443');
            expect(protocolType.description).toBe('HTTPS');
            expect(protocolType.name).toBe('HTTPS');
            expect(protocolType.prompt).toBe('https://');

        })
    });
});

describe(RepoBuildService.name + '.initializeRepository URL handling', () => {
    function createService(url: string) {
        const a3sDirectory = {
            getAutoconfig: jest.fn(noFile),
            setRawSync: jest.fn(() => Promise.resolve()),
            setServerInfo: jest.fn(() => Promise.resolve()),
            setAutoconfig: jest.fn((_args) => Promise.resolve()),
            setEvents: jest.fn(() => Promise.resolve()),
            setChangelogs: jest.fn(() => Promise.resolve()),
        };
        const service = new RepoBuildService(
            a3sDirectory as unknown as A3sDirectory,
            {} as SyncGenerationService,
            {} as ZSyncGenerationService,
            new SyncComparisonService(),
            url,
            repoName,
        );
        return {service, a3sDirectory};
    }

    it('rejects URLs it cannot parse', async () => {
        await expect(createService('not a url').service.initializeRepository()).rejects.toThrow('could not get proper URL from config');
    });

    it('rejects protocols other than HTTP and HTTPS', async () => {
        await expect(createService('ftp://foo').service.initializeRepository()).rejects.toThrow('support protocols other than HTTP and HTTPS');
    });

    it('uses an explicit port and keeps the path', async () => {
        const {service, a3sDirectory} = createService('https://foo:8443/mods');
        await service.initializeRepository();

        const {protocole} = a3sDirectory.setAutoconfig.mock.calls[0][0];
        expect(protocole.port).toBe('8443');
        expect(protocole.url).toBe('foo/mods');
    });

    it.each([
        // a trailing slash would end up in every client request (//.a3s/sync)
        ['http://mods.my-clan.com/', 'mods.my-clan.com', '80'],
        ['http://a3s.gruppe-adler.de/mods/', 'a3s.gruppe-adler.de/mods', '80'],
        ['http://a3s.gruppe-adler.de/mods//', 'a3s.gruppe-adler.de/mods', '80'],
        // host names are case insensitive, paths are not
        ['https://Mods.My-Clan.com/Mods', 'mods.my-clan.com/Mods', '443'],
        ['http://10.0.0.1:8080/mods/', '10.0.0.1/mods', '8080'],
        ['https://foo:443/', 'foo', '443'],
        ['http://foo/my mods/', 'foo/my mods', '80'],
        ['http://foo/my%20mods', 'foo/my mods', '80'],
    ])('stores %j as url %j, port %j', async (publicURL, url, port) => {
        const {service, a3sDirectory} = createService(publicURL);
        await service.initializeRepository();

        const {protocole} = a3sDirectory.setAutoconfig.mock.calls[0][0];
        expect(protocole.url).toBe(url);
        expect(protocole.port).toBe(port);
    });

    it('keeps the settings of an existing autoconfig that are not in the config', async () => {
        const {service, a3sDirectory} = createService('https://new.example/mods/');
        const favoriteServer = {name: 'Server', ipAddress: '1.2.3.4', port: 2302, password: 'pw', selected: true, modsetName: 'set', repositoryName: 'old name'};
        a3sDirectory.getAutoconfig.mockImplementation(() => Promise.resolve({
            favoriteServers: [favoriteServer],
            protocole: {
                connectionTimeOut: '1000', readTimeOut: '2000', login: 'user', password: 'secret', validateSSLCertificate: false,
                port: '80', url: 'old.example/mods', protocolType: {defaultPort: '80', description: 'HTTP', name: 'HTTP', prompt: 'http://'},
            },
            repositoryName: 'old name',
        }) as any);

        await service.initializeRepository();

        expect(a3sDirectory.setAutoconfig.mock.calls[0][0]).toEqual({
            favoriteServers: [favoriteServer],
            protocole: {
                connectionTimeOut: '1000', readTimeOut: '2000', login: 'user', password: 'secret', validateSSLCertificate: false,
                encryptionMode: null, port: '443', url: 'new.example/mods',
                protocolType: {defaultPort: '443', description: 'HTTPS', name: 'HTTPS', prompt: 'https://'},
            },
            repositoryName: repoName,
        });
        expect(a3sDirectory.setServerInfo).not.toHaveBeenCalled();
    });

    it('fails if the existing autoconfig cannot be read', async () => {
        const {service, a3sDirectory} = createService('http://foo');
        a3sDirectory.getAutoconfig.mockImplementation(() => Promise.reject(Object.assign(new Error('EACCES'), {code: 'EACCES'})) as any);

        await expect(service.initializeRepository()).rejects.toThrow('EACCES');
    });
});

describe(RepoBuildService.name + '.update with missing files', () => {
    const enoent = noFile;

    function createService(a3sOverrides: object, newSync = SyncTreeBranch.root({}, {}), url = publicURL) {
        const a3sDirectory = {
            getAutoconfig: jest.fn(noFile),
            setAutoconfig: jest.fn((_autoconfig: A3sAutoconfigDto) => Promise.resolve()),
            getSync: jest.fn(() => Promise.resolve(SyncTreeBranch.root({}, {}))),
            setSync: jest.fn(() => Promise.resolve()),
            getServerInfo: jest.fn(() => Promise.resolve({...oldServerInfo})),
            setServerInfo: jest.fn(() => Promise.resolve()),
            getChangelogs: jest.fn(() => Promise.resolve(new Changelogs())),
            setChangelogs: jest.fn((_changelogs: A3sChangelogsDto) => Promise.resolve()),
            getEvents: jest.fn(() => Promise.resolve({list: []} as A3sEventsDto)),
            setEvents: jest.fn((_events: A3sEventsDto) => Promise.resolve()),
            ...a3sOverrides,
        };
        const service = new RepoBuildService(
            a3sDirectory as unknown as A3sDirectory,
            {generateSync: () => Promise.resolve(newSync)} as unknown as SyncGenerationService,
            {update: () => Promise.resolve(new UpdateResult())} as unknown as ZSyncGenerationService,
            new SyncComparisonService(),
            url,
            repoName,
        );
        return {service, a3sDirectory};
    }

    it('builds revision 1 in a folder without .a3s files, like ArmA3Sync', async () => {
        const mod = new SyncTreeBranch('@ace', '/@ace', true, {}, {'x.pbo': new SyncTreeLeaf('x.pbo', '@ace', '/@ace/x.pbo', 'sha', 1)});
        const {service, a3sDirectory} = createService({
            getSync: jest.fn(noFile), getServerInfo: jest.fn(noFile), getChangelogs: jest.fn(noFile), getEvents: jest.fn(noFile),
        }, SyncTreeBranch.root({'@ace': mod}, {}));

        const info = await service.update();

        expect(info.serverInfo.revision).toBe(1);
        expect(info.serverInfo.repositoryContentUpdated).toBe(true);
        const changelogs = a3sDirectory.setChangelogs.mock.calls[0][0].list;
        expect(changelogs.map(changelog => [changelog.revision, changelog.newAddons])).toEqual([[1, ['@ace']]]);
        expect(a3sDirectory.setEvents).toHaveBeenCalledWith({list: []});
        expect(a3sDirectory.setAutoconfig.mock.calls[0][0].protocole.url).toBe('foo');
    });

    it('rewrites the autoconfig on every build, so config changes take effect', async () => {
        const {service, a3sDirectory} = createService({});

        await service.update();

        expect(a3sDirectory.setAutoconfig.mock.calls[0][0]).toMatchObject({repositoryName: repoName, protocole: {url: 'foo', port: '80'}});
    });

    it('fails before building if the public URL is invalid', async () => {
        const {service, a3sDirectory} = createService({}, SyncTreeBranch.root({}, {}), 'not a url');

        await expect(service.update()).rejects.toThrow('could not get proper URL from config');
        expect(a3sDirectory.getSync).not.toHaveBeenCalled();
    });

    it('starts new changelogs if there are none, like ArmA3Sync', async () => {
        const {service, a3sDirectory} = createService({getChangelogs: jest.fn(enoent)});

        await service.update();

        expect(a3sDirectory.setChangelogs.mock.calls[0][0].list.map(changelog => changelog.revision)).toEqual([2]);
    });

    it('writes empty events if there are none, like ArmA3Sync', async () => {
        const {service, a3sDirectory} = createService({getEvents: jest.fn(enoent)});

        await service.update();

        expect(a3sDirectory.setEvents).toHaveBeenCalledWith({list: []});
    });

    it('fails on other errors', async () => {
        const eacces = () => Promise.reject(Object.assign(new Error('EACCES: permission denied'), {code: 'EACCES'}));
        const {service} = createService({getEvents: jest.fn(eacces)});

        await expect(service.update()).rejects.toThrow('EACCES');
    });
});
