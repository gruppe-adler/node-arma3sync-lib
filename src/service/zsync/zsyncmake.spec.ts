import {zsyncmake, zsyncmakeWithExec} from './zsyncmake';
import {util} from 'config';
import {exec} from 'child_process';
import {getLogger, setLogger} from '../../config';

jest.mock('child_process', () => ({
    exec: jest.fn((_cmd: string, callback: (err: Error | null, out: {stdout: string, stderr: string}) => void) => {
        callback(null, {stdout: '', stderr: ''});
    }),
}));

util.setModuleDefaults("arma3sync-lib", {
    repoPath: '/var/lib/repo',
    publicURL: 'http://foo'
});

describe(zsyncmake.name, () => {
    it('creates good command line', async () => {
        let cmdLine = '';

        await zsyncmakeWithExec('/needs-update', (cmd: string, callback: (err: Error | null, out: {stdout: string, stderr: string}) => void) => {cmdLine = cmd; callback(null, {stdout: '', stderr: ''});});

        expect(cmdLine).toBe("zsyncmake -eu 'http://foo/needs-update' -o '/var/lib/repo/needs-update.zsync' '/var/lib/repo/needs-update'");
    })
});

describe(zsyncmake.name + ' details', () => {
    const defaultLogger = getLogger();

    afterEach(() => {
        setLogger(defaultLogger);
    });

    it('runs the command through child_process.exec', async () => {
        await zsyncmake('/needs-update');

        expect(exec).toHaveBeenCalledWith(
            "zsyncmake -eu 'http://foo/needs-update' -o '/var/lib/repo/needs-update.zsync' '/var/lib/repo/needs-update'",
            expect.any(Function),
        );
    });

    it('refuses paths that escape the repository', async () => {
        const exec = jest.fn();

        await expect(zsyncmakeWithExec('/../etc/passwd', exec)).rejects.toThrow('dont try to escape the repository');
        expect(exec).not.toHaveBeenCalled();
    });

    it('logs output of zsyncmake as warnings', async () => {
        const logger = {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()};
        setLogger(logger);

        await zsyncmakeWithExec('/file', (_cmd: string, callback: (err: Error | null, out: {stdout: string, stderr: string}) => void) => {
            callback(null, {stdout: 'some output', stderr: 'some warning'});
        });

        expect(logger.warn).toHaveBeenCalledWith('output from zsyncmake:');
        expect(logger.warn).toHaveBeenCalledWith('OUT some output');
        expect(logger.warn).toHaveBeenCalledWith('ERR some warning');
    });
});
