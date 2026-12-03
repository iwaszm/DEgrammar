import { exampleParts } from './wortschatz-examples.js';

const collator = new Intl.Collator('de', { sensitivity: 'base' });
const kindLabels = {
    verb: 'Verb', adjektiv: 'Adjektiv', nomen: 'Nomen', wortgruppe: 'Wortgruppe', weitere: 'Weitere'
};
const dataUrl = new URL('../../data/reike-wortschatz.json', import.meta.url);
const relationsUrl = new URL('../../data/reike-wortschatz-relations.json', import.meta.url);
const searchUrl = new URL('../../../api/wortschatz/search', import.meta.url);
const listRoute = 'wortschatz';
let vocabularyRequest;

export function loadWortschatzData() {
    vocabularyRequest ??= fetch(dataUrl).then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    }).catch(error => {
        vocabularyRequest = undefined;
        throw error;
    });
    return vocabularyRequest;
}

const normalize = text => text.toLocaleLowerCase('de').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

export const wordId = entry => `${entry.kind}/${encodeURIComponent(entry.word)}`;
export const wortschatzHref = entry => `#${listRoute}/${wordId(entry)}`;
const compareEntries = (a, b) => collator.compare(a.core, b.core)
    || collator.compare(a.word, b.word)
    || collator.compare(a.kind, b.kind);

function lexicalMatch(entry, query, terms) {
    const word = normalize(entry.word);
    const core = normalize(entry.core);
    const texts = entry.senses.map(sense => normalize(
        [sense.definition, ...(sense.examples || []).map(example => example.text)].join(' ')
    ));
    let best = -1;
    let hits = 0;
    for (const [index, text] of texts.entries()) {
        const score = terms.filter(term => text.includes(term)).length;
        if (score > hits) {
            hits = score;
            best = index;
        }
    }
    if (word === query) return { tier: 4, sense: best };
    if (core === query) return { tier: 3, sense: best };
    if (terms.every(term => word.includes(term) || core.includes(term))) return { tier: 2, sense: best };
    const textMatch = texts.findIndex(text => terms.every(term => word.includes(term) || core.includes(term) || text.includes(term)));
    if (textMatch !== -1) {
        return { tier: 1, sense: textMatch };
    }
    return null;
}

export function rankWortschatz(entries, query, kind = '', semantic = []) {
    const cleaned = normalize(query);
    if (!cleaned) return [];
    const terms = cleaned.split(' ');
    const byId = new Map(entries.filter(entry => !kind || entry.kind === kind).map(entry => [wordId(entry), entry]));
    const exact = [];
    const lexical = [];
    for (const [id, entry] of byId) {
        const match = lexicalMatch(entry, cleaned, terms);
        if (!match) continue;
        const result = { id, entry, ...match };
        (match.tier >= 3 ? exact : lexical).push(result);
    }
    const spelling = query.trim().normalize('NFC');
    exact.sort((a, b) => b.tier - a.tier
        || Number(b.entry.word === spelling) - Number(a.entry.word === spelling)
        || collator.compare(a.entry.word, b.entry.word)
        || b.entry.senses.length - a.entry.senses.length
        || compareEntries(a.entry, b.entry));
    lexical.sort((a, b) => b.tier - a.tier || compareEntries(a.entry, b.entry));
    const exactIds = new Set(exact.map(match => match.id));
    const fused = new Map(lexical.map((match, index) => [match.id, { ...match, score: 1 / (60 + index) }]));
    const seen = new Set();
    for (const [index, match] of semantic.entries()) {
        const entry = byId.get(match.id);
        if (!entry || exactIds.has(match.id) || seen.has(match.id)) continue;
        seen.add(match.id);
        const result = fused.get(match.id) || { id: match.id, entry, score: 0 };
        result.score += 1 / (60 + index);
        result.sense = match.sense;
        fused.set(match.id, result);
    }
    return exact.concat([...fused.values()].sort((a, b) => b.score - a.score || compareEntries(a.entry, b.entry)));
}

