import {A3sChangelogsDto} from './A3sChangelogsDto';
import {Changelog} from './Changelog';
import {ModDiffResult} from '../service/sync/SyncComparisonService';
import {A3sServerInfoDto} from './A3sServerInfoDto';

/** ArmA3Sync keeps the changelogs of the last 10 builds */
export const maxChangelogs = 10;

export class Changelogs implements A3sChangelogsDto {
    constructor(
        public list: Changelog[] = []
    ) {}
    public static fromDto(a3sChangelogs: A3sChangelogsDto): Changelogs {
        return new Changelogs(a3sChangelogs.list.map(_ => Changelog.fromDto(_)));
    }

    public add(changelog: Changelog): Changelogs {
        this.list.push(changelog);

        return this;
    }

    public addFromDiff(diff: ModDiffResult, serverInfo: A3sServerInfoDto): Changelogs {
        const changelog = new Changelog();
        changelog.updatedAddons = diff.changedMods;
        changelog.revision = serverInfo.revision;
        changelog.buildDate = serverInfo.buildDate;
        // the addons of the new build, like ArmA3Sync (diff.all also has the deleted ones)
        changelog.addons = diff.all.filter(addon => !diff.deletedMods.includes(addon));
        changelog.newAddons = diff.newMods;
        changelog.deletedAddons = diff.deletedMods;
        // the launcher uses this to tell whether a client that is behind has anything to download
        changelog.contentUpdated = serverInfo.repositoryContentUpdated;

        this.list.push(changelog);
        if (this.list.length > maxChangelogs) {
            this.list.splice(0, this.list.length - maxChangelogs);
        }

        return this;
    }
}
