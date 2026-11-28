import {A3sSyncTreeDirectoryDto, A3sSyncTreeLeafDto} from './a3sSync';
import {SyncTreeLeaf} from './SyncTreeLeaf';
import {Path} from '../util/aliases';
import {toNameMap} from '../util/funcs';

export class SyncTreeBranch {
    constructor(
        public name: string,
        public path: string,
        public isAddon: boolean,
        public branches: { [name: string]: SyncTreeBranch },
        public leaves: { [name: string]: SyncTreeLeaf }
    ) {
        this.name = name;
        this.path = path;
        this.isAddon = isAddon;
        this.branches = branches;
        this.leaves = leaves;
    }

    public static fromSyncTreeDirectoryDto(dto: A3sSyncTreeDirectoryDto, parentPath: Path, addon: string): SyncTreeBranch {
        // outermost addon folder wins, see SyncGenerationService
        if (dto.markAsAddon && !addon) {
            addon = dto.name;
        }
        const path = parentPath + '/' + dto.name;

        return new SyncTreeBranch(
            dto.name,
            path,
            dto.markAsAddon,
            toNameMap(dto.list
                .filter(node => (node as any).list)
                .map(node => SyncTreeBranch.fromSyncTreeDirectoryDto(node as A3sSyncTreeDirectoryDto, path, addon))),
            toNameMap(dto.list
                .filter(node => (node as any).sha1)
                .map(node => SyncTreeLeaf.fromSyncTreeLeafDto(node as A3sSyncTreeLeafDto, path, addon))),
        );
    }

    public static fromSyncTreeRoot(dto: A3sSyncTreeDirectoryDto): SyncTreeBranch {
        return SyncTreeBranch.root(
            toNameMap(dto.list
                .filter(node => (node as any).list)
                .map(node => SyncTreeBranch.fromSyncTreeDirectoryDto(node as A3sSyncTreeDirectoryDto, '', ''))),
            toNameMap(dto.list
                .filter(node => (node as any).sha1)
                .map(node => SyncTreeLeaf.fromSyncTreeLeafDto(node as A3sSyncTreeLeafDto, '', ''))));
    }

    public static root(branches: { [name: string]: SyncTreeBranch }, leaves: { [name: string]: SyncTreeLeaf }): SyncTreeBranch {
        return new SyncTreeBranch('', '', false, branches, leaves);
    }

    /**
     * names of the addons in this tree, like ArmA3Sync determines them: the outermost folders marked as addon
     * (addon folders inside an addon folder are not addons of their own)
     */
    public getAddonNames(): string[] {
        return Object.values(this.branches).flatMap(branch => branch.isAddon ? [branch.name] : branch.getAddonNames());
    }

    public toDto(): A3sSyncTreeDirectoryDto {
        return {
            list: [
                ...Object.values(this.branches).map(dir => dir.toDto()),
                ...Object.values(this.leaves).map(leaf => leaf.toDto()),
            ],
            name: this.name || 'racine',
            markAsAddon: this.isAddon,
            deleted: false,
            updated: false,
            hidden: false,
        }
    }

}
