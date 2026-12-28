import type { CatalogOpening } from './types';
import { WHITE_E4_OPENINGS } from './whiteE4';
import { WHITE_D4_FLANK_OPENINGS } from './whiteD4Flank';
import { BLACK_E4_OPENINGS } from './blackE4';
import { BLACK_D4_FLANK_OPENINGS } from './blackD4Flank';

export type {
  CatalogOpening,
  OpeningCategory,
  OpeningCheatSheet,
  OpeningTag,
  OpeningTrap,
} from './types';
export { OPENING_TAGS } from './types';

export const WHITE_OPENINGS: CatalogOpening[] = [...WHITE_E4_OPENINGS, ...WHITE_D4_FLANK_OPENINGS];
export const BLACK_OPENINGS: CatalogOpening[] = [...BLACK_E4_OPENINGS, ...BLACK_D4_FLANK_OPENINGS];
export const OPENING_CATALOG: CatalogOpening[] = [...WHITE_OPENINGS, ...BLACK_OPENINGS];

const CATALOG_BY_ID = new Map<string, CatalogOpening>(
  OPENING_CATALOG.map((opening) => [opening.id, opening]),
);

export function getCatalogOpening(id: string): CatalogOpening | undefined {
  return CATALOG_BY_ID.get(id);
}

export const CATALOG_VERSION = 2;

export const DEFAULT_STARTER_IDS = [
  'catalog-italian-white',
  'catalog-sicilian-najdorf-black',
] as const;
