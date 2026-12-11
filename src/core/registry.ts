import type { GameMeta } from './types';

/**
 * Plugin-style automatic game discovery.
 * To add a new game in the future, create `src/games/<your-game>/meta.ts`
 * exporting a default `GameMeta` object—the lobby picks it up automatically.
 */
const modules = import.meta.glob<{ default: GameMeta }>(
  '../games/*/meta.ts',
  { eager: true },
);

export const GAME_REGISTRY: GameMeta[] = Object.values(modules)
  .map((mod) => mod.default)
  .filter(Boolean)
  .sort((a, b) => a.order - b.order);

export function getGameById(id: string): GameMeta | undefined {
  return GAME_REGISTRY.find((g) => g.id === id);
}
