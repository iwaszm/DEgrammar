import { initBasis } from './features/basis.js';
import { initVerbs } from './features/verbs.js?v=3';
import { initNounFamilies } from './features/nounFamilies.js?v=3';
import { initPrepositions } from './features/prepositions.js?v=3';
import { initNavigation } from './navigation.js?v=4';
import { initSiteSearch } from './features/siteSearch.js';
import { initWortschatz } from './features/wortschatz.js';

document.addEventListener('DOMContentLoaded', () => {
    initBasis();
    const linkVerbCombinations = initVerbs();
    const linkNounFamilies = initNounFamilies();
    const linkPrepCombinations = initPrepositions();
    const showWortschatz = initWortschatz();
    initNavigation((page, route, scroll) => {
        showWortschatz(page === 'wortschatz' ? route : null, scroll);
        if (page === 'substantiv-familien') linkNounFamilies();
        if (page === 'verb-combo') linkVerbCombinations();
        if (page === 'praepositionen-combo') linkPrepCombinations();
    });
    initSiteSearch();
});
