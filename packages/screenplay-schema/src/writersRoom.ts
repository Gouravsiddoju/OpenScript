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
 * Generates clean editable story beats for classic screenplay frameworks (Issue #82).
 */
export function generateStructureTemplate(templateType: StructureTemplateType): StructureBeat[] {
  const mkId = (idx: number) =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `beat-${crypto.randomUUID()}`
      : `beat-${Date.now()}-${idx}`;
  const mk = (idx: number, actLabel: string, title: string, description: string): StructureBeat => ({
    id: mkId(idx),
    actLabel,
    title,
    description,
  });

  if (templateType === 'three-act') {
    return [
      mk(1, 'Act I', 'Opening Image & Setup', 'Establish the protagonist’s ordinary world, status quo, and central flaw.'),
      mk(2, 'Act I', 'Inciting Incident', 'The catalyst event that disrupts equilibrium and poses the dramatic question.'),
      mk(3, 'Act I', 'Plot Point 1 (Break into Two)', 'Protagonist commits to the central goal; no turning back.'),
      mk(4, 'Act II-A', 'Rising Action & B-Story', 'New allies, rules, or subplot relationships test the protagonist.'),
      mk(5, 'Act II', 'Midpoint', 'A major reversal, revelation, or false victory raises the personal stakes.'),
      mk(6, 'Act II-B', 'All Is Lost / Dark Night', 'The lowest point where the protagonist’s flaw catches up with them.'),
      mk(7, 'Act III', 'Climax', 'Final confrontation where the protagonist proves internal growth or falls.'),
      mk(8, 'Act III', 'Resolution', 'New equilibrium showing how the world and characters have changed.'),
    ];
  }

  if (templateType === 'save-the-cat') {
    return [
      mk(1, 'Act I', '1. Opening Image', 'Visual snapshot of the story world before change.'),
      mk(2, 'Act I', '2. Theme Stated', 'A line or moment hinting at the story’s central truth.'),
      mk(3, 'Act I', '3. Set-Up', 'Protagonist’s flaws, daily life, and what needs fixing.'),
      mk(4, 'Act I', '4. Catalyst', 'Life-changing disruption sets the plot in motion.'),
      mk(5, 'Act I', '5. Debate', 'Protagonist hesitates before crossing the threshold.'),
      mk(6, 'Act I', '6. Break into Two', 'Active choice enters the upside-down Act II world.'),
      mk(7, 'Act II-A', '7. B Story', 'Secondary storyline carrying the heart and theme.'),
      mk(8, 'Act II-A', '8. Fun and Games', 'Promise of the premise — core set-pieces and exploration.'),
      mk(9, 'Act II', '9. Midpoint', 'Stakes escalate via false victory or false defeat.'),
      mk(10, 'Act II-B', '10. Bad Guys Close In', 'External pressure and internal dissent tighten the vise.'),
      mk(11, 'Act II-B', '11. All Is Lost', 'Apparent defeat; whiff of death to the old self.'),
      mk(12, 'Act II-B', '12. Dark Night of the Soul', 'Grief and reflection before realizing the true answer.'),
      mk(13, 'Act III', '13. Break into Three', 'A-story and B-story merge into a final plan.'),
      mk(14, 'Act III', '14. Finale', 'Execute the plan, defeat the threat, transform the world.'),
      mk(15, 'Act III', '15. Final Image', 'Mirror opposite of the Opening Image proving transformation.'),
    ];
  }

  if (templateType === 'tv-episodic') {
    return [
      mk(1, 'Teaser', 'Cold Open / Teaser', 'High-hook opening before titles framing the episode’s immediate problem.'),
      mk(2, 'Act I', 'Act I — Inciting Disruption', 'Introduce episode stakes and A/B/C runner threads.'),
      mk(3, 'Act II', 'Act II — First Complication', 'Initial plan fails or uncovers deeper opposition.'),
      mk(4, 'Act III', 'Act III — Escalation & Turn', 'Mid-episode twist shifts alliances or raises deadline pressure.'),
      mk(5, 'Act IV', 'Act IV — Crisis Act-Out', 'Protagonist cornered at an emotional or physical cliffhanger.'),
      mk(6, 'Act V', 'Act V — Climax & Fallout', 'Resolve episode crisis while advancing series-long character arcs.'),
      mk(7, 'Tag', 'Tag / Stinger', 'Final character beat or setup for next episode.'),
    ];
  }

  return [];
}

/**
 * Returns a clean empty Writer's Room structure for a screenplay project.
 */
export function createDefaultWritersRoomData(
  templateType: StructureTemplateType = 'blank'
): WritersRoomData {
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
      templateType,
      beats: templateType === 'blank' ? [] : generateStructureTemplate(templateType),
    },
    scratchpad: [],
  };
}
