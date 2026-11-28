import {readdir, stat} from 'fs/promises';
import {Path} from './aliases';

export type EntryKind = 'directory' | 'file' | 'other';

export interface DirectoryEntry {
    name: string
    kind: EntryKind
}

/**
 * Lists a directory. Symlinks are resolved to what they point at, like ArmA3Sync does
 * (it uses java.io.File, which follows links). Dangling links, and anything that is neither a file
 * nor a directory, are 'other'.
 */
export async function listDirectory(path: Path): Promise<DirectoryEntry[]> {
    const entries = await readdir(path, {withFileTypes: true});
    return Promise.all(entries.map(async (entry): Promise<DirectoryEntry> => {
        if (entry.isDirectory()) {
            return {name: entry.name, kind: 'directory'};
        }
        if (entry.isFile()) {
            return {name: entry.name, kind: 'file'};
        }
        if (entry.isSymbolicLink()) {
            try {
                const target = await stat(`${path}/${entry.name}`);
                if (target.isDirectory()) {
                    return {name: entry.name, kind: 'directory'};
                }
                if (target.isFile()) {
                    return {name: entry.name, kind: 'file'};
                }
            } catch {
                // dangling link (or a link loop): skip it
            }
        }
        return {name: entry.name, kind: 'other'};
    }));
}

/**
 * Directories that are not part of the repository, like ArmA3Sync: the `.a3s` folder
 * (ArmA3Sync skips every directory whose name contains `.a3s`).
 */
export function isExcludedDirectory(name: string): boolean {
    return name.includes('.a3s');
}

/**
 * Files that are not part of the repository, like ArmA3Sync: zsync files, the `.pbo.zip` copies
 * ArmA3Sync makes when compression is enabled, and ArmA3Sync files (names containing `.a3s`).
 */
export function isExcludedFile(name: string): boolean {
    return name.includes('.zsync') || name.includes('.pbo.zip') || name.includes('.a3s');
}

/**
 * true if the path contains a `..` segment, so it could point outside the repository.
 * File names that merely contain two dots (`foo..bar.pbo`) are fine.
 */
export function escapesRepository(path: Path): boolean {
    return path.split(/[\\/]/).includes('..');
}
