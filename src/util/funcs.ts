export function toMap<T>(arr: T[], keyMapper: (elem: T) => string): { [key: string]: T } {
    // no prototype: keys are file names, and "constructor" or "__proto__" must not hit Object.prototype
    const result: { [key: string]: T } = Object.create(null);
    arr.forEach(elem => {
        result[keyMapper(elem)] = elem;
    });

    return result;
}

export function toNameMap<T extends { name: string }>(arr: T[]): { [key: string]: T } {
    return toMap(arr, _ => _.name);
}
