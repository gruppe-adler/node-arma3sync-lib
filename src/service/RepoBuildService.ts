import {UpdateResult, ZSyncGenerationService} from './zsync/ZSyncGenerationService';
import {A3sDirectory} from './A3sDirectory';
import {SyncGenerationService} from './sync/SyncGenerationService';
import {A3sProtocolTypeHTTP, A3sProtocolTypeHTTPS} from '../dto/A3sAutoconfigDto';
import {A3SServerInfo} from '../model/A3SServerInfo';
import {A3sServerInfoDto} from '../model/A3sServerInfoDto';
import {SyncTreeBranch} from '../model/SyncTreeBranch';
import {SyncComparisonService} from './sync/SyncComparisonService';
import {A3sEventsDto} from '../model/A3sEventsDto';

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


    public async update(): Promise<BuildInfo> {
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
        const changelogs = await this.a3sDirectory.getChangelogs();
        const events = RepoBuildService.removeMissingAddons(await this.a3sDirectory.getEvents(), new Set(newSync.getAddonNames()));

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

    public async initializeRepository(): Promise<void> {
        const urlBits = this.publicURL.match(/^([a-z]+):\/\/([a-z0-9-.]+)([^\/]*)?(.*)$/);
        if (!urlBits) {
            throw new Error('could not get proper URL from config');
        }
        let [protocol, host, port, path] = urlBits.slice(1);
        
        if (protocol !== 'http' && protocol !== 'https') {
            throw new Error('TODO: support protocols other than HTTP and HTTPS');
        }

        let protocolType = A3sProtocolTypeHTTP

        if (protocol === 'https') {
            protocolType = A3sProtocolTypeHTTPS
        }

        if (port) {
            port = port.substr(1);
        } else {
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
                    url: [host, path].join('')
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
