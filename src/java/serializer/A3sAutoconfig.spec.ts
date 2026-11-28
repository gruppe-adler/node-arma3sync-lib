import {serializeA3sAutoconfig} from './A3sAutoconfig';
import {A3sAutoconfigDto, A3sEncryption, A3sProtocolTypeHTTP} from '../../dto/A3sAutoconfigDto';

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

describe(serializeA3sAutoconfig.name, () => {
    it('serializes an autoconfig without favorite servers', () => {
        const serialized = serializeA3sAutoconfig(getAutoconfig());

        expect(serialized.$.repositoryName).toBe('test-repo');
        expect(serialized.$class.name).toBe('fr.soe.a3s.domain.repository.AutoConfig');
    });

    it('does not support favorite servers', () => {
        const autoconfig = getAutoconfig();
        autoconfig.favoriteServers = [{
            name: 'server',
            ipAddress: '127.0.0.1',
            port: 2302,
            password: '',
            selected: false,
            modSetName: '',
            repositoryName: 'test-repo',
        }];

        expect(() => serializeA3sAutoconfig(autoconfig)).toThrow('not supported');
    });

    it('does not support encryption', () => {
        const autoconfig = getAutoconfig();
        autoconfig.protocole.encryptionMode = {description: 'TLS', encryption: A3sEncryption.EXPLICIT_SSL};

        expect(() => serializeA3sAutoconfig(autoconfig)).toThrow('encryptionMode not supported');
    });
});
