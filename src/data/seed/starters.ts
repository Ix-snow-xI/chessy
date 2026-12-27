import {
  DEFAULT_STARTER_IDS,
  OPENING_CATALOG,
  type CatalogOpening,
} from '../catalog';

export const STARTER_COURSES: CatalogOpening[] = DEFAULT_STARTER_IDS.map((id) => {
  const course = OPENING_CATALOG.find((opening) => opening.id === id);
  if (!course) {
    throw new Error(`Missing starter course in catalog: ${id}`);
  }
  return course;
});
