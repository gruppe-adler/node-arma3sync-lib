import {SyncTreeBranch} from './SyncTreeBranch';

const exampleTree = {
    name: 'foo',
    list: [
        {
            name: 'bar',
            sha1: 'something',
            size: 42,
            compressedSize: 0,
            compressed: false,
            deleted: false,
            updated: false,
        },
        {
            name: 'addons',
            list: [],
            updated: false,
            hidden: false,
            deleted: false,
            markAsAddon: false
        }
    ],
    updated: false,
    hidden: false,
    deleted: false,
    markAsAddon: true,
};

describe(SyncTreeBranch.name, () => {
    describe('fromSyncTreeDirectoryDto', () => {
        it('creates leaves and branches according to its list', () => {
            const branch = SyncTreeBranch.fromSyncTreeDirectoryDto(exampleTree, '/path', 'blub');
            expect(Object.keys(branch.leaves)).toHaveLength(1);
            expect(branch.leaves['bar'].name).toBe('bar');
            expect(branch.leaves['bar'].path).toBe('/path/foo/bar');
            expect(Object.keys(branch.branches)).toHaveLength(1);
            expect(branch.branches['addons'].name).toBe('addons');
            expect(branch.branches['addons'].path).toBe('/path/foo/addons');
        });
        it('passes on its own name as addon, if marked as addon', () => {
            const branch = SyncTreeBranch.fromSyncTreeDirectoryDto(exampleTree, '/path', '');
            expect(branch.leaves['bar'].addon).toBe('foo');
        });
        it('keeps the outer addon inside an addon, like ArmA3Sync', () => {
            const branch = SyncTreeBranch.fromSyncTreeDirectoryDto(exampleTree, '/path', 'blub');
            expect(branch.isAddon).toBe(true);
            expect(branch.leaves['bar'].addon).toBe('blub');
        });
    })
});

describe('getAddonNames', () => {
    const branch = (name: string, isAddon: boolean, branches: SyncTreeBranch[] = []) =>
        new SyncTreeBranch(name, '/' + name, isAddon, Object.fromEntries(branches.map(b => [b.name, b])), {});

    it('lists the outermost addon folders, like ArmA3Sync', () => {
        const root = SyncTreeBranch.root({
            '@ace': branch('@ace', true, [branch('optionals', true), branch('addons', false)]),
            'group': branch('group', false, [branch('@cba', true), branch('empty', false)]),
            'loose': branch('loose', false),
        }, {});

        expect(root.getAddonNames().sort()).toEqual(['@ace', '@cba']);
    });
});

describe(SyncTreeBranch.fromSyncTreeRoot.name, () => {
    it('creates a nameless, non-addon root with branches and leaves', () => {
        const root = SyncTreeBranch.fromSyncTreeRoot({...exampleTree, name: 'racine', markAsAddon: false});

        expect(root.name).toBe('');
        expect(root.path).toBe('');
        expect(root.isAddon).toBe(false);
        expect(Object.keys(root.branches)).toEqual(['addons']);
        expect(Object.keys(root.leaves)).toEqual(['bar']);
        expect(root.leaves['bar'].path).toBe('/bar');
        expect(root.leaves['bar'].addon).toBe('');
    });
});
