import {Path} from '../../util/aliases';
import {execFile} from "child_process";
import {getLogger} from '../../config';
import config = require('config');
import {escapesRepository} from '../../util/fs';

/** the subset of child_process.execFile that zsyncmake needs */
export type ExecFile = (
    file: string,
    args: string[],
    callback: (error: Error | null, stdout: string | Buffer, stderr: string | Buffer) => void,
) => unknown;

function checkPath(file: Path) {
    if (escapesRepository(file)) {
        throw new Error('dont try to escape the repository');
    }
}

/**
 * Arguments are passed to zsyncmake directly, without a shell, so file names need no quoting
 * on any platform (and can't inject shell commands).
 *
 * `-Z`: without it, zsyncmake describes the decompressed content of gzip files, with headers
 * (`Safe`, `Z-URL`, `Recompress`) that the ArmA3Sync client rejects as "Bad metafile content",
 * so updating such a file failed. ArmA3Sync itself always describes the file as it is.
 */
function getArgs(publicURL: string, rootPath: Path, file: Path): string[] {
    return ['-Z', '-eu', `${publicURL.replace(/\/+$/, '')}${file}`, '-o', `${rootPath}${file}.zsync`, `${rootPath}${file}`];
}

export async function zsyncmake(file: Path): Promise<void> {
    return zsyncmakeWithExecFile(file, execFile);
}

/**
 * @param publicURL default: arma3sync-lib.publicURL from config
 * @param repoPath default: arma3sync-lib.repoPath from config
 */
export async function zsyncmakeWithExecFile(
    file: Path,
    execFile: ExecFile,
    publicURL: string = config.get('arma3sync-lib.publicURL'),
    repoPath: Path = config.get('arma3sync-lib.repoPath'),
): Promise<void> {
    checkPath(file);
    const args = getArgs(publicURL, repoPath, file);
    const {stdout, stderr} = await new Promise<{stdout: string | Buffer, stderr: string | Buffer}>((resolve, reject) => {
        execFile('zsyncmake', args, (error, stdout, stderr) => {
            if (error) {
                reject(Object.assign(error, {stdout, stderr}));
            } else {
                resolve({stdout, stderr});
            }
        });
    });
    if (stdout.length || stderr.length) {
        getLogger().warn('output from zsyncmake:');
        getLogger().warn('OUT ' + stdout.toString());
        getLogger().warn('ERR ' + stderr.toString());
    }
}