export function sampleWortschatz(entries, kind = '') {
    const candidates = entries.filter(entry => !kind || entry.kind === kind);
    const limit = Math.min(10, candidates.length);
    for (let index = 0; index < limit; index++) {
        const selected = index + Math.floor(Math.random() * (candidates.length - index));
        [candidates[index], candidates[selected]] = [candidates[selected], candidates[index]];
    }
    return candidates.slice(0, limit);
}

function node(tag, className = '', text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function videoLink(source, text) {
    const link = node('a', '', text);
    link.href = `https://www.youtube.com/watch?v=${encodeURIComponent(source)}`;
    return link;
}

function relatedLinks(label, links, entries, tag = 'h3') {
    const targets = (links || []).map(link => typeof link === 'string' ? { id: link } : link)
        .filter(link => entries.has(link.id));
    if (!targets.length) return null;
    const group = node('div', 'wortschatz-related');
    group.append(node(tag, 'wortschatz-label', label), ...targets.map(({ id, sense }) => entryLink(entries.get(id), sense)));
    return group;
}

const usageLabels = [
    [/^derb umgangssprachlich/i, 'Derb umgangssprachlich'],
    [/^umgangssprachlich/i, 'Umgangssprachlich'],
    [/^gehobene\/formelle/i, 'Gehoben / formell'],
    [/^gehoben/i, 'Gehoben'],
    [/^formell/i, 'Formell'],
    [/^regional/i, 'Regional'],
    [/^schriftsprachlich/i, 'Schriftsprachlich'],
    [/^salopp/i, 'Salopp'],
    [/^ironisch/i, 'Ironisch'],
    [/^übertrag(?:ene Bedeutung|en)/i, 'Übertragen'],
];

export function definitionUsage(definition) {
    for (const [pattern, label] of usageLabels) {
        const prefix = definition.match(pattern);
        if (!prefix) continue;
        const rest = definition.slice(prefix[0].length);
        const separator = rest.match(/^(?:[,:;]\s*|(?:er|es|e)?\s+(?=(?:Ausdruck|Ausruf|Alternative|Form|Formulierung|Konjunktion|Kurzform|Präposition|Rückfrage|Synonym|Variante|Verstärker)\b))/)
            || (label === 'Umgangssprachlich' ? rest.match(/^\s+/) : null);
        if (separator && rest.length > separator[0].length) {
            const text = rest.slice(separator[0].length);
            return { label, text: text[0].toLocaleUpperCase('de') + text.slice(1) };
        }
    }
    return { text: definition };
}

function renderSense(entry, sense, { number, sourceNumbers, synonyms, entries }) {
    const item = node('li', 'wortschatz-sense');
    const { label, text } = definitionUsage(sense.definition);
    if (number || label || !sense.reviewed) {
        const meaning = node('div', 'wortschatz-meaning');
        if (number) meaning.append(node('h2', 'wortschatz-label', String(number)));
        if (label) meaning.append(node('span', 'wortschatz-usage', label));
        if (!sense.reviewed) meaning.append(node('span', 'wortschatz-review', 'Zu prüfen'));
        item.append(meaning);
    }
    item.append(node('p', 'wortschatz-definition', text));
    const exampleSection = node('div', 'wortschatz-example-section');
    const examples = node('ul', 'wortschatz-examples');
    for (const { text, source } of sense.examples) {
        const row = node('li');
        const quote = node('q');
        for (const part of exampleParts(text, entry)) {
            quote.append(part.bold ? node('strong', '', part.text) : part.text);
        }
        row.append(quote);
        if (sourceNumbers.size > 1 && sourceNumbers.has(source)) {
            const citation = node('sup', 'wortschatz-citation', `[${sourceNumbers.get(source)}]`);
            citation.setAttribute('aria-label', `Quelle ${sourceNumbers.get(source)}`);
            row.append(citation);
        }
        examples.append(row);
    }
    exampleSection.append(node('h3', 'wortschatz-label', sense.examples.length === 1 ? 'Beispiel' : 'Beispiele'), examples);
    item.append(exampleSection);
    const near = relatedLinks('Synonyme', synonyms, entries);
    if (near) item.append(near);
    return item;
}

function renderSources(sourceNumbers) {
    const references = node('div', 'wortschatz-sources');
    if (sourceNumbers.size > 1) references.append(node('h2', 'wortschatz-label', 'Quellen'));
    for (const [source, number] of sourceNumbers) {
        const link = videoLink(source, sourceNumbers.size > 1 ? String(number) : 'Quelle');
        if (sourceNumbers.size > 1) link.setAttribute('aria-label', `Quelle ${number}`);
        references.append(link);
    }
    return references;
}

function entryLink(entry, sense = -1) {
    const link = node('a', '', entry.word);
    link.href = wortschatzHref(entry);
    if (sense >= 0) link.dataset.sense = sense;
    return link;
}

function renderEntry(entry, sense = -1) {
    const row = node('div', 'wortschatz-entry wortschatz-result');
    row.append(entryLink(entry, sense), node('span', 'wortschatz-kind', kindLabels[entry.kind]));
    return row;
}

export function initWortschatz() {
    const query = document.getElementById('wortschatz-query');
    const kind = document.getElementById('wortschatz-kind');
    const results = document.getElementById('wortschatz-results');
    const status = document.getElementById('wortschatz-status');
    const retry = document.getElementById('wortschatz-retry');
    const page = document.getElementById('page-wortschatz');
    const tools = page.querySelector('.wortschatz-tools');
    const samples = new Map();
    let data;
    let entries;
    let relations = {};
    let loading;
    let route;
    let timer;
    let request;
    let semanticEnabled = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);

    function countResults(count) {
        status.textContent = count ? `${count} ${count === 1 ? 'Eintrag' : 'Einträge'}` : 'Keine Treffer';
    }

    function renderSample() {
        const selectedKind = kind.value;
        if (!samples.has(selectedKind)) {
            samples.set(selectedKind, sampleWortschatz(data.entries, selectedKind));
        }
        const sample = samples.get(selectedKind);
        results.replaceChildren(...sample.map(entry => renderEntry(entry)));
        countResults(sample.length);
    }

    function renderMatches(text, matches) {
        const ranked = rankWortschatz(data.entries, text, kind.value, matches);
        results.replaceChildren(...ranked.map(({ entry, sense }) => renderEntry(entry, sense)));
        countResults(ranked.length);
    }

    function stopSearch() {
        clearTimeout(timer);
        request?.abort();
        request = undefined;
    }

    function renderList(scrollTop) {
        stopSearch();
        const text = query.value.trim();
        const restoreScroll = () => {
            if (Number.isFinite(scrollTop)) window.scrollTo({ top: scrollTop, behavior: 'instant' });
        };
        if (!text) {
            renderSample();
            restoreScroll();
            return;
        }
        renderMatches(text, []);
        restoreScroll();
        if (!semanticEnabled) return;
        timer = setTimeout(async () => {
            const controller = new AbortController();
            request = controller;
            const timeout = setTimeout(() => controller.abort(), 14000);
            try {
                const response = await fetch(searchUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ query: text }),
                    signal: controller.signal,
                });
                if ([404, 405, 501].includes(response.status)) semanticEnabled = false;
                if (!response.ok) return;
                const { hits } = await response.json();
                if (request === controller && route === listRoute) {
                    renderMatches(text, hits);
                    restoreScroll();
                }
            } catch {
                // The lexical results remain available if semantic search is offline.
            } finally {
                clearTimeout(timeout);
            }
        }, 170);
    }

    function renderDetail(id) {
        tools.hidden = true;
        status.textContent = '';
        const back = node('a', 'wortschatz-back', 'Zur Wortschatzliste');
        back.href = '#wortschatz';
        const [type, term] = id.split('/');
        let canonical = id;
        if (term && !id.includes('/', type.length + 1)) {
            try { canonical = `${type}/${encodeURIComponent(decodeURIComponent(term))}`; }
            catch { /* An invalid URL opens the unknown-word state. */ }
        }
        const entry = entries.get(canonical);
        const heading = node('h1', 'wortschatz-core', entry?.core ?? 'Wort nicht gefunden');
        heading.tabIndex = -1;
        const detail = node('article', 'wortschatz-detail');
        detail.append(heading);
        if (entry) {
            const metadata = relations[canonical];
            const senses = node('ol', 'wortschatz-senses');
            detail.append(node('p', 'wortschatz-kind wortschatz-detail-kind', kindLabels[entry.kind]));
            if (entry.word !== entry.core) detail.append(node('p', 'wortschatz-headword', entry.word));
            detail.append(senses);
            const sources = [...new Set(entry.senses.flatMap(sense => sense.sources))];
            const sourceNumbers = new Map(sources.map((source, index) => [source, index + 1]));
            for (const [index, sense] of entry.senses.entries()) {
                senses.append(renderSense(entry, sense, {
                    number: entry.senses.length > 1 ? index + 1 : 0,
                    sourceNumbers, synonyms: metadata?.synonyms[index], entries,
                }));
            }
            const family = relatedLinks('Wortfamilie', metadata?.family, entries, 'h2');
            if (family) detail.append(family);
            detail.append(renderSources(sourceNumbers));
            const preferred = senses.children[history.state?.wortschatzSense];
            if (preferred) {
                preferred.classList.add('wortschatz-current-sense');
                preferred.tabIndex = -1;
            }
            results.replaceChildren(back, detail);
            if (preferred && history.state.wortschatzSense > 0) {
                preferred.focus({ preventScroll: true });
                preferred.scrollIntoView({ block: 'center' });
                return;
            }
        } else {
            results.replaceChildren(back, detail);
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
        heading.focus({ preventScroll: true });
    }

    async function load() {
        if (data) return;
        if (!loading) {
            status.textContent = 'Wortschatz wird geladen …';
            retry.hidden = true;
            loading = (async () => {
                const [base, related] = await Promise.all([
                    loadWortschatzData(),
                    fetch(relationsUrl).then(response => response.ok ? response.json() : {}).catch(() => ({})),
                ]);
                data = base;
                entries = new Map(data.entries.map(entry => [wordId(entry), entry]));
                relations = base.revision && base.revision === related.revision ? related.words : {};
            })();
        }
        try {
            await loading;
        } finally {
            loading = undefined;
        }
    }

    async function show(next, scroll = false) {
        if (next === route && !scroll && data) return;
        route = next;
        stopSearch();
        if (!next) return;
        page.classList.toggle('is-word-detail', next !== listRoute);
        tools.hidden = next !== listRoute;
        try {
            await load();
        } catch {
            if (route === next) {
                status.textContent = 'Wortschatz konnte nicht geladen werden.';
                retry.hidden = false;
            }
            return;
        }
        if (route !== next) return;
        if (next !== listRoute) {
            renderDetail(next.slice(listRoute.length + 1));
            return;
        }
        const saved = history.state?.wortschatzList;
        query.value = saved?.query || '';
        kind.value = saved?.kind || '';
        renderList(saved?.scroll ?? (scroll ? 0 : undefined));
    }

    function storeList() {
        if (route !== listRoute) return;
        history.replaceState({
            ...history.state, wortschatzList: { query: query.value, kind: kind.value, scroll: window.scrollY }
        }, '');
    }
    function onFilter() {
        if (!data || route !== listRoute) return;
        storeList();
        renderList();
    }
    query.addEventListener('input', onFilter);
    kind.addEventListener('change', onFilter);
    retry.addEventListener('click', () => show(route, true));
    page.addEventListener('click', event => {
        const link = event.target.closest('a[href^="#wortschatz"]');
        if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        storeList();
        window.switchPage(link.getAttribute('href').slice(1), true, {
            wortschatzSense: Number(link.dataset.sense ?? -1)
        });
    });
    return show;
}
