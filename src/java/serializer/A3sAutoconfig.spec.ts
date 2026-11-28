import {serializeA3sAutoconfig} from './A3sAutoconfig';
import {A3sAutoconfigDto, A3sEncryption, A3sFavoriteServerDto, A3sProtocolTypeHTTP} from '../../dto/A3sAutoconfigDto';
import {GenericJObject} from './interfaces';
import {writeJavaObject} from './stream';
import {InputObjectStream} from 'java.io';

function getAutoconfig(): A3sAutoconfigDto {
    return {
        favoriteServers: [],
        protocole: {
            connectionTimeOut: '300000',
            encryptionMode: null,
            login: 'anonymous',
            password: '',
            port: '80',
            protocolType: A3sProtocolTypeHTTP,
            readTimeOut: '300000',
            url: 'example.invalid/repo',
        },
        repositoryName: 'test-repo',
    };
}

const favoriteServer: A3sFavoriteServerDto = {
    name: 'Main Server',
    ipAddress: 'game.example.invalid',
    port: 2302,
    password: 'secret',
    selected: false,
    modsetName: 'Main Modset',
    repositoryName: 'test-repo',
};

function protocolFields(serialized: GenericJObject): {[key: string]: unknown} {
    return (serialized.$.protocole as GenericJObject).$;
}

describe(serializeA3sAutoconfig.name, () => {
    it('serializes an autoconfig without favorite servers', () => {
        const serialized = serializeA3sAutoconfig(getAutoconfig());

        expect(serialized.$.repositoryName).toBe('test-repo');
        expect(serialized.$class.name).toBe('fr.soe.a3s.domain.repository.AutoConfig');
    });

    it('writes validateSSLCertificate, defaulting to true', () => {
        expect(protocolFields(serializeA3sAutoconfig(getAutoconfig())).validateSSLCertificate).toBe(true);

        const autoconfig = getAutoconfig();
        autoconfig.protocole.validateSSLCertificate = false;
        expect(protocolFields(serializeA3sAutoconfig(autoconfig)).validateSSLCertificate).toBe(false);
    });

    it('declares the protocol fields in Java serialization order', () => {
        const protocole = serializeA3sAutoconfig(getAutoconfig()).$.protocole as GenericJObject;

        expect(protocole.$class.superClass!.fields.map(f => f.name)).toEqual([
            'validateSSLCertificate',
            'connectionTimeOut', 'encryptionMode', 'login', 'password', 'port', 'protocolType', 'readTimeOut', 'url',
        ]);
    });

    it('serializes favorite servers', () => {
        const autoconfig = getAutoconfig();
        autoconfig.favoriteServers = [favoriteServer, {...favoriteServer, name: 'Second Server', port: 2402, selected: true}];

        const serialized = serializeA3sAutoconfig(autoconfig);
        const servers = (serialized.$.favoriteServers as GenericJObject)._$ as GenericJObject[];

        expect(servers).toHaveLength(2);
        expect(servers[0].$class.name).toBe('fr.soe.a3s.domain.configration.FavoriteServer');
        expect(servers[0].$class.serialVersionUID).toBe('4613236292596702132');
        expect(servers[0].$class.fields.map(f => f.name)).toEqual(
            ['port', 'selected', 'ipAddress', 'modsetName', 'name', 'password', 'repositoryName']);

        const decoded = new InputObjectStream(writeJavaObject(serialized), false).readObject();
        expect(decoded.favoriteServers).toEqual(autoconfig.favoriteServers);
    });

    it('does not support encryption', () => {
        const autoconfig = getAutoconfig();
        autoconfig.protocole.encryptionMode = {description: 'TLS', encryption: A3sEncryption.EXPLICIT_SSL};

        expect(() => serializeA3sAutoconfig(autoconfig)).toThrow('encryptionMode not supported');
    });
});
