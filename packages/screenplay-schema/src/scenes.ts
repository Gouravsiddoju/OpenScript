import { ScreenplayBlock, ScreenplayBlockSchema } from './blocks';

export interface CanonicalSceneSlice {
  sceneId: string;
  sceneHeading: string;
  sceneNumber?: string;
  startIndex: number;
  endIndex: number; // exclusive
  blocks: ScreenplayBlock[];
}

export interface CanonicalScenesExtraction {
  preSceneSectionId: string | null;
  preSceneBlocks: ScreenplayBlock[];
  scenes: CanonicalSceneSlice[];
}

export interface EnsureSceneIdsResult {
  blocks: ScreenplayBlock[];
  migratedCount: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function defaultGenerateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  throw new Error('crypto.randomUUID is unavailable in this environment');
}

export function isValidSceneUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Deterministic, document-scoped identifier for blocks before the first scene heading.
 * Uses a reserved prefix so it can never collide with a real scene UUID or another document.
 */
export function getPreSceneSectionId(documentId: string): string {
  return `pre-scene:${documentId}`;
}

/**
 * Idempotently assigns persistent UUID `sceneId`s to `sceneHeading` blocks that lack one.
 * Existing valid `sceneId`s and all non-heading blocks are preserved untouched.
 */
export function ensureSceneIds(
  blocks: ScreenplayBlock[],
  generateId: () => string = defaultGenerateUuid
): EnsureSceneIdsResult {
  let migratedCount = 0;
  const seenIds = new Set<string>();

  const nextBlocks = blocks.map((block) => {
    if (block.type !== 'sceneHeading') {
      return block;
    }

    if (isValidSceneUuid(block.sceneId) && !seenIds.has(block.sceneId)) {
      seenIds.add(block.sceneId);
      return block;
    }

    let nextId = generateId();
    while (seenIds.has(nextId)) {
      nextId = generateId();
    }
    seenIds.add(nextId);
    migratedCount += 1;

    return {
      ...block,
      sceneId: nextId,
    };
  });

  return {
    blocks: nextBlocks,
    migratedCount,
  };
}

/**
 * Extracts canonical scene slices from a flat screenplay block array.
 * Each scene begins at a `sceneHeading` block and continues up to (but not including)
 * the next `sceneHeading` block.
 */
export function extractCanonicalScenes(
  blocks: ScreenplayBlock[],
  documentId?: string
): CanonicalScenesExtraction {
  const preSceneBlocks: ScreenplayBlock[] = [];
  const scenes: CanonicalSceneSlice[] = [];
  let current: CanonicalSceneSlice | null = null;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type === 'sceneHeading') {
      if (current) {
        current.endIndex = i;
        scenes.push(current);
      }
      if (!isValidSceneUuid(block.sceneId)) {
        throw new Error(`Scene heading at block index ${i} is missing a valid sceneId`);
      }
      current = {
        sceneId: block.sceneId,
        sceneHeading: block.text,
        sceneNumber: block.sceneNumber,
        startIndex: i,
        endIndex: blocks.length,
        blocks: [block],
      };
    } else if (current) {
      current.blocks.push(block);
    } else {
      preSceneBlocks.push(block);
    }
  }

  if (current) {
    current.endIndex = blocks.length;
    scenes.push(current);
  }

  return {
    preSceneSectionId: preSceneBlocks.length > 0 && documentId ? getPreSceneSectionId(documentId) : null,
    preSceneBlocks,
    scenes,
  };
}

/**
 * Validates and replaces a single scene's blocks in-place without mutating surrounding scenes.
 */
export function replaceCanonicalScene(
  blocks: ScreenplayBlock[],
  sceneId: string,
  replacementBlocks: ScreenplayBlock[]
): ScreenplayBlock[] {
  if (!isValidSceneUuid(sceneId)) {
    throw new Error(`Invalid sceneId: ${sceneId}`);
  }
  if (!Array.isArray(replacementBlocks) || replacementBlocks.length === 0) {
    throw new Error('Replacement scene must contain at least one block (sceneHeading)');
  }

  const parsedReplacement = replacementBlocks.map((b) => ScreenplayBlockSchema.parse(b));
  if (parsedReplacement[0].type !== 'sceneHeading') {
    throw new Error('Replacement scene must begin with a sceneHeading block');
  }
  for (let i = 1; i < parsedReplacement.length; i++) {
    if (parsedReplacement[i].type === 'sceneHeading') {
      throw new Error('Replacement scene cannot contain multiple sceneHeading blocks');
    }
  }

  const { scenes } = extractCanonicalScenes(blocks);
  const target = scenes.find((s) => s.sceneId === sceneId);
  if (!target) {
    throw new Error(`Scene ${sceneId} not found in canonical document`);
  }

  const normalizedReplacement: ScreenplayBlock[] = [
    { ...parsedReplacement[0], sceneId },
    ...parsedReplacement.slice(1),
  ];

  return [
    ...blocks.slice(0, target.startIndex),
    ...normalizedReplacement,
    ...blocks.slice(target.endIndex),
  ];
}

