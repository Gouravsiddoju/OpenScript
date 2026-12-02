import { z } from 'zod';

/**
 * Issue #79: Story Pitch, Logline, Premise & Metadata
 */
export const StoryPitchSchema = z.object({
  logline: z.string().default(''),
  shortSynopsis: z.string().default(''),
  genreTags: z.array(z.string()).default([]),
  tone: z.string().default(''),
  compTitles: z.string().default(''),
  dramaticQuestion: z.string().default(''),
  theme: z.string().default(''),
});
export type StoryPitch = z.infer<typeof StoryPitchSchema>;

/**
 * Issue #80: Character Bible & Cast Profiles
 */
export const CharacterRoleTypeSchema = z.enum([
  'protagonist',
  'antagonist',
  'supporting',
  'minor',
]);
export type CharacterRoleType = z.infer<typeof CharacterRoleTypeSchema>;

export const CharacterRelationshipSchema = z.object({
  targetCharacterId: z.string(),
  dynamic: z.string().default(''),
});
export type CharacterRelationship = z.infer<typeof CharacterRelationshipSchema>;

export const CharacterProfileSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  roleType: CharacterRoleTypeSchema.default('supporting'),
  age: z.string().optional().default(''),
  occupation: z.string().optional().default(''),
  want: z.string().default(''),
  need: z.string().default(''),
  flaw: z.string().default(''),
  backstory: z.string().default(''),
  voiceNotes: z.string().default(''),
  relationships: z.array(CharacterRelationshipSchema).default([]),
  portraitColor: z.string().optional(),
});
export type CharacterProfile = z.infer<typeof CharacterProfileSchema>;

/**
 * Issue #81: Locations & World-Building Bible
 */
export const LocationSettingTypeSchema = z.enum(['INT', 'EXT', 'INT/EXT']);
export type LocationSettingType = z.infer<typeof LocationSettingTypeSchema>;

export const LocationEntrySchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  settingType: LocationSettingTypeSchema.default('INT'),
  visualLook: z.string().default(''),
  lightingAndAtmosphere: z.string().default(''),
  keyProps: z.string().default(''),
  recurringScenesCount: z.number().int().nonnegative().optional().default(0),
});
export type LocationEntry = z.infer<typeof LocationEntrySchema>;

export const WorldRuleCategorySchema = z.enum([
  'era',
  'technology',
  'magic',
  'society',
  'timeline',
  'general',
]);
export type WorldRuleCategory = z.infer<typeof WorldRuleCategorySchema>;

export const WorldRuleSchema = z.object({
  id: z.string(),
  category: WorldRuleCategorySchema.default('general'),
  title: z.string().default(''),
  description: z.string().default(''),
});
export type WorldRule = z.infer<typeof WorldRuleSchema>;

/**
 * Issue #82: Story Structure, Act Outlines & Treatment Editor
 */
export const StructureTemplateTypeSchema = z.enum([
  'blank',
  'three-act',
  'save-the-cat',
  'tv-episodic',
]);
export type StructureTemplateType = z.infer<typeof StructureTemplateTypeSchema>;

export const StructureBeatSchema = z.object({
  id: z.string(),
  actLabel: z.string().default('Act I'),
  title: z.string().default(''),
  description: z.string().default(''),
  linkedFolderId: z.string().optional(),
});
export type StructureBeat = z.infer<typeof StructureBeatSchema>;

export const TreatmentOutlineSchema = z.object({
  treatmentProse: z.string().default(''),
  templateType: StructureTemplateTypeSchema.default('blank'),
  beats: z.array(StructureBeatSchema).default([]),
});
export type TreatmentOutline = z.infer<typeof TreatmentOutlineSchema>;

/**
 * Issue #83: Writer's Room Scratchpad & Cuts Bin
 */
export const ScratchpadCategorySchema = z.enum([
  'idea',
  'cut_snippet',
  'research',
  'dialogue_alt',
]);
export type ScratchpadCategory = z.infer<typeof ScratchpadCategorySchema>;

export const ScratchpadNoteSchema = z.object({
  id: z.string(),
  title: z.string().default(''),
  body: z.string().default(''),
  category: ScratchpadCategorySchema.default('idea'),
  pinned: z.boolean().default(false),
  updatedAt: z.string(),
});
export type ScratchpadNote = z.infer<typeof ScratchpadNoteSchema>;

/**
 * Unified Writer's Room Data stored in CanonicalDocumentMetadata & Project Metadata
 */
export const WritersRoomDataSchema = z.object({
  pitch: StoryPitchSchema.default({
    logline: '',
    shortSynopsis: '',
    genreTags: [],
    tone: '',
    compTitles: '',
    dramaticQuestion: '',
    theme: '',
  }),
  characters: z.array(CharacterProfileSchema).default([]),
  locations: z.array(LocationEntrySchema).default([]),
  worldRules: z.array(WorldRuleSchema).default([]),
  treatment: TreatmentOutlineSchema.default({
    treatmentProse: '',
    templateType: 'blank',
    beats: [],
  }),
  scratchpad: z.array(ScratchpadNoteSchema).default([]),
});
export type WritersRoomData = z.infer<typeof WritersRoomDataSchema>;

/**
 * Returns a clean empty Writer's Room structure for a screenplay project.
 */
export function createDefaultWritersRoomData(): WritersRoomData {
  return {
    pitch: {
      logline: '',
      shortSynopsis: '',
      genreTags: [],
      tone: '',
      compTitles: '',
      dramaticQuestion: '',
      theme: '',
    },
    characters: [],
    locations: [],
    worldRules: [],
    treatment: {
      treatmentProse: '',
      templateType: 'blank',
      beats: [],
    },
    scratchpad: [],
  };
}
