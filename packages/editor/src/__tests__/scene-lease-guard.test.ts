import { describe, it, expect, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { screenplayNodes, ScreenplaySceneLeaseGuard, ActiveSceneLockInfo } from '../index';

const SCENE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCENE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('Phase 5: ScreenplaySceneLeaseGuard (Live Mode Transaction Guard)', () => {
  const schema = getSchema([
    StarterKit.configure({ blockquote: false, codeBlock: false, heading: false }),
    ...screenplayNodes,
    ScreenplaySceneLeaseGuard,
  ]);

  function createGuardedState(locks: Record<string, ActiveSceneLockInfo>, onBlocked?: (l: ActiveSceneLockInfo) => void) {
    const plugins = (ScreenplaySceneLeaseGuard as any).config.addProseMirrorPlugins.call({
      name: 'screenplaySceneLeaseGuard',
      options: {
        isEnabled: () => true,
        getCurrentUserId: () => 'user-local',
        getLockForScene: (sceneId: string) => locks[sceneId] || null,
        onBlockedEdit: onBlocked,
      },
      storage: {},
      editor: null,
      type: null,
      parent: null,
    });

    const doc = schema.node('doc', null, [
      schema.node('sceneHeading', { sceneId: SCENE_A }, [schema.text('INT. LAB - NIGHT')]),
      schema.node('action', null, [schema.text('Scene A body.')]),
      schema.node('sceneHeading', { sceneId: SCENE_B }, [schema.text('EXT. ROOF - DAWN')]),
      schema.node('action', null, [schema.text('Scene B body.')]),
    ]);

    return EditorState.create({ doc, schema, plugins });
  }

  it('blocks local edits in a locked scene, allows edits in unlocked scene, and never blocks y-sync$', () => {
    const onBlocked = vi.fn();
    let state = createGuardedState(
      {
        [SCENE_A]: {
          sceneId: SCENE_A,
          holderUserId: 'user-other',
          holderDisplayName: 'OtherWriter',
        },
      },
      onBlocked
    );

    // 1. Local edit inside locked Scene A is blocked
    const lockedInsertPos = 22; // inside 'Scene A body.'
    const blockedTr = state.tr.insertText('X', lockedInsertPos);
    const afterBlocked = state.apply(blockedTr);
    expect(afterBlocked.doc.eq(state.doc)).toBe(true);
    expect(onBlocked).toHaveBeenCalledTimes(1);
    expect(onBlocked.mock.calls[0][0].holderDisplayName).toBe('OtherWriter');

    // 2. Local edit inside unlocked Scene B succeeds
    const sceneBPos = state.doc.content.size - 1;
    const unlockedTr = state.tr.insertText('!', sceneBPos);
    state = state.apply(unlockedTr);
    expect(state.doc.textContent).toContain('Scene B body.!');

    // 3. Remote y-sync$ update into locked Scene A is NEVER blocked
    const remoteTr = state.tr.insertText('Remote ', lockedInsertPos).setMeta('y-sync$', { isChangeOrigin: true });
    state = state.apply(remoteTr);
    expect(state.doc.textContent).toContain('Remote ');

    // 4. Atomic scene-revision-sync into locked Scene A is NEVER blocked
    const promoTr = state.tr.insertText('Promoted ', lockedInsertPos).setMeta('scene-revision-sync', true);
    state = state.apply(promoTr);
    expect(state.doc.textContent).toContain('Promoted ');

    // 5. Cross-scene deletion spanning Scene A into Scene B is blocked
    const crossTr = state.tr.delete(10, state.doc.content.size - 2);
    const afterCross = state.apply(crossTr);
    expect(afterCross.doc.eq(state.doc)).toBe(true);
  });
});
