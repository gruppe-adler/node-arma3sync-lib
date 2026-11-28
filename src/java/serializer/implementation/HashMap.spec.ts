import {HashMap} from './HashMap';
import {bool} from './boolean';

function mapWithEntries(count: number): {[key: string]: boolean} {
    const map: {[key: string]: boolean} = {};
    for (let i = 0; i < count; i++) {
        map[`key${i}`] = true;
    }
    return map;
}

describe(HashMap.name, () => {
    it('serializes each value with the callback', () => {
        const serialized = HashMap({a: true, b: false}, v => bool(v));

        expect(serialized._$).toEqual({a: bool(true), b: bool(false)});
    });

    it.each([
        [0, 0],
        [1, 12],
        [16, 12],
        [17, 18],
        [24, 18],
        [25, 24],
    ])('uses the Java HashMap threshold for %i entries', (count, threshold) => {
        expect(HashMap(mapWithEntries(count), v => bool(v)).$.threshold).toBe(threshold);
    });

    it('uses a fixed threshold when given', () => {
        expect(HashMap(mapWithEntries(1), v => bool(v), 3).$.threshold).toBe(3);
    });
});
