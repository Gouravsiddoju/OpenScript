import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StudioHeader } from '../StudioShell';
import { SceneRevisionsDrawer } from '../SceneRevisionsDrawer';
import { ScreenplayPaperScene } from '../ScreenplayPaperScene';
import { PRODUCTION_REVISION_SEQUENCE, createScreenplayBlock } from '@openscript/screenplay-schema';

describe('Co-Writer Paper Review & Solo Writer Takes Gating', () => {
  it('keeps owner review available even if the collaborator roster is empty', () => {
    const soloMarkup = renderToStaticMarkup(
      <StudioHeader
        projectTitle="Solo Script"
        currentRevDraft={PRODUCTION_REVISION_SEQUENCE[0]}
        activeRevisionColor="white"
        onSelectRevision={vi.fn()}
        showRevisionMarks={false}
        onToggleShowRevisionMarks={vi.fn()}
        onOpenTitleModal={vi.fn()}
        onBackToProjects={vi.fn()}
        presencePeers={[]}
        currentUserRole="owner"
        onOpenShareModal={vi.fn()}
        onOpenNotes={vi.fn()}
        onOpenRevisionsDrawer={vi.fn()}
        hasExistingTakes={true}
        hasCollaborators={false}
        onOpenExportModal={vi.fn()}
        onSaveToLocalDisk={vi.fn()}
        onOpenImportModal={vi.fn()}
        onOpenCloudStorageModal={vi.fn()}
        onOpenProfileModal={vi.fn()}
        onLogout={vi.fn()}
        theme="light"
        onToggleTheme={vi.fn()}
        isOutlineOpen={false}
        onToggleOutline={vi.fn()}
        activeMode="screenplay"
        onSwitchMode={vi.fn()}
        syncStatus="synced"
        isSaved={true}
        isTypewriterMode={false}
        onToggleTypewriterMode={vi.fn()}
        isolatedCharacter={null}
        onChangeIsolatedCharacter={vi.fn()}
        allScriptCharacters={[]}
        isScriptLocked={false}
        onToggleScriptLocked={vi.fn()}
        isTrackingRevisions={false}
        onToggleTrackingRevisions={vi.fn()}
        isSprintWidgetOpen={false}
        onToggleSprintWidget={vi.fn()}
        onOpenShortcutsModal={vi.fn()}
        onEnterFocusMode={vi.fn()}
      />
    );

    expect(soloMarkup).toContain('data-testid="header-takes-button"');
  });

  it('hides New Take button for owner in SceneRevisionsDrawer and shows it for co-writer', () => {
    const baseProps = {
      isOpen: true,
      onClose: vi.fn(),
      documentId: 'doc-1',
      authHeaders: () => ({}),
      scenes: [{ sceneId: 'sc-1', sceneNumber: '1', heading: 'INT. BOOKSTORE - DAY' }],
      selectedSceneId: 'sc-1',
      onSelectSceneId: vi.fn(),
      getCanonicalSceneBlocks: () => [],
      onApplySceneBlocks: vi.fn(),
    };

    const ownerMarkup = renderToStaticMarkup(
      <SceneRevisionsDrawer {...baseProps} currentUserRole="owner" />
    );
    expect(ownerMarkup).toContain('Co-Writer Changes');
    expect(ownerMarkup).not.toContain('New Take');

    const coWriterMarkup = renderToStaticMarkup(
      <SceneRevisionsDrawer {...baseProps} currentUserRole="co-writer" />
    );
    expect(coWriterMarkup).toContain('New Take');
  });

  it('renders ScreenplayPaperScene as clean Courier paper without raw block tags', () => {
    const markup = renderToStaticMarkup(
      <ScreenplayPaperScene
        authorLabel="Vamsi's Branch"
        sceneHeading="INT. LOCAL BOOKSTORE - DAY"
        blocks={[
          createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. LOCAL BOOKSTORE - DAY' }),
          createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Warm afternoon light filters through dusty shelves.' }),
          createScreenplayBlock({ id: crypto.randomUUID(), type: 'character', text: 'VAMSI' }),
          createScreenplayBlock({ id: crypto.randomUUID(), type: 'dialogue', text: 'How to Make Your First Crore by 25.' }),
        ]}
      />
    );

    expect(markup).toContain('INT. LOCAL BOOKSTORE - DAY');
    expect(markup).toContain('VAMSI');
    expect(markup).toContain('How to Make Your First Crore by 25.');
    expect(markup).not.toContain('[action]');
    expect(markup).not.toContain('[dialogue]');
  });
});
