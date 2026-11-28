import {getFileHasher, getLogger, setFileHasher, setLogger} from './config';
import {DummyLogger} from './util/DummyLogger';
import {SHA1FileHasher} from './util/SHA1FileHasher';
import {FileHasher, Logger} from './util/types';

describe('config', () => {
    const defaultLogger = getLogger();
    const defaultFileHasher = getFileHasher();

    afterEach(() => {
        setLogger(defaultLogger);
        setFileHasher(defaultFileHasher);
    });

    it('defaults to a silent logger and the SHA1 file hasher', () => {
        expect(defaultLogger).toBeInstanceOf(DummyLogger);
        expect(defaultFileHasher).toBeInstanceOf(SHA1FileHasher);
        expect(() => {
            defaultLogger.debug('debug');
            defaultLogger.info('info');
            defaultLogger.warn('warn');
            defaultLogger.error('error');
        }).not.toThrow();
    });

    it('replaces the logger', () => {
        const logger: Logger = {debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()};
        setLogger(logger);

        expect(getLogger()).toBe(logger);
    });

    it('replaces the file hasher', () => {
        const fileHasher: FileHasher = {hash: jest.fn(() => Promise.resolve('hash'))};
        setFileHasher(fileHasher);

        expect(getFileHasher()).toBe(fileHasher);
    });
});
