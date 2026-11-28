import {UpdateResult, ZSyncGenerationService} from './zsync/ZSyncGenerationService';
import {A3sDirectory} from './A3sDirectory';
import {SyncGenerationService} from './sync/SyncGenerationService';
import {A3sProtocolTypeHTTP, A3sProtocolTypeHTTPS} from '../dto/A3sAutoconfigDto';
import {A3SServerInfo} from '../model/A3SServerInfo';
import {A3sServerInfoDto} from '../model/A3sServerInfoDto';
import {SyncTreeBranch} from '../model/SyncTreeBranch';
import {SyncComparisonService} from './sync/SyncComparisonService';
import {A3sEventsDto} from '../model/A3sEventsDto';
import {Changelogs} from '../model/Changelogs';

/** resolves to `empty()` if the file does not exist (ArmA3Sync treats missing files like that, too) */
function orIfMissing<T>(reading: Promise<T>, empty: () => T): Promise<T> {
    return reading.catch(e => {
        if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return empty();
        }
        throw e;
    });
}

/**
 * The repository URL as ArmA3Sync stores it: host and path, without protocol, port or trailing slash.
 * A trailing slash would end up in every request the client makes (`//.a3s/sync`).
 */
function parsePublicURL(publicURL: string): {protocol: string, port: string, url: string} {
    let parsed: URL;
    try {
        parsed = new URL(publicURL);
    } catch {
        throw new Error('could not get proper URL from config');
    }
    const path = decodeURIComponent(parsed.pathname).replace(/\/+$/, '');
    return {protocol: parsed.protocol.slice(0, -1), port: parsed.port, url: parsed.hostname + path};
}

interface BuildInfo {
    zsyncUpdateInfo: UpdateResult,
    syncUpdateInfo: SyncTreeBranch,
    serverInfo: A3sServerInfoDto
}

/**
 * __high level API__
 *
 * build new repository, or update existing repo according to available files.
 *
 * this may change the following files:
 *   .a3s/sync
 *   .a3s/serverinfo
 *   .a3s/changelogs
 *   .a3s/events
 *   **.zsync
 *
 */
export class RepoBuildService {

    constructor(
        private a3sDirectory: A3sDirectory,
        private syncGenerationService: SyncGenerationService,
        private zsyncGenerationService: ZSyncGenerationService,
        private syncComparisonService: SyncComparisonService,
        private publicURL: string,
        private repoName: string,
        ) {}


    /**
     * Build a new revision of an initialized repository (see `initializeRepository`).
     */
    public async update(): Promise<BuildInfo> {
        if (!await this.a3sDirectory.isInitialized()) {
            throw new Error('repository is not initialized: call initializeRepository() first');
        }
        const oldSync = await this.a3sDirectory.getSync();
        const newSync = await this.syncGenerationService.generateSync();
        const diff = await this.syncComparisonService.compare(oldSync, newSync);
        const changedFiles = new Set([...diff.files.newFiles, ...diff.files.changedFiles]);
        // like ArmA3Sync: any added, changed or removed file, whether or not it belongs to an addon
        const contentUpdated = changedFiles.size > 0 || diff.files.deletedFiles.length > 0;
        const serverInfo = new A3SServerInfo(await this.a3sDirectory.getServerInfo())
            .newRevision()
            .setTotalFileCount(diff.counts.totalCount.b)
            .setTotalFilesSize(diff.counts.totalSize.b)
            .setRepositoryContentUpdated(contentUpdated);
        const zsyncUpdateInfo = await this.zsyncGenerationService.update('', changedFiles);
        const changelogs = await orIfMissing(this.a3sDirectory.getChangelogs(), () => new Changelogs());
        let eventsMissing = false;
        const oldEvents = await orIfMissing(this.a3sDirectory.getEvents(), (): A3sEventsDto => {
            eventsMissing = true;
            return {list: []};
        });
        const prunedEvents = RepoBuildService.removeMissingAddons(oldEvents, new Set(newSync.getAddonNames()));
        const events = prunedEvents ?? (eventsMissing ? oldEvents : null);

        await Promise.all([
            this.a3sDirectory.setSync(newSync),
            this.a3sDirectory.setChangelogs(changelogs.addFromDiff(diff.mods, serverInfo.getDto())),
            ...(events ? [this.a3sDirectory.setEvents(events)] : []),
        ]);
        // last: clients look at the revision in serverinfo first, so once they see the new one,
        // the matching sync and changelogs are already in place
        await this.a3sDirectory.setServerInfo(serverInfo.getDto());
        return {
            zsyncUpdateInfo: zsyncUpdateInfo,
            syncUpdateInfo: newSync,
            serverInfo: serverInfo.getDto(),
        };
    }

    /**
     * Like ArmA3Sync, events only keep addons that are still in the repository.
     * @returns the updated events, or null if nothing had to be removed
     */
    private static removeMissingAddons(events: A3sEventsDto, addons: Set<string>): A3sEventsDto | null {
        let changed = false;
        const list = events.list.map(event => {
            const addonNames = Object.fromEntries(Object.entries(event.addonNames).filter(([addon]) => addons.has(addon)));
            if (Object.keys(addonNames).length === Object.keys(event.addonNames).length) {
                return event;
            }
            changed = true;
            return {...event, addonNames};
        });
        return changed ? {...events, list} : null;
    }

    /**
     * Create the .a3s files of a new, empty repository (revision 0). Run `update()` afterwards to add the files.
     *
     * Refuses to run on a repository that already has a serverinfo: starting over at revision 0 would make
     * clients that are at a higher revision miss all updates until the repository is back at their revision,
     * and then report "up to date" whatever the content.
     */
    public async initializeRepository(): Promise<void> {
        if (await this.a3sDirectory.isInitialized()) {
            throw new Error('repository is already initialized: use update() to build a new revision');
        }
        let {protocol, port, url} = parsePublicURL(this.publicURL);

        if (protocol !== 'http' && protocol !== 'https') {
            throw new Error('TODO: support protocols other than HTTP and HTTPS');
        }

        let protocolType = A3sProtocolTypeHTTP

        if (protocol === 'https') {
            protocolType = A3sProtocolTypeHTTPS
        }

        if (!port) {
            port = protocolType.defaultPort;
        }

        return Promise.all([
            this.a3sDirectory.setAutoconfig({
                favoriteServers: [],
                protocole: {
                    connectionTimeOut: "300000",
                    encryptionMode: null,
                    validateSSLCertificate: true,
                    login: "anonymous",
                    password: "",
                    port: port,
                    protocolType: protocolType,
                    readTimeOut: "300000",
                    url,
                },
                repositoryName: this.repoName
            }),
            this.a3sDirectory.setChangelogs({
                list: [{
                    revision: 0,
                    buildDate: new Date(),
                    addons: [],
                    newAddons: [],
                    deletedAddons: [],
                    updatedAddons: [],
                    contentUpdated: false,
                }],
            }),
            this.a3sDirectory.setEvents({
                list: [],
            }),
            this.a3sDirectory.setServerInfo(A3SServerInfo.emptyServerInfo().getDto()),
            this.a3sDirectory.setRawSync({
                deleted: false,
                hidden: false,
                markAsAddon: false,
                updated: false,
                list: [],
                name: 'racine',
            }),
        ]).then(() => Promise.resolve())
    }
}
