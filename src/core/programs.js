// The two versions of the game, each built twice (site.mjs build writes programs.json): suspending with JSPI where the browser has
// it, else with Asyncify, which is larger and slower.
import programs from '../programs.json';

export const VERSIONS = ['classic', 'plus'];
export const TITLES = { classic: 'Classic', plus: 'Plus' };

const forced = new URLSearchParams(location.search).has('asyncify');
export const suspends = 'Suspending' in WebAssembly && !forced ? 'jspi' : 'asyncify';

export const programFor = (version) => programs[`${version}-${suspends}`];
