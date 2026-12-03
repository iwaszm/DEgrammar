import { verbs } from '../../data/verbs.js';

const tokens = text => Array.from(text.matchAll(/[\p{L}\p{M}\d]+/gu), match => ({
    word: match[0].normalize('NFC').toLocaleLowerCase('de'),
    start: match.index,
    end: match.index + match[0].length,
}));
const verbTable = new Map(verbs.map(verb => [verb.infinitive, verb]));
const separable = ['auseinander', 'aufeinander', 'herunter', 'heraus', 'hinein', 'zurück', 'zurecht', 'weiter',
    'herum', 'zusammen', 'entgegen', 'durch', 'unter', 'über', 'vorbei', 'wieder', 'drauf', 'glatt',
    'hoch', 'bloß', 'kalt', 'nahe', 'wahr', 'weg', 'nach', 'mit', 'ein', 'aus', 'auf', 'vor', 'los',
    'ab', 'an', 'bei', 'hin', 'her', 'rein', 'raus', 'zu', 'um'];
const inseparable = ['miss', 'ent', 'emp', 'ver', 'zer', 'be', 'er', 'ge'];
const functionWords = new Set(('sich jemand jemanden jemandem jemandes etwas einer eines mich mir dich dir uns euch ihm ihn ihr ' +
    'ich du er sie es wir man die der das ein eine einem einen den dem des seine mein meine nicht ist hat haben sein ' +
    'an am auf aus bei bis durch für gegen hinter im in ins mit nach neben ob ohne seit über um unter vom von vor zu zum zur ' +
    'oder und').split(' '));
const joiningWords = new Set('mich mir dich dir uns euch sich an am auf aus bei durch für im in ins mit nach über um vom von vor zu zum zur'.split(' '));
const adjectiveEndings = ['e', 'en', 'em', 'er', 'es'];
const nounEndings = ['', 'e', 'en', 'n', 'er', 'ern', 'es', 's'];
const extraForms = {
    angestellter: ['angestellte', 'angestellten'],
    beichten: ['gebeichtet'],
    dasselbe: ['derselbe', 'dieselbe', 'denselben', 'demselben', 'derselben', 'dieselben'],
    entscheiden: ['entschied', 'entschieden'],
    erschrecken: ['erschrak', 'erschrocken'],
    hauen: ['gehauen'],
    müssen: ['müsste', 'müsstest', 'müssten', 'müsstet'],
    schaffen: ['schuf', 'schufen', 'geschaffen'],
    sollen: ['soll', 'sollte', 'sollten'],
    streichen: ['strich', 'strichen', 'gestrichen'],
};

function inflectedNoun(word) {
    const umlaut = word.replace(/au|[aou](?=[^aou]*$)/, letter => ({ au: 'äu', a: 'ä', o: 'ö', u: 'ü' })[letter]);
    return new Set([word, umlaut].flatMap(stem => nounEndings.map(ending => stem + ending)));
}

function conjugatedVerb(infinitive, withGe = true) {
    const known = verbTable.get(infinitive);
    if (known) {
        return [
            infinitive, ...known.conjugations, ...known.pastConjugations,
            known.pastInfo.match(/\p{L}+(?=\s*\)$)/u)?.[0],
        ].filter(Boolean);
    }
    if (!/^[\p{L}]{3,}n$/u.test(infinitive)) return [infinitive];
    const stem = infinitive.replace(/(?:en|n)$/, '');
    const extra = /(?:[dt]|[^aeiouäöülmnr][mn])$/.test(stem) ? 'e' : '';
    return [infinitive, stem, stem + 'e', stem + extra + 'st', stem + extra + 't',
        stem + extra + 'te', stem + extra + 'test', stem + extra + 'ten', stem + extra + 'tet',
        (withGe ? 'ge' : '') + stem + extra + 't'];
}

function verbForms(word) {
    const prefix = separable.find(part => {
        const base = word.slice(part.length);
        return word.startsWith(part) && base.endsWith('n') && (base.length >= 4 || verbTable.has(base));
    });
    const presentParticiple = [word + 'd', ...adjectiveEndings.map(ending => word + 'd' + ending)];
    if (prefix) {
        const base = word.slice(prefix.length);
        const baseForms = conjugatedVerb(base, !base.endsWith('ieren'));
        const single = new Set([...conjugatedVerb(word, false), ...baseForms.map(form => prefix + form),
            ...(extraForms[base] || []).map(form => prefix + form), prefix + 'zu' + base, ...presentParticiple]);
        const detached = [...baseForms.slice(0, -1), ...(extraForms[base] || []).filter(form => !/^ge/.test(form))];
        const participle = baseForms.at(-1);
        if (['durch', 'unter', 'über', 'um', 'wieder'].includes(prefix)) {
            single.add(prefix + participle.replace(/^ge/, ''));
        }
        return { single, prefix, participle, baseForms: new Set(detached) };
    }
    const attached = inseparable.find(part => word.startsWith(part) && verbTable.has(word.slice(part.length)));
    const single = new Set([...conjugatedVerb(word, !attached && !word.endsWith('ieren')), ...presentParticiple]);
    if (!attached && inseparable.some(part => word.startsWith(part))) {
        single.add(conjugatedVerb(word, false).at(-1));
    }
    if (attached) {
        for (const form of conjugatedVerb(word.slice(attached.length))) {
            single.add(attached + form.replace(/^ge/, ''));
        }
    }
    return { single };
}

