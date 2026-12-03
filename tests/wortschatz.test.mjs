import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { definitionUsage, rankWortschatz, sampleWortschatz, wordId } from '../assets/js/features/wortschatz.js';
import { exampleParts } from '../assets/js/features/wortschatz-examples.js';
import { indexFamilyWords, indexPrepCombinations, indexWortgruppen } from '../assets/js/features/wortschatz-links.js';

const entries = [
    { word: 'zuliebe', core: 'zuliebe', kind: 'weitere', senses: [] },
    { word: 'sich auf etwas freuen', core: 'freuen', kind: 'verb', senses: [{ definition: 'Etwas mit Vorfreude erwarten.' }] },
    { word: 'sich etwas zu Herzen nehmen', core: 'Herz', kind: 'wortgruppe', senses: [] },
    { word: 'an den Haaren herbeiziehen', core: 'Haar', kind: 'wortgruppe', senses: [] },
    { word: 'Ärger', core: 'Ärger', kind: 'nomen', senses: [] },
    { word: 'übersetzen', core: 'übersetzen', kind: 'verb', senses: [] },
    { word: 'Öl', core: 'Öl', kind: 'nomen', senses: [] },
];

test('Wortschatz displays explicit usage labels independently of the definition', () => {
    assert.deepEqual(definitionUsage('Umgangssprachlich: etwas verstehen oder begreifen.'), {
        label: 'Umgangssprachlich', text: 'Etwas verstehen oder begreifen.',
    });
    assert.deepEqual(definitionUsage('Gehobene Konjunktion im Sinn von obwohl.'), {
        label: 'Gehoben', text: 'Konjunktion im Sinn von obwohl.',
    });
    assert.deepEqual(definitionUsage('Formeller und ernster als zugeben.'), {
        text: 'Formeller und ernster als zugeben.',
    });
});

test('Verb combinations link to matching Wortgruppen even with abbreviated introductory objects', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const href = indexWortgruppen(data.entries);
    assert.equal(href('etw. in Erfahrung bringen'), '#wortschatz/wortgruppe/in%20Erfahrung%20bringen');
    assert.equal(href('etw. Glauben schenken'), '#wortschatz/wortgruppe/jemandem%20oder%20etwas%20Glauben%20schenken');
    assert.equal(href('Platz nehmen'), '#wortschatz/verb/Platz%20nehmen');
    assert.equal(href('Rücksicht auf jdn./etw. nehmen'),
        '#wortschatz/wortgruppe/R%C3%BCcksicht%20auf%20jemanden%20oder%20etwas%20nehmen');
    assert.equal(href('zur Sprache kommen'), '#wortschatz/wortgruppe/zur%20Sprache%20kommen');
    assert.equal(indexWortgruppen([
        { word: 'etwas greifen', kind: 'wortgruppe' },
        { word: 'jemanden greifen', kind: 'wortgruppe' },
    ])('etw. greifen'), null);
});

test('Family links accept article variants without picking an ambiguous noun', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const href = indexFamilyWords(data.entries);
    assert.equal(href('Absicht', 'nomen'), '#wortschatz/nomen/Absicht');
    assert.equal(href('Halt', 'nomen'), '#wortschatz/nomen/Der%20Halt');
    assert.equal(href('greifen', 'verb'), '#wortschatz/verb/greifen');
    const homonyms = indexFamilyWords([{ word: 'der See', kind: 'nomen' }, { word: 'die See', kind: 'nomen' }]);
    assert.equal(homonyms('der See', 'nomen'), '#wortschatz/nomen/der%20See');
    assert.equal(homonyms('See', 'nomen'), null);
});

test('Prepositional links match the governing expression, preposition and word class', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const href = indexPrepCombinations(data.entries);
    assert.equal(href('bestehen in', 'verb', 'in'), '#wortschatz/wortgruppe/in%20etwas%20bestehen');
    assert.equal(href('bestehen auf', 'verb', 'auf'), '#wortschatz/wortgruppe/auf%20etwas%20bestehen');
    assert.equal(href('sich sorgen um', 'verb', 'um'),
        '#wortschatz/wortgruppe/sich%20um%20jemanden%20oder%20etwas%20sorgen');
    assert.equal(href('Einsicht in', 'norm', 'in'), '#wortschatz/nomen/Einsicht');
    assert.equal(href('neidisch auf', 'adj', 'auf'),
        '#wortschatz/adjektiv/neidisch%20auf%20jemanden%20oder%20etwas%20sein');
    assert.equal(href('bestehen in', 'verb', 'auf'), undefined);
    assert.equal(href('sorgen um', 'verb', 'um'), undefined);
    assert.equal(href('Einsicht in', 'verb', 'in'), undefined);
});

