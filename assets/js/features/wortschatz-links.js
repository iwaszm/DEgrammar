import { wortschatzHref } from './wortschatz.js';

const normalize = text => text.normalize('NFC').trim().toLocaleLowerCase('de').replace(/\s+/g, ' ');
const withoutArticle = text => normalize(text).replace(/^(?:der|die|das|ein|eine) /, '');

function addLink(index, key, entry) {
    const href = wortschatzHref(entry);
    if (!index.has(key)) index.set(key, href);
    else if (index.get(key) !== href) index.set(key, null);
}

export function indexFamilyWords(entries) {
    const exact = new Map();
    const nouns = new Map();
    for (const entry of entries) {
        if (entry.kind !== 'verb' && entry.kind !== 'nomen') continue;
        addLink(exact, `${entry.kind}/${normalize(entry.word)}`, entry);
        if (entry.kind === 'nomen') addLink(nouns, withoutArticle(entry.word), entry);
    }
    return (word, kind) => {
        const key = `${kind}/${normalize(word)}`;
        if (exact.has(key)) return exact.get(key);
        if (kind === 'nomen') return nouns.get(withoutArticle(word));
        return undefined;
    };
}

const placeholders = /(?:^|\s)(?:(?:jdm|jdn|etw)\.(?:\s*\/\s*(?:jdm|jdn|etw)\.)*|(?:jemandem|jemanden|jemand|etwas)(?: oder (?:jemandem|jemanden|jemand|etwas))*)(?=\s|$)/g;
const withoutObjects = text => normalize(normalize(text).replace(placeholders, ' '));

export function indexWortgruppen(entries) {
    const links = new Map();
    for (const entry of entries) {
        if (entry.kind !== 'wortgruppe' && !(entry.kind === 'verb' && entry.word.includes(' '))) continue;
        addLink(links, withoutObjects(entry.word), entry);
    }
    return phrase => links.get(withoutObjects(phrase));
}

const prepositions = new Set('an auf aus bei durch für gegen gegenüber in mit nach über um unter von vor zu'.split(' '));
const prepAliases = new Map([
    ['angst vor etwas haben', [['norm', 'Angst vor'], ['verb', 'Angst haben vor']]],
    ['angst um jemanden haben', [['norm', 'Angst um'], ['verb', 'Angst haben um']]],
    ['einsicht', [['norm', 'Einsicht in']]],
    ['es handelt sich um', [['verb', 'es handelt sich um']]],
    ['rücksicht auf jemanden oder etwas nehmen', [['norm', 'Rücksicht auf']]],
    ['übersicht', [['norm', 'Übersicht über']]],
]);

function prepKey(type, head, prep) {
    return `${type}/${normalize(head)} ${normalize(prep)}`;
}

export function indexPrepCombinations(entries) {
    const links = new Map();
    for (const entry of entries) {
        const word = normalize(entry.word);
        for (const [type, combo] of prepAliases.get(word) ?? []) {
            const prep = combo.split(' ').at(-1);
            addLink(links, prepKey(type, combo.slice(0, -prep.length), prep), entry);
        }

        const tokens = withoutObjects(word).split(' ');
        if (entry.kind === 'adjektiv' && tokens.at(-1) === 'sein') tokens.pop();
        const prep = tokens.find(token => prepositions.has(token));
        if (!prep || tokens.filter(token => prepositions.has(token)).length !== 1) continue;
        const head = tokens.filter(token => token !== prep).join(' ');
        const type = { verb: 'verb', adjektiv: 'adj', nomen: 'norm' }[entry.kind];
        if (type) addLink(links, prepKey(type, head, prep), entry);
        if (entry.kind === 'wortgruppe' && (head === normalize(entry.core) || head === `sich ${normalize(entry.core)}`)) {
            addLink(links, prepKey('verb', head, prep), entry);
        }
    }
    return (combo, type, prep) => {
        const phrase = normalize(combo);
        const suffix = ` ${normalize(prep)}`;
        if (!phrase.endsWith(suffix)) return undefined;
        return links.get(prepKey(type, phrase.slice(0, -suffix.length), prep));
    };
}
