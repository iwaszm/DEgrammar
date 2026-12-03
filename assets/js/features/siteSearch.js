import { pageConfig } from '../navigation.js';

const normalize = text => text.toLocaleLowerCase('de').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

// Index the fully rendered pages before any local filter can hide entries.
const selectors = {
    'substantiv-familien': '.substantiv-familien-stamm-verb, .substantiv-familien-nomen',
    'praepositionen-combo': 'tbody td:first-child, tbody li',
    praepositionen: 'tbody td:first-child, tbody li'
};
const defaultSelector = 'tbody tr, section li, section p, h2, .plural-rule-label';
const entryText = node => (node.tagName === 'TR'
    ? Array.from(node.cells, cell => cell.textContent.trim()).join(' · ')
    : [node.dataset.searchLabel, node.textContent].filter(Boolean).join(' · ')
).replace(/\s+/g, ' ').trim();

function resetFilters(page) {
    page.querySelector('button[data-value="all"]')?.click();
    for (const select of page.querySelectorAll('select')) {
        if (select.selectedIndex === 0) continue;
        select.selectedIndex = 0;
        select.dispatchEvent(new Event('change'));
    }
    for (const input of page.querySelectorAll('input')) {
        if (!input.value) continue;
        input.value = '';
        input.dispatchEvent(new Event('input'));
    }
}

export function initSiteSearch() {
    const field = document.getElementById('site-search');
    const panel = document.getElementById('site-results');
    const index = [];
    for (const { id, label } of pageConfig) {
        const page = document.getElementById('page-' + id);
        const selector = selectors[id] || defaultSelector;
        index.push({ id, label, page, text: label, key: normalize(label) });
        for (const node of page.querySelectorAll(selector)) {
            const text = entryText(node);
            if (text) index.push({ id, label, page, selector, node, text, key: normalize(text) });
        }
    }
    const close = () => { panel.hidden = true; };
    function openMatch(match) {
        close();
        field.value = '';
        window.switchPage(match.id, !match.node);
        if (!match.node) return;
        let target = match.node;
        if (!target.isConnected) {
            target = Array.from(match.page.querySelectorAll(match.selector)).find(n => entryText(n) === match.text);
            if (!target) {
                resetFilters(match.page);
                target = Array.from(match.page.querySelectorAll(match.selector)).find(n => entryText(n) === match.text);
            }
        }
        if (target) {
            target.scrollIntoView({ block: 'center', inline: 'nearest' });
            target.animate([{ backgroundColor: '#fff1aa' }, { backgroundColor: 'transparent' }], 1500);
        }
    }
    function search() {
        const query = normalize(field.value);
        panel.replaceChildren();
        if (!query) return close();
        const hits = index.filter(entry => entry.key.includes(query))
            .sort((a, b) => a.key.indexOf(query) - b.key.indexOf(query));
        for (const match of hits.slice(0, 40)) {
            const button = document.createElement('button');
            button.type = 'button';
            const section = document.createElement('small');
            section.textContent = match.label;
            button.append(section, match.text);
            button.addEventListener('click', () => openMatch(match));
            panel.append(button);
        }
        if (!hits.length) panel.textContent = 'Keine Treffer';
        panel.hidden = false;
        panel.scrollTop = 0;
    }
    field.addEventListener('input', search);
    field.addEventListener('focus', search);
    field.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !panel.hidden) panel.querySelector('button')?.click();
        if (event.key === 'ArrowDown' && !panel.hidden) {
            event.preventDefault();
            panel.querySelector('button')?.focus();
        }
    });
    field.parentElement.addEventListener('keydown', event => {
        if (event.key === 'Escape') { field.focus(); close(); }
    });
    for (const event of ['focusin', 'click']) document.addEventListener(event, e => {
        if (!field.parentElement.contains(e.target)) close();
    });
}
