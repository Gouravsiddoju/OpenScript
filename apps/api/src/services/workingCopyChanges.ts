import { ScreenplayBlock, ScreenplayBlockSchema } from '@openscript/screenplay-schema';

type Block = ScreenplayBlock;

function contentKey(blocks: Block[]): string {
  return JSON.stringify(blocks.map((raw) => {
    const { id: _id, ...block } = ScreenplayBlockSchema.parse(raw);
    return block;
  }));
}

export function workingBlocksEqual(a: Block[], b: Block[]): boolean {
  return contentKey(a) === contentKey(b);
}

// Store only the affected scene for ordinary edits. Changes to the order or
// presence of scenes need the complete script to restore their position safely.
export function captureMerge(before: Block[], after: Block[], changeId: string) {
  const a = splitScenes(before).scenes.get(changeId);
  const b = splitScenes(after).scenes.get(changeId);
  if (changeId === 'script' || !a || !b) return { scope: 'script' as const, before, after };
  return { scope: 'scene' as const, before: a, after: b };
}

export function restoreMerge(main: Block[], changeId: string, merge: ReturnType<typeof captureMerge>): { blocks: Block[] } | { error: string } {
  if (merge.scope === 'script') {
    if (!workingBlocksEqual(main, merge.after)) return { error: 'The script has newer edits. Restoring would overwrite them.' };
    return { blocks: merge.before };
  }
  const scenes = splitScenes(main);
  const current = scenes.scenes.get(changeId);
  if (!current || !workingBlocksEqual(current, merge.after)) return { error: 'This scene has newer edits. Restoring would overwrite them.' };
  return { blocks: [...scenes.prefix, ...scenes.order.flatMap((id) => id === changeId ? merge.before : scenes.scenes.get(id)!)] };
}

function splitScenes(blocks: Block[]) {
  const order: string[] = [];
  const scenes = new Map<string, Block[]>();
  const prefix: Block[] = [];
  let current: Block[] = prefix;
  for (const block of blocks) {
    if (block.type === 'sceneHeading' && block.sceneId) {
      order.push(block.sceneId);
      current = [];
      scenes.set(block.sceneId, current);
    }
    current.push(block);
  }
  return { order, scenes, prefix };
}

export function workingCopyChanges(base: Block[], working: Block[]) {
  const a = splitScenes(base);
  const b = splitScenes(working);
  const commonA = a.order.filter((id) => b.scenes.has(id));
  const commonB = b.order.filter((id) => a.scenes.has(id));
  if (JSON.stringify(commonA) !== JSON.stringify(commonB) || contentKey(a.prefix) !== contentKey(b.prefix)) {
    return contentKey(base) === contentKey(working) ? [] : [{ id: 'script', heading: 'Script structure', structural: true }];
  }
  return [...b.order, ...a.order.filter((id) => !b.scenes.has(id))].flatMap((id) => {
    const before = a.scenes.get(id), after = b.scenes.get(id);
    if (before && after && contentKey(before) === contentKey(after)) return [];
    const kind = !before ? 'Added' : !after ? 'Removed' : '';
    const heading = (after || before)![0].text || 'Untitled scene';
    return [{ id, heading: kind ? `${kind} · ${heading}` : heading, structural: false }];
  });
}

// Bring untouched scenes up to date without changing a collaborator's edits.
// Keep the old base for edited scenes so a conflicting main edit is detected at review.
export function refreshWorkingCopy(base: Block[], working: Block[], main: Block[]) {
  const changes = workingCopyChanges(base, working);
  if (!changes.length) return { base: main, working: main };
  if (changes.some((c) => c.structural)) return { base, working };
  const changed = new Set(changes.map((c) => c.id));
  const a = splitScenes(base), b = splitScenes(working), m = splitScenes(main);
  if ([...changed].some((id) => !m.scenes.has(id) && a.scenes.has(id) && b.scenes.has(id))) return { base, working };
  if ([...changed].some((id) => !a.scenes.has(id) || !b.scenes.has(id))) return { base, working };
  return {
    base: [...m.prefix, ...m.order.flatMap((id) => changed.has(id) ? a.scenes.get(id)! : m.scenes.get(id)!)],
    working: [...m.prefix, ...m.order.flatMap((id) => changed.has(id) ? b.scenes.get(id)! : m.scenes.get(id)!)],
  };
}

export function applyWorkingCopyDecision(base: Block[], working: Block[], main: Block[], changeId: string, accept: boolean) {
  const changes = workingCopyChanges(base, working);
  const change = changes.find((item) => item.id === changeId);
  if (!change) return { error: 'Change no longer exists' } as const;
  if (change.structural) {
    if (accept && contentKey(base) !== contentKey(main)) return { error: 'Main script changed. Review the latest version before merging.' } as const;
    return { main: accept ? working : main, base: accept ? working : main, working: accept ? working : main } as const;
  }
  const a = splitScenes(base);
  const b = splitScenes(working);
  const m = splitScenes(main);
  const flatten = (s: ReturnType<typeof splitScenes>) => [...s.prefix, ...s.order.flatMap((id) => s.scenes.get(id)!)];
  const remove = (s: ReturnType<typeof splitScenes>, id: string) => {
    s.order = s.order.filter((item) => item !== id); s.scenes.delete(id);
  };
  const insert = (s: ReturnType<typeof splitScenes>, reference: ReturnType<typeof splitScenes>, id: string, blocks: Block[]) => {
    const index = reference.order.indexOf(id);
    const previous = reference.order.slice(0, index).reverse().find((item) => s.scenes.has(item));
    const next = reference.order.slice(index + 1).find((item) => s.scenes.has(item));
    const at = previous ? s.order.indexOf(previous) + 1 : next ? s.order.indexOf(next) : s.order.length;
    s.order.splice(at, 0, id); s.scenes.set(id, blocks);
  };
  const before = a.scenes.get(changeId), after = b.scenes.get(changeId), current = m.scenes.get(changeId);
  if (!before && after) {
    if (accept && current) return { error: 'Scene already exists in the main script' } as const;
    if (accept) { insert(m, b, changeId, after); insert(a, b, changeId, after); }
    else remove(b, changeId);
    return { main: flatten(m), base: flatten(a), working: flatten(b) } as const;
  }
  if (before && !after) {
    if (accept && current && contentKey(before) !== contentKey(current)) return { error: 'Main scene changed. Review the latest version before merging.' } as const;
    if (accept) { remove(m, changeId); remove(a, changeId); }
    else if (current) { remove(a, changeId); insert(a, m, changeId, current); insert(b, m, changeId, current); }
    else remove(a, changeId);
    return { main: flatten(m), base: flatten(a), working: flatten(b) } as const;
  }
  if (!current || !before || !after) return { error: 'Scene was removed from the main script' } as const;
  if (accept && contentKey(a.scenes.get(changeId)!) !== contentKey(m.scenes.get(changeId)!)) {
    return { error: 'Main scene changed. Review the latest version before merging.' } as const;
  }
  const replace = (source: ReturnType<typeof splitScenes>, replacement: Block[]) => [
    ...source.prefix, ...source.order.flatMap((id) => id === changeId ? replacement : source.scenes.get(id)!),
  ];
  const chosen = accept ? b.scenes.get(changeId)! : m.scenes.get(changeId)!;
  return {
    main: accept ? replace(m, chosen) : main,
    base: replace(a, chosen),
    working: accept ? working : replace(b, chosen),
  } as const;
}
