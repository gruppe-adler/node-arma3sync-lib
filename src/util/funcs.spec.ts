import {toNameMap} from './funcs';

describe(toNameMap.name, () => {
    it('keeps names that exist on Object.prototype as plain entries', () => {
        const map = toNameMap([{name: 'constructor'}, {name: '__proto__'}, {name: 'toString'}]);

        expect(Object.keys(map).sort()).toEqual(['__proto__', 'constructor', 'toString']);
        expect(map['__proto__']).toEqual({name: '__proto__'});
        expect(map['hasOwnProperty']).toBeUndefined();
        expect(({} as any).polluted).toBeUndefined();
    });
});
