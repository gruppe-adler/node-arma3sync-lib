import {mkdtempSync, existsSync} from 'fs';
import {tmpdir} from 'os';

function loadIndexWithConfig(values: {[key: string]: unknown}) {
    const fakeConfig = {
        has: (key: string) => key in values,
        get: (key: string) => {
            if (!(key in values)) {
                throw new Error(`missing ${key}`);
            }
            return values[key];
        },
        util: {setModuleDefaults: jest.fn()},
    };
    let index: typeof import('./index') | undefined;
    jest.isolateModules(() => {
        jest.doMock('config', () => fakeConfig);
        index = require('./index');
    });
    return index!;
}

describe('index', () => {
    let repoPath: string;
    let validConfig: {[key: string]: unknown};

    beforeEach(() => {
        repoPath = mkdtempSync(`${tmpdir()}/arma3sync-lib-index-`);
        validConfig = {
            'arma3sync-lib.repoName': 'test-repo',
            'arma3sync-lib.repoPath': repoPath,
            'arma3sync-lib.publicURL': 'http://example.invalid/repo',
        };
    });

    afterEach(() => {
        jest.dontMock('config');
    });

    it('exports the services and creates the .a3s directory', () => {
        const index = loadIndexWithConfig(validConfig);

        expect(index.zsyncGenerationService).toBeDefined();
        expect(index.syncGenerationService).toBeDefined();
        expect(index.a3sDirectory).toBeDefined();
        expect(index.repoBuildService).toBeDefined();
        expect(index.setLogger).toBeInstanceOf(Function);
        expect(index.setFileHasher).toBeInstanceOf(Function);
        expect(existsSync(`${repoPath}/.a3s`)).toBe(true);
    });

    it.each(['repoName', 'repoPath', 'publicURL'])('throws when %s is not configured', (key) => {
        delete validConfig[`arma3sync-lib.${key}`];

        expect(() => loadIndexWithConfig(validConfig)).toThrow(`${key} not configured`);
    });

    it.each(['hashConcurrency', 'zsyncConcurrency'])('passes %s on to the services', (key) => {
        validConfig[`arma3sync-lib.${key}`] = 0;

        expect(() => loadIndexWithConfig(validConfig)).toThrow('concurrency must be at least 1');
    });
});
