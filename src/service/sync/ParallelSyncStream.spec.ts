import {ParallelSyncStream} from './ParallelSyncStream';
import {SyncTreeBranch} from '../../model/SyncTreeBranch';
import {SyncTreeLeaf} from '../../model/SyncTreeLeaf';


const emptyTree = new SyncTreeBranch('', '', false, {}, {});

const deepTree = new SyncTreeBranch('', '', false, {
    '@ace': new SyncTreeBranch('@ace', '/@ace', true, {}, {
        'file.file': new SyncTreeLeaf('file.file', '@ace', '/@ace/file.file', 'somehash', 42),
    }),
}, {});

const broadTree = new SyncTreeBranch(
    '',
    '',
    false,
    {
        '@ace': new SyncTreeBranch(
            '@ace',
            '/@ace',
            true,
            {},
            {},
        )
    },
    {
        'file.file': new SyncTreeLeaf(
            'file.file',
            '',
            '/file.file',
            'somehash',
            1337,
        )
    }
);

describe(ParallelSyncStream, () => {
    it('does not emit if given empty roots', (done) => {
        const stream = new ParallelSyncStream(emptyTree, emptyTree);
        let calls = 0;
        stream.onLeaf(() => {
            calls += 1;
        });
        stream.onEnd(() => {
            expect(calls).toBe(0);
            done();
        });
        stream.start();
    });
    it('emits even if one tree does not have the respective node', (done) => {
        const stream = new ParallelSyncStream(deepTree, broadTree);
        const nodeCount = jest.fn();
        stream.onLeaf(nodeCount);
        stream.onEnd(() => {
            expect(nodeCount).toHaveBeenCalledTimes(2);

            expect(nodeCount).toHaveBeenCalledWith({
                a: deepTree.branches['@ace'].leaves['file.file'],
                b: null,
            });

            expect(nodeCount).toHaveBeenCalledWith({
                a: null,
                b: broadTree.leaves['file.file'],
            });
            done();
        });
        stream.start();
    });
    it('emits each leaf once when both trees have it', (done) => {
        const stream = new ParallelSyncStream(deepTree, deepTree);
        const nodeCount = jest.fn();
        stream.onLeaf(nodeCount);
        stream.onEnd(() => {
            expect(nodeCount).toHaveBeenCalledTimes(1);
            expect(nodeCount).toHaveBeenCalledWith({
                a: deepTree.branches['@ace'].leaves['file.file'],
                b: deepTree.branches['@ace'].leaves['file.file'],
            });
            done();
        });
        stream.start();
    });
});

describe(ParallelSyncStream.name + ' once started', () => {
    it('does not accept new subscribers', () => {
        const stream = new ParallelSyncStream(emptyTree, emptyTree);
        stream.start();

        expect(() => stream.onLeaf(() => {})).toThrow('cannot subscribe to running stream');
        expect(() => stream.onEnd(() => {})).toThrow('cannot subscribe to running stream');
    });
});

describe(ParallelSyncStream.name + ' with file names that exist on Object.prototype', () => {
    const leaf = (name: string, sha1: string) => new SyncTreeLeaf(name, '', `/${name}`, sha1, 1);

    it.each(['constructor', 'toString', 'hasOwnProperty'])('emits a file named %j that exists on one side only', (name) => {
        const a = new SyncTreeBranch('', '', false, {}, {[name]: leaf(name, 'x')});
        const b = new SyncTreeBranch('', '', false, {}, {});
        const leaves: unknown[] = [];

        const stream = new ParallelSyncStream(a, b);
        stream.onLeaf(context => leaves.push(context));
        stream.start();

        expect(leaves).toEqual([{a: a.leaves[name], b: null}]);
    });
});
