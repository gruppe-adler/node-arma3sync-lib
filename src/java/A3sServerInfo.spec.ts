import {serializeA3sServerInfo} from './A3sServerInfo';
import {readFileSync} from 'fs';
import {A3sServerInfoDto} from '../model/A3sServerInfoDto';

const exampleSerializedServerInfo = JSON.parse(readFileSync(__dirname + '/../../resources/test/serverinfo-serialized.json').toString());
const exampleServerInfo = JSON.parse(readFileSync(__dirname + '/../../resources/test/serverinfo-deserialized.json').toString()) as A3sServerInfoDto;

describe(serializeA3sServerInfo.name, () => {
    it('serializes!', () => {
        expect(serializeA3sServerInfo(exampleServerInfo)).toStrictEqual(exampleSerializedServerInfo);
    });
});

describe(serializeA3sServerInfo.name + ' with hidden folders', () => {
    it('serializes hidden folder paths as a HashSet of strings', () => {
        const serialized = serializeA3sServerInfo({...exampleServerInfo, hiddenFolderPaths: ['/@hidden', '/@secret']});
        const hiddenFolderPaths = serialized.$.hiddenFolderPaths as {_$: unknown, $class: {name: string}};

        expect(hiddenFolderPaths.$class.name).toBe('java.util.HashSet');
        expect(hiddenFolderPaths._$).toEqual(['/@hidden', '/@secret']);
    });
});