/**
 * Clones a scene with fresh block IDs and a new sceneId (for scene duplication).
 */
export function duplicateSceneBlocks(
  sceneBlocks: ScreenplayBlock[],
  generateId: () => string = defaultGenerateUuid
): ScreenplayBlock[] {
  if (sceneBlocks.length === 0 || sceneBlocks[0].type !== 'sceneHeading') {
    throw new Error('Cannot duplicate scene without a leading sceneHeading block');
  }

  const newSceneId = generateId();
  return sceneBlocks.map((block, index) => ({
    ...block,
    id: generateId(),
    ...(index === 0 ? { sceneId: newSceneId } : {}),
  }));
}

/**
 * Splits a scene at `splitAtIndex` (index within `sceneBlocks`, >= 1).
 * The first scene keeps the original sceneId; the second receives a new sceneId.
 */
export function splitSceneBlocks(
  sceneBlocks: ScreenplayBlock[],
  splitAtIndex: number,
  newHeadingText: string,
  generateId: () => string = defaultGenerateUuid
): [ScreenplayBlock[], ScreenplayBlock[]] {
  if (sceneBlocks.length === 0 || sceneBlocks[0].type !== 'sceneHeading') {
    throw new Error('Cannot split scene without a leading sceneHeading block');
  }
  if (splitAtIndex < 1 || splitAtIndex >= sceneBlocks.length) {
    throw new Error('splitAtIndex must point to a body block inside the scene');
  }
  const trimmedHeading = newHeadingText.trim();
  if (!trimmedHeading) {
    throw new Error('New heading text is required when splitting a scene');
  }

  const firstScene = sceneBlocks.slice(0, splitAtIndex);
  const tailBlocks = sceneBlocks.slice(splitAtIndex);
  const newSceneHeading = ScreenplayBlockSchema.parse({
    id: generateId(),
    type: 'sceneHeading',
    text: trimmedHeading,
    sceneId: generateId(),
  });

  return [firstScene, [newSceneHeading, ...tailBlocks]];
}

/**
 * Merges `secondScene` into `firstScene`, preserving `firstScene`'s sceneId
 * and returning `secondScene`'s sceneId so callers can archive its historical Takes.
 */
export function mergeSceneBlocks(
  firstScene: ScreenplayBlock[],
  secondScene: ScreenplayBlock[]
): { blocks: ScreenplayBlock[]; survivingSceneId: string; archivedSceneId: string } {
  if (firstScene.length === 0 || firstScene[0].type !== 'sceneHeading' || !isValidSceneUuid(firstScene[0].sceneId)) {
    throw new Error('First scene must start with a valid sceneHeading');
  }
  if (secondScene.length === 0 || secondScene[0].type !== 'sceneHeading' || !isValidSceneUuid(secondScene[0].sceneId)) {
    throw new Error('Second scene must start with a valid sceneHeading');
  }

  return {
    blocks: [...firstScene, ...secondScene.slice(1)],
    survivingSceneId: firstScene[0].sceneId,
    archivedSceneId: secondScene[0].sceneId,
  };
}

/**
 * Pure-TS deterministic canonical SHA-256-like / FNV-1a 64-bit hex fingerprint for scene blocks.
 * Works identically in browser and Node without async WebCrypto or node:crypto imports.
 */
export function computeSceneContentHash(sceneBlocks: ScreenplayBlock[]): string {
  const canonical = JSON.stringify(
    sceneBlocks.map((b) => ({
      type: b.type,
      text: b.text,
      marks: b.marks ?? [],
      sceneNumber: b.sceneNumber ?? null,
      isOmitted: Boolean(b.isOmitted),
      revisionColor: b.revisionColor ?? null,
      revisionMark: Boolean(b.revisionMark),
      dualDialogue: b.dualDialogue ?? null,
    }))
  );

  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x100000001b3n;
  const fnvPrime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < canonical.length; i++) {
    const code = BigInt(canonical.charCodeAt(i));
    h1 ^= code;
    h1 = (h1 * fnvPrime) & mask;
    h2 ^= code + BigInt(i);
    h2 = (h2 * fnvPrime) & mask;
  }

  return `${h1.toString(16).padStart(16, '0')}${h2.toString(16).padStart(16, '0')}`;
}
