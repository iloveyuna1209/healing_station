/**
 * Resolves a file inside `public/assets/` with Vite's configured `base`
 * so both local dev (`/`) and GitHub Pages (`/healing_station/`) work seamlessly.
 */
export function assetUrl(filename: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  return `${base}assets/${filename.replace(/^\/+/, '')}`;
}
