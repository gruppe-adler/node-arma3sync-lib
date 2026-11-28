declare module 'java.io' {

    export function addObject(classname: any, convertor: any): any;
    function constants(): any;
    export function normalize(obj: boolean|string|number, type?: 'string'|'boolean'|'int'|'short'|'long'|'char'|'byte'|'float'|'double'): JObject<any>
    export function normalize<T>(obj: T, type: 'string'|'boolean'|'int'|'short'|'long'|'char'|'byte'|'float'|'double'): JObject<T>

    export interface JClass<T> {
        flags: number
        serialVersionUID: string
        fields: {classname?: string, name: keyof T, type: string}[]
        name: string
        superClass: null|JClass<any>
    }

    export interface JObject<T> {
        $: object
        $class: JClass<T>
        _$?: object
    }

    class InputStream {
        constructor(buf: Buffer, withType: boolean);
        readObject(): any;
    }

    class OutputStream {
        constructor();
        writeObject(obj: object): Buffer;
        /** the underlying `byte` ByteBuffer; `copy()` returns the bytes written so far */
        out: {copy(): Buffer};
    }

    export {
        InputStream as InputObjectStream,
        OutputStream as OutputObjectStream
    };
}
