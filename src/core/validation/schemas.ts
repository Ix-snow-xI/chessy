import { z } from 'zod';
import { isAllowedGameUrl, MAX_COMMENT_LENGTH } from './security';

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

export const ExerciseSchema = z
  .object({
    prompt: z.string().min(1).max(1000),
    choices: z.array(z.string().min(1).max(300)).min(2).max(10),
    answerIndex: z.number().int().nonnegative(),
    explanation: z.string().min(1).max(2000),
  })
  .refine((e) => e.answerIndex < e.choices.length, {
    message: 'answerIndex must be within choices bounds',
    path: ['answerIndex'],
  });
export type Exercise = z.infer<typeof ExerciseSchema>;

export const RepertoireSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(200),
  color: BoardColorSchema,
  description: z.string().max(2000).default(''),
  source: z.enum(['bundled', 'imported', 'custom']).default('imported'),
  createdAt: z.string().max(64),
  updatedAt: z.string().max(64),
});
export type Repertoire = z.infer<typeof RepertoireSchema>;

export const RepertoireNodeSchema = z.object({
  id: z.string().min(1).max(128),
  repertoireId: z.string().min(1).max(128),
  parentId: z.string().max(128).nullable(),
  parentPositionKey: z.string().min(1).max(128),
  positionKey: z.string().min(1).max(128),
  san: z.string().min(1).max(20),
  uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
  ply: z.number().int().positive().max(1000),
  isUserMove: z.boolean(),
  comment: z.string().max(MAX_COMMENT_LENGTH).optional(),
  nags: z.array(z.number().int().positive().max(255)).max(16).optional(),
  arrows: z.array(ArrowSchema).max(64).optional(),
  highlights: z.array(HighlightSchema).max(64).optional(),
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
  gameTitle: z.string().max(200),
  gameUrl: z
    .string()
    .max(500)
    .refine(isAllowedGameUrl, 'Game URL must be an https:// chess.com or lichess.org link')
    .optional(),
  playedSan: z.string().max(20),
  bestSan: z.string().max(20),
  evalDropCp: z.number().finite(),
  kind: z.enum(['blunder', 'book-deviation']),
  note: z.string().max(MAX_COMMENT_LENGTH),
  moveNumber: z.number().int().positive().max(1000),
});
export type MistakeMeta = z.infer<typeof MistakeMetaSchema>;

export const CardRecordSchema = z.object({
  cardKey: z.string().min(1).max(256),
  cardKind: CardKindSchema,
  positionKey: z.string().min(1).max(128),
  expectedUci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
  acceptedUcis: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).min(1).max(32),
  due: z.string().max(64),
  stability: z.number().finite(),
  difficulty: z.number().finite(),
  elapsedDays: z.number().finite(),
  scheduledDays: z.number().finite(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.number().int().min(0).max(3),
  lastReview: z.string().max(64).nullable(),
  sourceMeta: MistakeMetaSchema.optional(),
});
export type CardRecord = z.infer<typeof CardRecordSchema>;

export const ReviewEventSchema = z.object({
  id: z.string().min(1).max(128),
  cardKey: z.string().min(1).max(256),
  cardKind: CardKindSchema,
  rating: ReviewRatingSchema,
  reviewedAt: z.string().max(64),
  durationMs: z.number().int().nonnegative(),
});
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;

export const BackupPayloadSchema = z
  .object({
    version: z.literal(1),
    exportedAt: z.string().max(64),
    repertoires: z.array(RepertoireSchema).max(500),
    nodes: z.array(RepertoireNodeSchema).max(50_000),
    cards: z.array(CardRecordSchema).max(50_000),
    reviewLog: z.array(ReviewEventSchema).max(200_000),
  })
  .superRefine((data, ctx) => {
    const repIds = new Set(data.repertoires.map((r) => r.id));
    for (let i = 0; i < data.nodes.length; i++) {
      if (!repIds.has(data.nodes[i].repertoireId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['nodes', i, 'repertoireId'],
          message: `Orphan node references unknown repertoireId "${data.nodes[i].repertoireId}"`,
        });
        break;
      }
    }
  });
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;
