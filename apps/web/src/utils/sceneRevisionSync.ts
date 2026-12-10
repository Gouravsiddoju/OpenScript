import { createScreenplayBlock, ScreenplayBlock, isValidSceneUuid } from '@openscript/screenplay-schema';

export interface SceneRange {
  from: number;
  to: number;
}

export interface EditorSceneSummary {
  sceneId: string;
  heading: string;
  sceneNumber?: string;
}

export interface ProseMirrorNodeLike {
  type: { name: string };
  attrs?: Record<string, any>;
  textContent: string;
}

export interface ProseMirrorDocLike {
  content: { size: number };
  forEach: (cb: (node: ProseMirrorNodeLike, offset: number) => void) => void;
  nodesBetween: (
    from: number,
    to: number,
    cb: (node: ProseMirrorNodeLike, pos: number) => boolean | void
  ) => void;
  resolve: (pos: number) => { depth: number };
}

export interface ProseMirrorSchemaLike {
  nodes: Record<string, { name: string; create: (attrs?: Record<string, any>, content?: any[]) => any }>;
  text: (text: string) => any;
}

/**
 * Lists all scenes that have a valid persistent `sceneId` in the ProseMirror document.
 */
export function listScenesFromDoc(doc: ProseMirrorDocLike): EditorSceneSummary[] {
  const scenes: EditorSceneSummary[] = [];
  doc.forEach((node) => {
    if (node.type.name === 'sceneHeading' && isValidSceneUuid(node.attrs?.sceneId)) {
      scenes.push({
        sceneId: node.attrs!.sceneId,
        heading: node.textContent || 'UNTITLED SCENE',
        sceneNumber: node.attrs?.sceneNumber || undefined,
      });
    }
  });
  return scenes;
}

/**
 * Finds the exact top-level ProseMirror range [from, to) for a scene identified by `sceneId`.
 * Covers the `sceneHeading` node and all subsequent blocks up to the next `sceneHeading`.
 */
export function findSceneRangeInDoc(doc: ProseMirrorDocLike, sceneId: string): SceneRange | null {
  if (!isValidSceneUuid(sceneId)) return null;

  let startPos: number | null = null;
  let endPos: number | null = null;

  doc.forEach((node, offset) => {
    if (endPos !== null) return;
    if (node.type.name === 'sceneHeading') {
      if (startPos !== null) {
        endPos = offset;
      } else if (node.attrs?.sceneId === sceneId) {
        startPos = offset;
      }
    }
  });

  if (startPos === null) return null;
  return {
    from: startPos,
    to: endPos !== null ? endPos : doc.content.size,
  };
}

/**
 * Finds the `sceneId` owning a given document position (walking backward from `pos`).
 */
export function findSceneIdAtPos(doc: ProseMirrorDocLike, pos: number): string | null {
  let activeSceneId: string | null = null;
  doc.forEach((node, offset) => {
    if (offset <= pos && node.type.name === 'sceneHeading' && isValidSceneUuid(node.attrs?.sceneId)) {
      activeSceneId = node.attrs!.sceneId;
    }
  });
  return activeSceneId;
}

/**
 * Extracts canonical `ScreenplayBlock[]` for a single scene from a ProseMirror document.
 */
export function extractSceneBlocksFromDoc(doc: ProseMirrorDocLike, sceneId: string): ScreenplayBlock[] {
  const range = findSceneRangeInDoc(doc, sceneId);
  if (!range) return [];

  const blocks: ScreenplayBlock[] = [];
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    // Only process top-level blocks
    const resolved = doc.resolve(pos);
    if (resolved.depth !== 0) return false;

    const validTypes = new Set([
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'dualDialogue',
      'transition',
      'shot',
    ]);
    const type = (validTypes.has(node.type.name) ? node.type.name : 'action') as ScreenplayBlock['type'];

    blocks.push(
      createScreenplayBlock({
        id: crypto.randomUUID(),
        type,
        text: node.textContent || '',
        ...(type === 'sceneHeading' ? { sceneId } : {}),
        ...(node.attrs?.sceneNumber ? { sceneNumber: String(node.attrs.sceneNumber) } : {}),
        ...(node.attrs?.revisionMark ? { revisionMark: Boolean(node.attrs.revisionMark) } : {}),
        ...(node.attrs?.revisionColor ? { revisionColor: node.attrs.revisionColor } : {}),
      })
    );
    return false;
  });

  return blocks;
}

/**
 * Converts validated canonical `ScreenplayBlock[]` into ProseMirror nodes using `schema`.
 */
export function canonicalBlocksToProseMirrorNodes(
  schema: ProseMirrorSchemaLike,
  sceneId: string,
  blocks: ScreenplayBlock[]
): any[] {
  return blocks.map((block, index) => {
    const nodeType = schema.nodes[block.type] || schema.nodes.action;
    const attrs: Record<string, any> = {
      revisionMark: Boolean(block.revisionMark),
      revisionColor: block.revisionColor ?? null,
    };
    if (nodeType.name === 'sceneHeading') {
      attrs.sceneId = index === 0 ? sceneId : (block.sceneId || sceneId);
      attrs.sceneNumber = block.sceneNumber ?? null;
    }
    const textContent = block.text && block.text.length > 0 ? [schema.text(block.text)] : [];
    return nodeType.create(attrs, textContent);
  });
}

/**
 * Atomically replaces ONLY the target scene's range in the editor without touching surrounding scenes.
 * Recalculates scene range immediately before dispatch to avoid stale positions.
 */
export function applySceneBlocksAtomically(
  editor: {
    isDestroyed?: boolean;
    state: { doc: ProseMirrorDocLike; schema: ProseMirrorSchemaLike; tr: any };
    view: { dispatch: (tr: any) => void };
  } | null,
  sceneId: string,
  replacementBlocks: ScreenplayBlock[]
): boolean {
  if (!editor || editor.isDestroyed) return false;
  if (!Array.isArray(replacementBlocks) || replacementBlocks.length === 0) return false;

  const range = findSceneRangeInDoc(editor.state.doc, sceneId);
  if (!range) return false;

  const nodes = canonicalBlocksToProseMirrorNodes(editor.state.schema, sceneId, replacementBlocks);
  const tr = editor.state.tr.replaceWith(range.from, range.to, nodes);
  if (typeof tr.setMeta === 'function') {
    tr.setMeta('scene-revision-sync', true);
  }
  editor.view.dispatch(tr);
  return true;
}
