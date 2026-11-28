import {stat} from 'fs/promises';
import {Path} from '../../util/aliases';
import {getFileHasher, getLogger} from '../../config';
import {SyncTreeBranch} from '../../model/SyncTreeBranch';
import {SyncTreeLeaf} from '../../model/SyncTreeLeaf';
import {toNameMap} from '../../util/funcs';
import {createLimiter, Limiter} from '../../util/limit';
import {DirectoryEntry, enterDirectory, isExcludedDirectory, isExcludedFile, listDirectory} from '../../util/fs';

function checkPath(subDir: Path) {
    if (!subDir.startsWith('/')) {
        throw new Error('subdir needs to be absolute on repo path – and start with "/"!');
    }
}

// Matches the libuv threadpool size (UV_THREADPOOL_SIZE, 4 if unset), which serves all async fs reads.
// More parallel hashing would starve other crypto/fs/zlib work.
const uvThreadpoolSize = parseInt(process.env.UV_THREADPOOL_SIZE || '', 10);
export const defaultHashConcurrency = uvThreadpoolSize > 0 ? uvThreadpoolSize : 4;

export class SyncGenerationService {
    private limit: Limiter;

    /**
     * @param hashConcurrency max number of files hashed at the same time
     */
    constructor(private repoPath: string, hashConcurrency: number = defaultHashConcurrency) {
        this.limit = createLimiter(hashConcurrency);
    }

    public generateSync(): Promise<SyncTreeBranch> {
        // the root can't be its own ancestor, so it is never skipped
        return this.walk(this.repoPath, '', new Set()) as Promise<SyncTreeBranch>;
    }

    public generatePartialSync(subDir: Path): Promise<SyncTreeBranch> {
        checkPath(subDir);
        return this.walk(this.repoPath + subDir, '', new Set()) as Promise<SyncTreeBranch>;
    }

    /** @returns null if the directory is a symlink to one of its ancestors */
    private async walk(currentPath: string, addon: string, ancestors: ReadonlySet<string>): Promise<SyncTreeBranch | null> {
        const subPath = currentPath.slice(this.repoPath.length);
        const name = subPath.split('/').pop() || '';

        let entries: DirectoryEntry[] = [];
        let inside: ReadonlySet<string> | null;
        try {
            inside = await enterDirectory(currentPath, ancestors);
            if (!inside) {
                getLogger().warn(`skipping ${currentPath}: it links to one of its parent folders`);
                return null;
            }
            // symlinks are followed, so linked mod folders and linked files (ex. a shared .bikey) are included
            entries = await listDirectory(currentPath);
        } catch (e) {
            getLogger().error(e instanceof Error ? e.message : String(e));
            return Promise.reject(e);
        }

        const dataDirectories = entries.filter(entry => entry.kind === 'directory' && !isExcludedDirectory(entry.name));
        // like ArmA3Sync: anything called "addons" makes this an addon folder, even a file
        const isAddon = entries.some(entry => entry.name.toLowerCase() === 'addons');
        // like ArmA3Sync, files belong to the outermost addon folder: one nested inside another addon
        // (ex. @mod/optionals/addons) is still marked as addon, but is not an addon of its own
        addon = addon || (isAddon ? name : '');
        const directoryDtos: { [p: string]: SyncTreeBranch } = toNameMap<SyncTreeBranch>((await Promise.all(
            dataDirectories.map((dir) => this.walk(`${currentPath}/${dir.name}`, addon, inside))
        )).filter(branch => branch !== null));

        const files = entries.filter(entry => entry.kind === 'file' && !isExcludedFile(entry.name));
        const fileInfos = await Promise.all(files.map((file) => this.limit(async () => {
            const filePath = `${currentPath}/${file.name}`;
            const hash = await getFileHasher().hash(filePath);
            const fileStat = await stat(filePath);
            return {hash, size: fileStat.size};
        })));

        const leafDtos: SyncTreeLeaf[] = fileInfos.map(({hash, size}, idx) => {
            return new SyncTreeLeaf(
                files[idx].name,
                addon,
                subPath + '/' + files[idx].name,
                hash === 'da39a3ee5e6b4b0d3255bfef95601890afd80709' ? '0' : hash, // thats the hash for an empty file, apparently
                size,
            );
        });

        return new SyncTreeBranch(
            name,
            subPath,
            isAddon,
            directoryDtos,
            toNameMap(leafDtos),
        );
    }
}
