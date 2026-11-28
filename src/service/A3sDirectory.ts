import {A3sAccess, A3SFiles} from './a3sAccess';
import {A3sAutoconfigDto} from '../dto/A3sAutoconfigDto';
import {A3sServerInfoDto} from '../model/A3sServerInfoDto';
import {A3sSyncTreeDirectoryDto} from '../model/a3sSync';
import {existsSync, mkdirSync, readFile} from 'fs';
import {access, rename, rm, writeFile} from 'fs/promises';
import {randomBytes} from 'crypto';
import {promisify} from 'util';
import {gunzip, gzip} from 'zlib';
import {A3sEventsDto} from '../model/A3sEventsDto';
import {serializeA3sEvents} from '../java/A3sEvents';
import {serializeA3sSyncTreeDirectory} from '../java/A3sSyncTreeDirectory';
import {GenericJObject} from '../java/serializer/interfaces';
import {readJavaObject, writeJavaObject} from '../java/serializer/stream';
import {Path} from '../util/aliases';
import {serializeA3sServerInfo} from '../java/A3sServerInfo';
import {A3sChangelogsDto} from '../model/A3sChangelogsDto';
import {serializeA3sChangelogs} from '../java/A3sChangelogs';
import {serializeA3sAutoconfig} from '../java/serializer/A3sAutoconfig';
import {SyncTreeBranch} from '../model/SyncTreeBranch';
import {Changelogs} from '../model/Changelogs';

/**
 * read and write the files in /.a3s : Provides type safety, but does not guarantee consistency across files.
 */
export class A3sDirectory implements A3sAccess {
    constructor(private a3sDirectory: Path)  {
        if (!existsSync(a3sDirectory)) {
            mkdirSync(a3sDirectory);
        }
    }

    /** true if the repository has a serverinfo, i.e. was initialized (by this library or by ArmA3Sync) */
    public isInitialized(): Promise<boolean> {
        return access(this.a3sDirectory + '/' + A3SFiles.SERVERINFO).then(() => true, () => false);
    }

    public getChangelogs(): Promise<Changelogs> {
        return this
            .getFile(A3SFiles.CHANGELOGS)
            .then(json => Promise.resolve(Changelogs.fromDto(json as A3sChangelogsDto)));
    }

    public setChangelogs(changelogs: A3sChangelogsDto): Promise<void> {
        return this.setFile(A3SFiles.CHANGELOGS, serializeA3sChangelogs(changelogs))
    }

    public getEvents(): Promise<A3sEventsDto> {
        return this
            .getFile(A3SFiles.EVENTS)
            .then(json => Promise.resolve(json as A3sEventsDto));
    }

    public setEvents(events: A3sEventsDto): Promise<void> {
        return this.setFile(A3SFiles.EVENTS, serializeA3sEvents(events));
    }

    public getAutoconfig(): Promise<A3sAutoconfigDto> {
        return this
            .getFile(A3SFiles.AUTOCONFIG)
            .then(json => Promise.resolve(json as A3sAutoconfigDto));
    }

    public setAutoconfig(autoconfig: A3sAutoconfigDto): Promise<void> {
        return this.setFile(A3SFiles.AUTOCONFIG, serializeA3sAutoconfig(autoconfig));
    }

    public getServerInfo(): Promise<A3sServerInfoDto> {
        return this
            .getFile(A3SFiles.SERVERINFO)
            .then(json => Promise.resolve(json as A3sServerInfoDto));
    }

    public setServerInfo(serverInfo: A3sServerInfoDto): Promise<void> {
        return this.setFile(A3SFiles.SERVERINFO, serializeA3sServerInfo(serverInfo));
    }

    public getRawSync(): Promise<A3sSyncTreeDirectoryDto> {
        return this
            .getFile(A3SFiles.SYNC)
            .then(json => Promise.resolve(json as A3sSyncTreeDirectoryDto));
    }

    public getSync(): Promise<SyncTreeBranch> {
        return this.getRawSync().then(_ => {
            return SyncTreeBranch.fromSyncTreeRoot(_);
        });
    }

    public setSync(sync: SyncTreeBranch): Promise<void> {
        return this.setRawSync(sync.toDto());
    }

    public setRawSync(sync: A3sSyncTreeDirectoryDto): Promise<void> {
        return this.setFile(A3SFiles.SYNC, serializeA3sSyncTreeDirectory(sync));
    }

    private getFile(name: string): Promise<object> {
        const path = this.a3sDirectory + '/' + name;
        return promisify(readFile)(path)
            .then(rawFile => promisify(gunzip)(rawFile))
            .then((unzippedBuffer: Buffer) => readJavaObject(unzippedBuffer) as object);
    }

    /**
     * Writes to a temporary file first and renames it over the old one, so clients downloading
     * the file during a build get either the old or the new version, never a truncated one.
     */
    private async setFile(name: string, contents: GenericJObject): Promise<void> {
        const path = this.a3sDirectory + '/' + name;
        const tmpPath = `${this.a3sDirectory}/.${name}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
        const rawFile = await promisify(gzip)(writeJavaObject(contents));
        try {
            await writeFile(tmpPath, rawFile);
            await rename(tmpPath, path);
        } catch (e) {
            await rm(tmpPath, {force: true});
            throw e;
        }
    }
}
