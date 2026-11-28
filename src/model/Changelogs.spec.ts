import {Changelogs, maxChangelogs} from './Changelogs';
import {Changelog} from './Changelog';
import {ModDiffResult} from '../service/sync/SyncComparisonService';

const buildDate = new Date('2020-01-01');

describe(Changelogs.name, () => {
    it('creates changelogs from a dto', () => {
        const changelogs = Changelogs.fromDto({list: [{
            addons: ['@a'],
            buildDate,
            contentUpdated: false,
            deletedAddons: [],
            newAddons: ['@a'],
            revision: 1,
            updatedAddons: [],
        }]});

        expect(changelogs.list).toHaveLength(1);
        expect(changelogs.list[0]).toBeInstanceOf(Changelog);
        expect(changelogs.list[0].newAddons).toEqual(['@a']);
    });

    it('adds a changelog', () => {
        const changelog = new Changelog();
        const changelogs = new Changelogs();

        expect(changelogs.add(changelog)).toBe(changelogs);
        expect(changelogs.list).toEqual([changelog]);
    });

    it('keeps only the changelogs of the last 10 builds, like ArmA3Sync', () => {
        const old = Array.from({length: 12}, (_, revision) => Object.assign(new Changelog(), {revision}));
        const changelogs = new Changelogs(old).addFromDiff(
            new ModDiffResult([], [], [], []),
            {revision: 12, buildDate, repositoryContentUpdated: false} as any,
        );

        expect(maxChangelogs).toBe(10);
        expect(changelogs.list.map(changelog => changelog.revision)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    });

    it.each([
        [['@changed'], true],
        [[], false],
        [[], true],
    ])('adds a changelog from a diff with changed mods %j, content updated: %j', (changedMods, contentUpdated) => {
        const changelogs = new Changelogs().addFromDiff(
            new ModDiffResult(['@new', '@changed', '@kept', '@deleted'], ['@new'], changedMods, ['@deleted']),
            {revision: 2, buildDate, repositoryContentUpdated: contentUpdated} as any,
        );

        expect(changelogs.list[0]).toEqual(Object.assign(new Changelog(), {
            addons: ['@new', '@changed', '@kept'],
            buildDate,
            contentUpdated,
            deletedAddons: ['@deleted'],
            newAddons: ['@new'],
            revision: 2,
            updatedAddons: changedMods,
        }));
    });
});
