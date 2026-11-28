import {ParallelSyncStream} from './ParallelSyncStream';
import {ComparisonContext} from './ComparisonContext';
import {SyncTreeBranch} from '../../model/SyncTreeBranch';

export class ModDiffResult {
    constructor(
        public all: string[],
        public newMods: string[],
        public changedMods: string[],
        public deletedMods: string[],
    ) {}
}

/** paths relative to the repo path, ex. `/@mod/addons/x.pbo` */
export class FileDiffResult {
    constructor(
        public newFiles: string[],
        public changedFiles: string[],
        public deletedFiles: string[],
    ) {}
}

export class FileSizeResult {
    constructor(
        public totalCount: {a: number, b: number} = {a: 0, b: 0},
        public totalSize: {a: number, b: number} = {a: 0, b: 0}
    ) {}

    public add(comparisonContext: ComparisonContext): FileSizeResult {
        if (comparisonContext.a) {
            this.totalCount.a++;
            this.totalSize.a += comparisonContext.a.size;
        }
        if (comparisonContext.b) {
            this.totalCount.b++;
            this.totalSize.b += comparisonContext.b.size;
        }

        return this;
    }
}

export interface DiffResult {
    mods: ModDiffResult
    files: FileDiffResult
    counts: FileSizeResult
}

function intersect(a: Set<string>, b: Set<string>): Set<string> {
    return new Set(Array.from(a).filter(element => b.has(element)));
}

function diff(a: Set<string>, b: Set<string>): Set<string> {
    return new Set(Array.from(a).filter(element => !b.has(element)));
}

export function modDiff(comparisonStream: ParallelSyncStream): Promise<ModDiffResult> {
    const aMods = new Set<string>();
    const bMods = new Set<string>();
    const allMods = new Set<string>();
    const changedMods = new Set<string>();
    comparisonStream.onLeaf((comparisonContext: ComparisonContext) => {
        const a = comparisonContext.a;
        const b = comparisonContext.b;
        const aAddon = a?.addon || '';
        const bAddon = b?.addon || '';
        // a file can move to another addon without moving on disk, when a folder above it gains or loses
        // an "addons" folder. Then it counts as removed from the one and added to the other.
        const changed = !a || !b || a.sha1 !== b.sha1 || aAddon !== bAddon;
        for (const [addon, mods] of [[aAddon, aMods], [bAddon, bMods]] as const) {
            if (!addon) {
                continue;
            }
            allMods.add(addon);
            mods.add(addon);
            if (changed) {
                changedMods.add(addon);
            }
        }
    });
    return new Promise(resolve => {
        comparisonStream.onEnd(() => {
            // addons without any files (ex. an empty addons folder) only show up in the trees
            comparisonStream.a?.getAddonNames().forEach(addon => { aMods.add(addon); allMods.add(addon); });
            comparisonStream.b?.getAddonNames().forEach(addon => { bMods.add(addon); allMods.add(addon); });

            resolve(new ModDiffResult(
                Array.from(allMods),
                Array.from(diff(bMods, aMods)),
                Array.from(intersect(intersect(changedMods, aMods), bMods)),
                Array.from(diff(aMods, bMods))));
        });
    });
}

export function fileDiff(comparisonStream: ParallelSyncStream): Promise<FileDiffResult> {
    const newFiles: string[] = [];
    const changedFiles: string[] = [];
    const deletedFiles: string[] = [];
    comparisonStream.onLeaf(comparisonContext => {
        const a = comparisonContext.a;
        const b = comparisonContext.b;
        if (a && b) {
            if (a.sha1 !== b.sha1) {
                changedFiles.push(b.path);
            }
        } else if (b) {
            newFiles.push(b.path);
        } else if (a) {
            deletedFiles.push(a.path);
        } else {
            throw new Error('are you kidding me?');
        }
    });
    return new Promise(resolve => {
        comparisonStream.onEnd(() => {
            resolve(new FileDiffResult(
                newFiles,
                changedFiles,
                deletedFiles,
            ));
        });
    });
}

export function fileCount(comparisonStream: ParallelSyncStream): Promise<FileSizeResult> {
    let fileSizeResult = new FileSizeResult();
    comparisonStream.onLeaf(comparisonContext => {
        fileSizeResult = fileSizeResult.add(comparisonContext);
    });
    return new Promise(resolve => {
        comparisonStream.onEnd(() => resolve(fileSizeResult));
    });
}

export class SyncComparisonService {
    public modDiff = modDiff;
    public fileDiff = fileDiff;
    public fileCount = fileCount;

    public async compare(a: SyncTreeBranch, b: SyncTreeBranch): Promise<DiffResult> {
        const comparisonStream = new ParallelSyncStream(a, b);
        const modPromise = this.modDiff(comparisonStream);
        const filesPromise = this.fileDiff(comparisonStream);
        const countsPromise = this.fileCount(comparisonStream);
        comparisonStream.start();
        return  {
            mods: await modPromise,
            files: await filesPromise,
            counts: await countsPromise,
        }
    }
}
