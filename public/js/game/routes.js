// The game's screens and their addresses (#/…), the same ones as in the Pokédex, so its pages' own links
// work in both. Pure.

/** { screen, id? }: 'title' | 'sanctuary' | 'reef' | 'battles' | 'arena' | 'pokedex' (a page the game doesn't have). */
export function screenFor(hash = '') {
  const parts = String(hash).replace(/^#/, '').split('?')[0].split('/').filter(Boolean);
  if (!parts.length) return { screen: 'title' };
  if (parts[0] === 'sanctuary') return { screen: parts[1] === 'reef' ? 'reef' : 'sanctuary' };
  if (parts[0] === 'battles') {
    if (parts[1] !== 'arena' || !parts[2]) return { screen: 'battles' };
    try {
      return { screen: 'arena', id: decodeURIComponent(parts[2]) };
    } catch {
      return { screen: 'battles' };
    }
  }
  return { screen: 'pokedex' };
}

/** Screens that need a while to build: they get the loading screen. */
export const LOADING = {
  sanctuary: 'The Sanctuary',
  reef: 'The Reef',
};