function matchesSeparable(tokensInExample, text, baseIndex, prefix) {
    for (let i = baseIndex + 1; i < tokensInExample.length; i++) {
        const token = tokensInExample[i];
        if (/[.!?,;:\n]/.test(text.slice(tokensInExample[i - 1].end, token.start))) break;
        if (token.word !== prefix) continue;
        const next = tokensInExample[i + 1];
        if (!next || /^[\s»“”"'’]*[.!?,;:\n]/.test(text.slice(token.end, next.start))
            || ['und', 'oder', 'aber'].includes(next.word)) return i;
    }
    return -1;
}

function markForms(marked, example, text, word, kind) {
    const verb = kind === 'verb' ? verbForms(word) : null;
    const adjectiveStem = word.endsWith('e') ? word.slice(0, -1) : word;
    const variants = verb?.single ?? (kind === 'nomen' ? inflectedNoun(word)
        : new Set([word, ...(kind === 'adjektiv' ? adjectiveEndings.map(ending => adjectiveStem + ending) : [])]));
    for (const form of extraForms[word] || []) variants.add(form);
    for (const [i, token] of example.entries()) {
        if (variants.has(token.word)) marked.add(i);
        if (verb?.prefix && token.word === verb.participle && example[i - 1]?.word === verb.prefix
            && /^\s+$/.test(text.slice(example[i - 1].end, token.start))) {
            marked.add(i - 1);
            marked.add(i);
        }
        if (!verb?.prefix || !verb.baseForms.has(token.word)) continue;
        const prefixIndex = matchesSeparable(example, text, i, verb.prefix);
        if (prefixIndex !== -1) {
            marked.add(i);
            marked.add(prefixIndex);
        }
    }
}

function phraseWordKind(word, title) {
    if (/^[A-ZÄÖÜ]/.test(title)) return 'nomen';
    return /(?:en|eln|ern)$/.test(word) ? 'verb' : 'adjektiv';
}

function isNearAnchor(example, text, i, anchors) {
    return [...anchors].some(anchor => Math.abs(anchor - i) <= 8 && !/[.!?;\n]/.test(
        text.slice(example[Math.min(anchor, i)].end, example[Math.max(anchor, i)].start)
    ));
}

export function exampleParts(text, entry) {
    const example = tokens(text);
    const heading = tokens(entry.word);
    const core = tokens(entry.core);
    const marked = new Set();
    const affixes = entry.word.split(/\s*\/\s*/);
    const isAffix = affixes.every(affix => /^(?:-\p{L}+|\p{L}+-)$/u.test(affix));
    if (isAffix) {
        for (const [i, token] of example.entries()) {
            if (affixes.some(affix => {
                const word = affix.replace('-', '').toLowerCase();
                if (!affix.startsWith('-') && (separable.includes(word) || word === 'drauflos') && token.word === word) return true;
                return token.word.length > word.length && (affix.startsWith('-')
                    ? token.word.endsWith(word) || (word === 'eln' && /el(?:e|st|t|te|ten|test|tet)$/.test(token.word))
                    : token.word.startsWith(word) || (word === 'herum' && token.word.startsWith('rum')));
            })) marked.add(i);
        }
    }
    for (let i = 0; !isAffix && heading.length && i + heading.length <= example.length; i++) {
        if (heading.every((token, offset) => token.word === example[i + offset].word
            && (!offset || !/[^\s-]/.test(text.slice(example[i + offset - 1].end, example[i + offset].start))))) {
            heading.forEach((_, offset) => marked.add(i + offset));
        }
    }
    if (!isAffix && (!marked.size || heading.length === 1)) {
        const specifiesCase = /\+\s*(?:Nominativ|Akkusativ|Dativ|Genitiv)$/i.test(entry.word);
        if (core.length === 1 && (heading.length === 1 || specifiesCase || !functionWords.has(core[0].word) || core[0].word === 'haben')) {
            const kind = entry.kind === 'wortgruppe' ? phraseWordKind(core[0].word, entry.core) : entry.kind;
            markForms(marked, example, text, core[0].word, kind);
        }
        if (heading.length > 1) {
            const anchors = new Set(marked);
            for (const token of heading.filter(item => !functionWords.has(item.word))) {
                const headingText = entry.word.slice(token.start, token.end);
                const matches = new Set();
                markForms(matches, example, text, token.word, phraseWordKind(token.word, headingText));
                for (const i of matches) {
                    if (!anchors.size || isNearAnchor(example, text, i, anchors)) marked.add(i);
                }
            }
        }
        if (heading.length > 1) {
            const connectors = new Set(heading.map(token => token.word).filter(word => joiningWords.has(word)));
            if (heading[0].word === 'sich') {
                for (const reflexive of ['mich', 'mir', 'dich', 'dir', 'uns', 'euch']) connectors.add(reflexive);
            }
            for (const [i, token] of example.entries()) {
                if (connectors.has(token.word) && marked.has(i - 1)
                    && /^\s+$/.test(text.slice(example[i - 1].end, token.start))) marked.add(i);
            }
        }
    }

    const ranges = [];
    for (const i of [...marked].sort((a, b) => a - b)) {
        const { start, end } = example[i];
        const last = ranges.at(-1);
        if (last && /^[\s-]*$/.test(text.slice(last.end, start))) last.end = end;
        else ranges.push({ start, end });
    }
    const parts = [];
    let cursor = 0;
    for (const { start, end } of ranges) {
        if (cursor < start) parts.push({ text: text.slice(cursor, start), bold: false });
        parts.push({ text: text.slice(start, end), bold: true });
        cursor = end;
    }
    if (cursor < text.length) parts.push({ text: text.slice(cursor), bold: false });
    return parts;
}
