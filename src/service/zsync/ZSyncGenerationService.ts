import {Path} from '../../util/aliases';
import {stat, unlink} from 'fs/promises';
import {cpus} from 'os';
import {createLimiter, Limiter} from '../../util/limit';
import {enterDirectory, escapesRepository, isExcludedDirectory, isExcludedFile, listDirectory} from '../../util/fs';

function sum(numbers: number[]): number {
    return numbers.reduce((a, b) => a + b, 0)
}

export class UpdateResult {
    constructor(
    public readonly created: number = 0,
    public readonly updated: number = 0,
    public readonly deleted: number = 0,
    public readonly skipped: number = 0
) {}
    public add(other: UpdateResult): UpdateResult {
        return new UpdateResult(
            this.created + other.created,
            this.updated + other.updated,
            this.deleted + other.deleted,
            this.skipped + other.skipped,
        );
    }

    public equals(other: UpdateResult): boolean {
        return this.created === other.created && this.updated === other.updated && this.deleted === other.deleted && this.skipped === other.skipped;
    }

    public static Created = new UpdateResult(1, 0, 0, 0);
    public static Updated = new UpdateResult(0, 1, 0, 0);
    public static Deleted = new UpdateResult(0, 0, 1, 0);
    public static Skipped = new UpdateResult(0, 0, 0, 1);

    public static sum(updateResults: UpdateResult[]): UpdateResult {
        return updateResults.reduce((prev, cur) => {
            return prev.add(cur);
        }, new UpdateResult());
    }
}

/**
 * removes value from array, returns removed element (if any)
 */
function consume<T>(arr: T[], val: T): T|undefined {
    const idx = arr.indexOf(val);
    if (idx === -1) {
        return;
    }

    return arr.splice(idx, 1)[0];
}

const zSyncFilenameExtension = '.zsync';

/**
 * because we don't have a working zsync implementation in the JS world,
 * use the CLI [zsyncmake](https://linux.die.net/man/1/zsyncmake) tool. yes.
 */
export class ZSyncGenerationService {
    private limit: Limiter;

    /**
     * @param zsyncConcurrency max number of zsyncmake processes running at the same time
     */
    constructor(
        _repoPublicURL: string, /* unused, kept for constructor compatibility; ex. http://gruppe-adler.de/arma3sync */
        private repoPath: Path,  /* ex. /var/lib/arma3sync */
        private zsyncmake: (file: Path) => Promise<unknown> | void,
        zsyncConcurrency: number = cpus().length || 1,
    ) {
        this.limit = createLimiter(zsyncConcurrency);
    }

    /**
     * create-overwrite a single zsync file
     */
    public async writeSingle(file: Path): Promise<void> {
        ZSyncGenerationService.checkPath(file);
        await this.limit(async () => this.zsyncmake(file));
    }

    private async writeRelativeSingle(relativePath: Path, filename: string): Promise<void> {
        return this.writeSingle(`${relativePath}/${filename}`);
    }

    private stat(relativePath: Path, filename: string) {
        return stat(`${this.repoPath}${relativePath}/${filename}`);
    }

    private async deleteZsync(relativePath: Path, filename: string): Promise<void> {
        return unlink(`${this.repoPath}${relativePath}/${filename}`);
    }

    /**
     * removes all zsync files from path
     * returns number of deleted files
     */
    public async clear(path: Path): Promise<number> {
        if (!this.repoPath || this.repoPath === '/') {
            throw new Error('repo path is filesystem root. this should not be.');
        }
        return this.clearTree(path, new Set());
    }

    private async clearTree(path: Path, ancestors: ReadonlySet<string>): Promise<number> {
        const inside = await enterDirectory(this.repoPath + path, ancestors);
        if (!inside) {
            return 0; // symlink loop
        }
        const entries = await listDirectory(this.repoPath + path);
        const zsyncs: string[] = entries.filter(entry => entry.kind === 'file' && entry.name.endsWith('.zsync')).map(entry => entry.name);
        const subdirs: string[] = entries.filter(entry => entry.kind === 'directory').map(entry => entry.name);
        const recursingPromises: number[] = await Promise.all(subdirs.map(subdir => {
            return this.clearTree(`${path}/${subdir}`, inside);
        }));
        await Promise.all(zsyncs.map(zsync => {
            return this.deleteZsync(path, zsync);
        }));

        return Promise.resolve(zsyncs.length + sum(recursingPromises));
    }

