import {ArrayList} from './ArrayList';
import {HashMap} from './HashMap';
import {Date as JavaDate} from './Date';
import {bool} from './boolean';
import {HashSet} from './HashSet';

export const java = {
    util: {
        ArrayList: ArrayList,
        HashMap: HashMap,
        HashSet: HashSet,
        Date: JavaDate,
    },
    boolean: bool,
};

