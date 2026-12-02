import { z } from 'zod';
import { ScreenplayBlockSchema } from './blocks';
import { WritersRoomDataSchema } from './writersRoom';

export const BeatGraphPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});
export type BeatGraphPosition = z.infer<typeof BeatGraphPositionSchema>;

export const BeatGraphEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  label: z.string().default('Setup → Payoff'),
  lane: z.enum(['top', 'bottom']).optional(),
});
export type BeatGraphEdge = z.infer<typeof BeatGraphEdgeSchema>;

export const CanonicalDocumentMetadataSchema = z.object({
  title: z.string().default('Untitled Screenplay'),
  credit: z.string().default('written by'),
  authors: z.array(z.string()).default([]),
  source: z.string().optional(),
  draftLabel: z.string().default('First Draft'),
  draftColor: z.string().default('White'),
  contactInfo: z.string().optional(),
  copyright: z.string().optional(),
  isLocked: z.boolean().default(false),
  isImported: z.boolean().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  beatSummaries: z.record(z.string(), z.string()).optional(),
  beatGraphPositions: z.record(z.string(), BeatGraphPositionSchema).optional(),
  beatGraphEdges: z.array(BeatGraphEdgeSchema).optional(),
  writersRoom: WritersRoomDataSchema.optional(),
});
export type CanonicalDocumentMetadata = z.infer<typeof CanonicalDocumentMetadataSchema>;

export const CanonicalScreenplayDocumentSchema = z.object({
  schemaVersion: z.literal(2),
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  revisionNumber: z.number().int().min(1),
  metadata: CanonicalDocumentMetadataSchema,
  content: z.array(ScreenplayBlockSchema),
});
export type CanonicalScreenplayDocument = z.infer<typeof CanonicalScreenplayDocumentSchema>;
