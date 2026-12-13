import { z } from 'zod';

export const BoardColorSchema = z.enum(['w', 'b']);
export type BoardColor = z.infer<typeof BoardColorSchema>;

export const AnnotationColorSchema = z.enum(['green', 'red', 'yellow', 'blue']);
export type AnnotationColor = z.infer<typeof AnnotationColorSchema>;

export const SquareSchema = z.string().regex(/^[a-h][1-8]$/, 'Invalid square');

export const ArrowSchema = z.object({
  from: SquareSchema,
  to: SquareSchema,
  color: AnnotationColorSchema,
});
export type Arrow = z.infer<typeof ArrowSchema>;

export const HighlightSchema = z.object({
  square: SquareSchema,
  color: AnnotationColorSchema,
});
export type Highlight = z.infer<typeof HighlightSchema>;

export const ExerciseSchema = z.object({
  prompt: z.string().min(1),
  choices: z.array(z.string().min(1)).min(2),
  answerIndex: z.number().int().nonnegative(),
  explanation: z.string().min(1),
});
export type Exercise = z.infer<typeof ExerciseSchema>;

export const RepertoireSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  color: BoardColorSchema,
  description: z.string().default(''),
  source: z.enum(['bundled', 'imported', 'custom']).default('imported'),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Repertoire = z.infer<typeof RepertoireSchema>;

export const RepertoireNodeSchema = z.object({
  id: z.string().min(1),
  repertoireId: z.string().min(1),
  parentId: z.string().nullable(),
  parentPositionKey: z.string().min(1),
  positionKey: z.string().min(1),
  san: z.string().min(1),
  uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
  ply: z.number().int().positive(),
  isUserMove: z.boolean(),
  comment: z.string().optional(),
  nags: z.array(z.number().int().positive()).optional(),
  arrows: z.array(ArrowSchema).optional(),
  highlights: z.array(HighlightSchema).optional(),
  exercise: ExerciseSchema.optional(),
  sort: z.number().int().nonnegative(),
});
export type RepertoireNode = z.infer<typeof RepertoireNodeSchema>;

export const CardKindSchema = z.enum(['opening', 'mistake']);
export type CardKind = z.infer<typeof CardKindSchema>;

export const ReviewRatingSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type ReviewRating = z.infer<typeof ReviewRatingSchema>;

export const MistakeMetaSchema = z.object({
  color: BoardColorSchema,
  gameTitle: z.string(),
  gameUrl: z.string().optional(),
  playedSan: z.string(),
  bestSan: z.string(),
  evalDropCp: z.number(),
  kind: z.enum(['blunder', 'book-deviation']),
  note: z.string(),
  moveNumber: z.number().int().positive(),
});
export type MistakeMeta = z.infer<typeof MistakeMetaSchema>;

export const CardRecordSchema = z.object({
  cardKey: z.string().min(1),
  cardKind: CardKindSchema,
  positionKey: z.string().min(1),
  expectedUci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
  acceptedUcis: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).min(1),
  due: z.string(),
  stability: z.number(),
  difficulty: z.number(),
  elapsedDays: z.number(),
  scheduledDays: z.number(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.number().int().min(0).max(3),
  lastReview: z.string().nullable(),
  sourceMeta: MistakeMetaSchema.optional(),
});
export type CardRecord = z.infer<typeof CardRecordSchema>;

export const ReviewEventSchema = z.object({
  id: z.string().min(1),
  cardKey: z.string().min(1),
  cardKind: CardKindSchema,
  rating: ReviewRatingSchema,
  reviewedAt: z.string(),
  durationMs: z.number().int().nonnegative(),
});
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;

export const BackupPayloadSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  repertoires: z.array(RepertoireSchema),
  nodes: z.array(RepertoireNodeSchema),
  cards: z.array(CardRecordSchema),
  reviewLog: z.array(ReviewEventSchema),
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;