    /**
     * Create missing zsync files, rewrite outdated ones, delete orphaned ones. Symlinks are followed.
     * Files that are not part of the sync (see `isExcludedFile`) get no zsync file.
     *
     * A zsync file is rewritten if
     *  - its file is in `changedFiles`,
     *  - it is empty (ex. zsyncmake was interrupted), or
     *  - its file was modified after it.
     *
     * Pass the files whose content changed since the last build as `changedFiles` (like ArmA3Sync does):
     * modification times alone miss files that were replaced by an older copy (`mv` from a staging folder,
     * `rsync -a`, unzip). A stale zsync file is harmful: a client that still has the old file sees the old
     * SHA-1 in it, considers its copy complete and never downloads the new one.
     *
     * @param relativePath directory to update, relative to the repo path (ex. `/@mod`); default: the whole repo
     * @param changedFiles paths relative to the repo path, ex. `/@mod/addons/x.pbo`
     */
    public async update(relativePath: Path = '', changedFiles: ReadonlySet<Path> = new Set()): Promise<UpdateResult> {
        if (!this.repoPath || this.repoPath === '/') {
            throw new Error('repo path is filesystem root. this should not be.');
        }
        return this.updateTree(relativePath, changedFiles, new Set());
    }

    private async updateTree(relativePath: Path, changedFiles: ReadonlySet<Path>, ancestors: ReadonlySet<string>): Promise<UpdateResult> {
        const inside = await enterDirectory(this.repoPath + relativePath, ancestors);
        if (!inside) {
            return new UpdateResult(); // symlink loop, skipped like in SyncGenerationService
        }
        const entries = await listDirectory(this.repoPath + relativePath);
        const subdirs = entries
            .filter(entry => entry.kind === 'directory' && !isExcludedDirectory(entry.name))
            .map(entry => entry.name);
        const files = entries
            .filter(entry => entry.kind === 'file')
            .map(entry => entry.name);

        const subdirResults = await Promise.all(subdirs.map(subdir => this.updateTree(`${relativePath}/${subdir}`, changedFiles, inside)));

        return UpdateResult.sum(subdirResults).add(await this.updateSingleDirectory(relativePath, files, changedFiles));
    }

    private async updateSingleDirectory(relativePath: Path, files: string[], changedFiles: ReadonlySet<Path>): Promise<UpdateResult> {
        const zsyncs: string[] = files.filter(path => path.endsWith(zSyncFilenameExtension));
        // zsync files exist for exactly the files that are in the sync
        const nonZsyncs: string[] = files.filter(path => !isExcludedFile(path));
        let result = await Promise
            .all(nonZsyncs.map(nonZsync => this.updateForFile(relativePath, nonZsync, zsyncs, changedFiles)))
            .then(results => UpdateResult.sum(results));
        result = result.add(await this.deleteZsyncs(relativePath, zsyncs));

        return result;
    }

    private async deleteZsyncs(relativePath: Path, zsyncs: string[]): Promise<UpdateResult> {
        return Promise.all(zsyncs.map(zsync => {
            return this.deleteZsync(relativePath, zsync).then(() => UpdateResult.Deleted);
        })).then(results => UpdateResult.sum(results))
    }

    private async updateForFile(relativePath: Path, nonZsync: string, zsyncs: string[], changedFiles: ReadonlySet<Path>): Promise<UpdateResult> {
        const zsyncPath = nonZsync + zSyncFilenameExtension;
        if (!consume(zsyncs, zsyncPath)) {
            await this.writeRelativeSingle(relativePath, nonZsync);
            return UpdateResult.Created;
        }
        if (!changedFiles.has(`${relativePath}/${nonZsync}`)) {
            const [fileStat, zsyncStat] = await Promise.all([
                this.stat(relativePath, nonZsync),
                this.stat(relativePath, zsyncPath),
            ]);
            if (zsyncStat.size > 0 && fileStat.mtimeMs <= zsyncStat.mtimeMs) {
                return UpdateResult.Skipped;
            }
        }
        await this.writeRelativeSingle(relativePath, nonZsync);
        return UpdateResult.Updated;
    }

    private static checkPath(file: Path) {
        if (escapesRepository(file)) {
            throw new Error('dont try to escape the repository');
        }
    }
}
