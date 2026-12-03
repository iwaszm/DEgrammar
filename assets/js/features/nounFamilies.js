import { substantivFamilienHeaders, substantivFamilienRows } from '../../data/substantivFamilien.js';
import { substantivFamilienPrefixHints, substantivFamilienGlosses } from '../../data/substantivFamilienGlosses.js';
import { escapeHtml } from '../utils/html.js';
import { showEmptyRow } from '../utils/table.js';
import { loadWortschatzData } from './wortschatz.js';
import { indexFamilyWords } from './wortschatz-links.js';

export function initNounFamilies() {
    const substantivFamilienSearchInput = document.getElementById('substantiv-familien-search');
    let currentSubstantivFamilienSearchTerm = '';
    let vocabularyLinks;
    const renderWord = (label, kind, word = label) => {
        const href = vocabularyLinks?.(word, kind);
        const text = escapeHtml(label);
        return href
            ? `<a class="wortschatz-crosslink" href="${escapeHtml(href)}">${text}</a>`
            : text;
    };
    const renderSubstantivFamilienHeader = (header, index) => {
        if (index === 0) return escapeHtml(header);
        const hint = substantivFamilienPrefixHints[header];
        return `
            <span class="substantiv-familien-header-prefix">${escapeHtml(header)}</span>
            ${hint ? `<span class="substantiv-familien-header-hint">${escapeHtml(hint)}</span>` : ''}
        `;
    };
    const getSubstantivFamilienGloss = (word) => {
        return substantivFamilienGlosses[word] || '待补充';
    };
    const renderSubstantivFamilienNomen = (value) => {
        return String(value)
            .split('\n')
            .filter(Boolean)
            .map(word => `
                <span class="substantiv-familien-nomen">
                    <span class="substantiv-familien-nomen-word">${renderWord(word, 'nomen')}</span>
                    <span class="substantiv-familien-nomen-gloss">${escapeHtml(getSubstantivFamilienGloss(word))}</span>
                </span>
            `)
            .join('');
    };
    const renderSubstantivFamilienStamm = (value) => {
        return String(value)
            .split('\n')
            .filter(Boolean)
            .map((line, index) => {
                const cleanedLine = line.replace(/^Kernverb:\s*/i, '');
                if (index === 0) {
                    return `<span class="substantiv-familien-stamm-verb">${renderWord(cleanedLine, 'verb')}</span>`;
                }

                const match = cleanedLine.match(/^(\S+)\s+(.+)$/);
                if (!match) {
                    return `<span class="substantiv-familien-stamm-nomen"><strong>${renderWord(cleanedLine, 'nomen')}</strong></span>`;
                }

                const [, article, stem] = match;
                const word = `${article} ${stem.replace(/^-/, '')}`;
                return `<span class="substantiv-familien-stamm-nomen">${escapeHtml(article)} <strong>${renderWord(stem, 'nomen', word)}</strong></span>`;
            })
            .join('');
    };

    const renderSubstantivFamilienTable = () => {
        const thead = document.querySelector('#substantiv-familien-table thead');
        const tbody = document.querySelector('#substantiv-familien-table tbody');
        if (!thead || !tbody) return;

        thead.innerHTML = `
            <tr>
                ${substantivFamilienHeaders.map((header, index) => `
                    <th class="px-2 py-2 text-center align-middle font-semibold border-b border-r border-gray-300 last:border-r-0 whitespace-nowrap ${index === 0 ? 'sticky left-0 z-40 bg-gray-50 min-w-[150px]' : 'min-w-[92px]'}">
                        ${renderSubstantivFamilienHeader(header, index)}
                    </th>
                `).join('')}
            </tr>
        `;

        const filteredRows = substantivFamilienRows.filter(row => {
            if (!currentSubstantivFamilienSearchTerm) return true;
            const haystack = row.map((cell, index) => {
                if (!cell) return '';
                if (index === 0) return cell;
                const words = cell.split('\n').filter(Boolean);
                const glosses = words.map(w => getSubstantivFamilienGloss(w));
                return cell + ' ' + glosses.join(' ');
            }).join(' ').toLowerCase();
            return haystack.includes(currentSubstantivFamilienSearchTerm);
        });

        tbody.innerHTML = filteredRows.map(row => {
            return `
            <tr class="group hover:bg-gray-50/50 transition-colors">
                ${row.map((cell, index) => `
                    <td class="px-2 py-1.5 text-center border-b border-r border-gray-200 last:border-r-0 align-middle leading-tight ${index === 0 ? 'sticky left-0 z-20 bg-white group-hover:bg-gray-50 min-w-[150px]' : 'min-w-[92px] text-gray-700'}">
                        ${cell ? (index === 0 ? renderSubstantivFamilienStamm(cell) : renderSubstantivFamilienNomen(cell)) : '<span class="text-gray-300">-</span>'}
                    </td>
                `).join('')}
            </tr>
        `;
        }).join('');
        if (filteredRows.length === 0) showEmptyRow(tbody, substantivFamilienHeaders.length);
    };

    substantivFamilienSearchInput?.addEventListener('input', (e) => {
        currentSubstantivFamilienSearchTerm = e.target.value.toLowerCase().trim();
        renderSubstantivFamilienTable();
    });
    renderSubstantivFamilienTable();
    return async () => {
        if (vocabularyLinks) return;
        try {
            const { entries } = await loadWortschatzData();
            if (vocabularyLinks) return;
            vocabularyLinks = indexFamilyWords(entries);
            renderSubstantivFamilienTable();
        } catch {
            // The family table is still available when the vocabulary cannot be loaded.
        }
    };
}