test('The past-time lesson includes the expressions taught, with source-linked examples', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const source = '20btdxHqWD8';
    const vocabulary = data.entries.filter(entry => entry.senses.some(sense =>
        sense.reviewed && sense.sources.includes(source) && sense.examples.some(example => example.source === source)));
    assert.deepEqual(new Set(vocabulary.map(entry => entry.word)), new Set([
        'vor einem Augenblick', 'vor wenigen Augenblicken', 'eben', 'gerade', 'gerade eben', 'vorhin',
        'die Tage', 'Bis die Tage!', 'letztens', 'neulich', 'vor Kurzem', 'vor nicht allzu langer Zeit',
        'vor kurzer Zeit', 'kürzlich', 'jüngst', 'unlängst', 'vor einer Weile', 'vor einer ganzen Weile',
        'früher', 'damals',
    ]));
    assert.equal(vocabulary.find(entry => entry.word === 'die Tage').senses.length, 2);
    const pattern = data.entries.find(entry => entry.word === 'vor + Dativ');
    assert.equal(pattern.core, 'vor');
    assert.deepEqual(exampleParts(pattern.senses[0].examples[0].text, pattern)
        .filter(part => part.bold).map(part => part.text), ['vor']);
});

test('The two verb-preposition lessons retain every taught combination and its source', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const lessons = [
        ['PNFZ7hi7ioM', [
            'bestehen aus', 'auf etwas bestehen', 'in etwas bestehen', 'sorgen für',
            'sich um jemanden oder etwas sorgen', 'von jemandem oder etwas halten',
            'jemanden für etwas halten', 'zu jemandem halten', 'von jemandem oder etwas sprechen',
            'über jemanden oder etwas sprechen', 'es handelt sich um', 'von etwas handeln',
            'an etwas leiden', 'unter etwas leiden',
        ]],
        ['Ql_seGH16KA', [
            'für jemanden schwärmen', 'von etwas oder jemandem schwärmen',
            'jemanden über etwas unterrichten', 'jemanden in etwas unterrichten',
            'etwas unter etwas verstehen', 'etwas von etwas verstehen', 'zu jemandem stoßen',
            'auf etwas stoßen', 'bestehen aus', 'auf etwas bestehen', 'auf etwas sparen',
            'an etwas sparen', 'etwas auf etwas schätzen', 'etwas an jemandem oder etwas schätzen',
        ]],
    ];
    for (const [source, words] of lessons) {
        assert.ok(data.sources[source]);
        for (const word of words) {
            const entry = data.entries.find(candidate => candidate.word === word);
            const senses = entry?.senses.filter(sense => sense.reviewed && sense.sources.includes(source)
                && sense.examples.some(example => example.source === source));
            const expected = word === 'von jemandem oder etwas sprechen' ? 2 : 1;
            assert.equal(senses?.length, expected, `${source}: ${word}`);
        }
    }
});

test('Wortschatz samples at most ten distinct entries from the selected word class', () => {
    const verbs = Array.from({ length: 20 }, (_, index) => ({ kind: 'verb', word: `Verb ${index}` }));
    const source = [...verbs, ...entries];
    const sample = sampleWortschatz(source, 'verb');
    assert.equal(sample.length, 10);
    assert.equal(new Set(sample.map(wordId)).size, 10);
    assert.ok(sample.every(entry => entry.kind === 'verb' && source.includes(entry)));
    assert.deepEqual(source, [...verbs, ...entries]);
    assert.equal(sampleWortschatz(entries, 'nomen').length, 2);
});

test('Wortschatz filters by word class and searches terms, expressions and definitions', () => {
    assert.deepEqual(rankWortschatz(entries, 'auf freuen', 'verb').map(match => match.entry.core), ['freuen']);
    assert.deepEqual(rankWortschatz(entries, 'Vorfreude').map(match => match.entry.core), ['freuen']);
    assert.deepEqual(rankWortschatz(entries, 'ol', 'nomen').map(match => match.entry.core), ['Öl']);
    assert.equal(rankWortschatz(entries, 'herz', 'verb').length, 0);
});

