import {UpdateResult, ZSyncGenerationService} from './zsync/ZSyncGenerationService';
import {A3sDirectory} from './A3sDirectory';
import {SyncGenerationService} from './sync/SyncGenerationService';
import {A3sAutoconfigDto, A3sProtocolTypeHTTP, A3sProtocolTypeHTTPS} from '../dto/A3sAutoconfigDto';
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
 * Builds the repository like ArmA3Sync's "Build" does: the first build of a folder without .a3s files is
 * revision 1; later builds continue from the revision in .a3s/serverinfo, also for repositories built by ArmA3Sync.
 *
 * this may change the following files:
 *   .a3s/autoconfig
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
     * Build a new revision. Missing .a3s files are treated like ArmA3Sync does: no sync and serverinfo means
     * this is the first build (revision 1), no changelogs or events means empty ones.
     * The autoconfig is rewritten from the config every time (see `initializeRepository`).
     */
    public async update(): Promise<BuildInfo> {
        // checked first, so a bad publicURL fails before anything is built
        const autoconfig = await this.buildAutoconfig();
        const oldSync = await orIfMissing(this.a3sDirectory.getSync(), () => SyncTreeBranch.root({}, {}));
        const newSync = await this.syncGenerationService.generateSync();
        const diff = await this.syncComparisonService.compare(oldSync, newSync);
        const changedFiles = new Set([...diff.files.newFiles, ...diff.files.changedFiles]);
        // like ArmA3Sync: any added, changed or removed file, whether or not it belongs to an addon
        const contentUpdated = changedFiles.size > 0 || diff.files.deletedFiles.length > 0;
        const oldServerInfo = await orIfMissing(this.a3sDirectory.getServerInfo(), () => A3SServerInfo.emptyServerInfo().getDto());
        const serverInfo = new A3SServerInfo(oldServerInfo)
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
            this.a3sDirectory.setAutoconfig(autoconfig),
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
     * Writes .a3s/autoconfig from the config (publicURL and repoName); nothing else.
     *
     * Not needed anymore: `update()` writes the autoconfig, too, and builds a new repository like ArmA3Sync
     * does (revision 1). Kept for compatibility; it is safe on existing repositories. (It used to write an
     * empty revision 0, and on an existing repository reset it to revision 0, which made clients at a higher
     * revision miss updates.)
     *
     * @deprecated just call `update()`
     */
    public async initializeRepository(): Promise<void> {
        await this.a3sDirectory.setAutoconfig(await this.buildAutoconfig());
    }

    /**
     * The autoconfig for the configured URL and repository name, like ArmA3Sync writes it on every build from the
     * repository settings. Settings that are not in the config are kept from the existing autoconfig: favorite
     * servers, login, password, timeouts, SSL certificate validation.
     */
    private async buildAutoconfig(): Promise<A3sAutoconfigDto> {
        let {protocol, port, url} = parsePublicURL(this.publicURL);

        if (protocol !== 'http' && protocol !== 'https') {
            throw new Error('TODO: support protocols other than HTTP and HTTPS');
        }
        const protocolType = protocol === 'https' ? A3sProtocolTypeHTTPS : A3sProtocolTypeHTTP;
        if (!port) {
            port = protocolType.defaultPort;
        }

        const existing = await orIfMissing<A3sAutoconfigDto | null>(this.a3sDirectory.getAutoconfig(), () => null);
        const old = existing?.protocole;

        return {
            favoriteServers: existing?.favoriteServers ?? [],
            protocole: {
                connectionTimeOut: old?.connectionTimeOut ?? '300000',
                encryptionMode: null,
                validateSSLCertificate: old?.validateSSLCertificate ?? true,
                login: old?.login ?? 'anonymous',
                password: old?.password ?? '',
                port,
                protocolType,
                readTimeOut: old?.readTimeOut ?? '300000',
                url,
            },
            repositoryName: this.repoName,
        };
    }
}
