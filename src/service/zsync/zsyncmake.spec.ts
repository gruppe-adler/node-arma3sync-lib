import {ExecFile, zsyncmake, zsyncmakeWithExecFile} from './zsyncmake';
import {execFile} from 'child_process';
import {getLogger, setLogger} from '../../config';

jest.mock('child_process', () => {
    const actual = jest.requireActual('child_process');
    return {
        ...actual,
        actualExecFile: actual.execFile,
        execFile: jest.fn((_file: string, _args: string[], callback: (err: Error | null, stdout: string, stderr: string) => void) => {
            callback(null, '', '');
        }),
    };
});
const realExecFile: typeof execFile = jest.requireMock('child_process').actualExecFile;

// publicURL and repoPath come from config/test.json

function capturingExecFile(): {execFile: ExecFile, calls: {file: string, args: string[]}[]} {
    const calls: {file: string, args: string[]}[] = [];
    return {
        calls,
        execFile: (file, args, callback) => {
            calls.push({file, args});
            callback(null, '', '');
        },
    };
}

describe(zsyncmake.name, () => {
    it('passes the arguments to zsyncmake', async () => {
        const {execFile, calls} = capturingExecFile();

        await zsyncmakeWithExecFile('/needs-update', execFile);

        expect(calls).toEqual([{
            file: 'zsyncmake',
            args: ['-Z', '-eu', 'http://foo/needs-update', '-o', '/var/lib/repo/needs-update.zsync', '/var/lib/repo/needs-update'],
        }]);
    });

    it.each([
        ["/@mod/it's.pbo"],
        ['/@mod/$HOME.pbo'],
        ['/@mod/`id`.pbo'],
        ['/@mod/with space & "quotes".pbo'],
        ['/@mod/x\'; rm -rf ~; \'.pbo'],
    ])('passes %j through verbatim', async (file) => {
        const {execFile, calls} = capturingExecFile();

        await zsyncmakeWithExecFile(file, execFile);

        expect(calls[0].args.slice(2)).toEqual([`http://foo${file}`, '-o', `/var/lib/repo${file}.zsync`, `/var/lib/repo${file}`]);
    });

    it('does not use a shell, so special characters reach the process unchanged', async () => {
        const file = '/@mod/it\'s $HOME `id` "quoted" & %PATH% ;.pbo';
        const logger = {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()};
        const defaultLogger = getLogger();
        setLogger(logger);
        try {
            // run node instead of zsyncmake and let it print the arguments it received
            await zsyncmakeWithExecFile(file, (_file, args, callback) => realExecFile(
                process.execPath,
                ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', '--', ...args],
                callback,
            ));
        } finally {
            setLogger(defaultLogger);
        }

        const out = logger.warn.mock.calls.map(([msg]) => msg).find(msg => msg.startsWith('OUT '));
        expect(JSON.parse(out.slice('OUT '.length))).toEqual(
            ['-Z', '-eu', `http://foo${file}`, '-o', `/var/lib/repo${file}.zsync`, `/var/lib/repo${file}`]);
    });
});

describe(zsyncmake.name + ' details', () => {
    const defaultLogger = getLogger();

    afterEach(() => {
        setLogger(defaultLogger);
    });

    it('runs zsyncmake through child_process.execFile', async () => {
        await zsyncmake('/needs-update');

        expect(execFile).toHaveBeenCalledWith(
            'zsyncmake',
            ['-Z', '-eu', 'http://foo/needs-update', '-o', '/var/lib/repo/needs-update.zsync', '/var/lib/repo/needs-update'],
            expect.any(Function),
        );
    });

    it('refuses paths that escape the repository', async () => {
        const execFile = jest.fn();

        await expect(zsyncmakeWithExecFile('/../etc/passwd', execFile)).rejects.toThrow('dont try to escape the repository');
        expect(execFile).not.toHaveBeenCalled();
    });

    it('does not double the slash after a public URL that ends with one', async () => {
        const {execFile, calls} = capturingExecFile();

        await zsyncmakeWithExecFile('/@mod/x.pbo', execFile, 'http://foo/mods/', '/var/lib/repo');

        expect(calls[0].args[2]).toBe('http://foo/mods/@mod/x.pbo');
    });

    it('accepts file names that contain two dots', async () => {
        const {execFile, calls} = capturingExecFile();

        await zsyncmakeWithExecFile('/@mod/addons/foo..bar.pbo', execFile);

        expect(calls).toHaveLength(1);
    });

    it('rejects with the output when zsyncmake fails', async () => {
        const failure = zsyncmakeWithExecFile('/file', (_file, _args, callback) => {
            callback(new Error('exit code 1'), 'some output', 'some error');
        });

        await expect(failure).rejects.toMatchObject({message: 'exit code 1', stdout: 'some output', stderr: 'some error'});
    });

    it('logs output of zsyncmake as warnings', async () => {
        const logger = {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()};
        setLogger(logger);

        await zsyncmakeWithExecFile('/file', (_file, _args, callback) => {
            callback(null, 'some output', 'some warning');
        });

        expect(logger.warn).toHaveBeenCalledWith('output from zsyncmake:');
        expect(logger.warn).toHaveBeenCalledWith('OUT some output');
        expect(logger.warn).toHaveBeenCalledWith('ERR some warning');
    });

    it('stays quiet when zsyncmake prints nothing', async () => {
        const logger = {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()};
        setLogger(logger);

        await zsyncmakeWithExecFile('/file', (_file, _args, callback) => callback(null, '', ''));

        expect(logger.warn).not.toHaveBeenCalled();
    });
});