test('hybrid search keeps exact entries first, deduplicates results and respects word class', () => {
    const abarbeiten = { word: 'abarbeiten', core: 'abarbeiten', kind: 'verb', senses: [{ definition: 'Nach und nach erledigen.' }] };
    const variant = { word: 'ausarbeiten', core: 'ausarbeiten', kind: 'verb', senses: [{ definition: 'Im Detail entwickeln.' }] };
    const evidence = { word: 'Arbeitsplan', core: 'Arbeitsplan', kind: 'nomen', senses: [
        { definition: 'Ein Plan für anstehende Aufgaben.', examples: [{ text: 'Den Plan werden wir heute abarbeiten.' }] },
    ] };
    const results = rankWortschatz([variant, evidence, abarbeiten], 'abarbeiten', '', [
        { id: wordId(variant), sense: 0 },
        { id: wordId(abarbeiten), sense: 0 },
        { id: wordId(variant), sense: 0 },
    ]);
    assert.equal(results[0].entry, abarbeiten);
    assert.equal(results.filter(result => result.entry === variant).length, 1);
    assert.equal(results.find(result => result.entry === evidence).sense, 0);
    assert.deepEqual(rankWortschatz([variant, evidence, abarbeiten], 'abarbeiten', 'nomen', results).map(result => result.id),
        [wordId(evidence)]);
    assert.equal(wordId(entries[1]), 'verb/sich%20auf%20etwas%20freuen');
});

test('example emphasis preserves the transcript and highlights actual word forms', () => {
    const check = (word, core, kind, example, expected) => {
        const parts = exampleParts(example, { word, core, kind });
        assert.equal(parts.map(part => part.text).join(''), example);
        assert.deepEqual(parts.filter(part => part.bold).map(part => part.text), expected);
    };
    check('abarbeiten', 'abarbeiten', 'verb', 'Ich arbeite den Plan ab und gehe ins Büro.', ['arbeite', 'ab']);
    check('abarbeiten', 'abarbeiten', 'verb', 'Wir haben den Plan abgearbeitet.', ['abgearbeitet']);
    check('sich auf etwas freuen', 'freuen', 'verb', 'Ich freue mich auf das Geschenk.', ['freue mich auf']);
    check('unverzüglich', 'unverzüglich', 'adjektiv', 'Es kam eine unverzügliche Antwort.', ['unverzügliche']);
    check('der See', 'See', 'nomen', 'Der See ist im Sommer beliebt.', ['Der See']);
    check('er-', 'er', 'weitere', 'Er erwacht früh.', ['erwacht']);
    check('Gerundiv', 'Gerundiv', 'nomen', 'Die zu lesenden Bücher kosten Geld.', []);
});

test('anlegen includes all ten senses from the source lesson and sense-specific synonyms', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const relations = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz-relations.json', import.meta.url), 'utf8'));
    const entry = data.entries.find(item => wordId(item) === 'verb/anlegen');
    const lesson = entry.senses.filter(sense => sense.cards.some(card => card.startsWith('vE9kA7F8D5w:')));
    assert.equal(lesson.length, 10);
    assert.ok(lesson.every(sense => sense.reviewed && sense.examples.some(example => example.source === 'vE9kA7F8D5w')));
    assert.equal(relations.revision, data.revision);
    const near = relations.words['verb/anlegen'].synonyms;
    for (const [pattern, target] of [
        [/Kleidungsstück/, 'verb/anziehen'],
        [/Streit anfangen/, 'wortgruppe/sich%20in%20die%20Haare%20kriegen'],
        [/Geld investieren/, 'verb/investieren'],
    ]) {
        const index = entry.senses.findIndex(sense => pattern.test(sense.definition));
        assert.ok(near[index]?.some(link => link.id === target), `Missing ${target}`);
    }
});

test('lessons that announce a sense count have all the corresponding source cards', () => {
    const data = JSON.parse(readFileSync(new URL('../assets/data/reike-wortschatz.json', import.meta.url), 'utf8'));
    const byVideo = new Map();
    for (const entry of data.entries) {
        for (const sense of entry.senses) {
            for (const ref of sense.cards) {
                const id = ref.split(':')[0];
                if (!byVideo.has(id)) byVideo.set(id, new Set());
                byVideo.get(id).add(ref);
            }
        }
    }
    let checked = 0;
    for (const [id, title] of Object.entries(data.sources)) {
        const count = title.match(/\b([1-9]\d*)\s+(?:verschiedene\s+)?Bedeutungen\b/i);
        if (!count) continue;
        assert.ok(byVideo.get(id)?.size >= Number(count[1]), title);
        checked++;
    }
    assert.ok(checked >= 12);
    const [mainGanz] = rankWortschatz(data.entries, 'ganz');
    assert.equal(mainGanz.entry.senses.length, 5);
    for (const entry of data.entries) {
        for (const sense of entry.senses) {
            assert.doesNotMatch(sense.definition, /(?:^|\s)1[.)]\s.+\s2[.)]\s/s, entry.word);
        }
    }
});
