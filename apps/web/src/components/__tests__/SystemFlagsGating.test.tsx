import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LeftIconRail, StudioHeader } from '../StudioShell';
import { UserProfileModal } from '../UserProfileModal';
import { AuthModal } from '../AuthModal';
import { PRODUCTION_REVISION_SEQUENCE } from '@openscript/screenplay-schema';

describe('Runtime system flags UI gating', () => {
  it('LeftIconRail hides disabled workspace modes and revision controls', () => {
    const disabledMarkup = renderToStaticMarkup(
      <LeftIconRail
        activeMode="screenplay"
        onSwitchMode={vi.fn()}
        isOutlineOpen={false}
        onToggleOutline={vi.fn()}
        currentUserDisplayName="Admin"
        isTypewriterMode={false}
        onToggleTypewriterMode={vi.fn()}
        isolatedCharacter={null}
        onChangeIsolatedCharacter={vi.fn()}
        allScriptCharacters={[]}
        isScriptLocked={false}
        onToggleScriptLocked={vi.fn()}
        isTrackingRevisions={false}
        onToggleTrackingRevisions={vi.fn()}
        showRevisionMarks={false}
        onToggleShowRevisionMarks={vi.fn()}
        isSprintWidgetOpen={false}
        onToggleSprintWidget={vi.fn()}
        onOpenShortcutsModal={vi.fn()}
        onOpenTour={vi.fn()}
        theme="light"
        onToggleTheme={vi.fn()}
        systemFlags={{
          enable_beat_board: false,
          enable_writers_room: false,
          enable_production_reports: false,
          enable_fountain_source_view: false,
          enable_production_revisions: false,
        }}
      />
    );

    expect(disabledMarkup).toContain('aria-label="Script"');
    expect(disabledMarkup).not.toContain('aria-label="Beat Board"');
    expect(disabledMarkup).not.toContain('Writers&#x27; Room');
    expect(disabledMarkup).not.toContain('aria-label="Production Reports"');
    expect(disabledMarkup).not.toContain('aria-label="Fountain Source"');

    const enabledMarkup = renderToStaticMarkup(
      <LeftIconRail
        activeMode="screenplay"
        onSwitchMode={vi.fn()}
        isOutlineOpen={false}
        onToggleOutline={vi.fn()}
        currentUserDisplayName="Admin"
        isTypewriterMode={false}
        onToggleTypewriterMode={vi.fn()}
        isolatedCharacter={null}
        onChangeIsolatedCharacter={vi.fn()}
        allScriptCharacters={[]}
        isScriptLocked={false}
        onToggleScriptLocked={vi.fn()}
        isTrackingRevisions={false}
        onToggleTrackingRevisions={vi.fn()}
        showRevisionMarks={false}
        onToggleShowRevisionMarks={vi.fn()}
        isSprintWidgetOpen={false}
        onToggleSprintWidget={vi.fn()}
        onOpenShortcutsModal={vi.fn()}
        onOpenTour={vi.fn()}
        theme="light"
        onToggleTheme={vi.fn()}
        systemFlags={{
          enable_beat_board: true,
          enable_writers_room: true,
          enable_production_reports: true,
          enable_fountain_source_view: true,
          enable_production_revisions: true,
        }}
      />
    );

    expect(enabledMarkup).toContain('aria-label="Beat Board"');
    expect(enabledMarkup).toContain('aria-label="Writers&#x27; Room"');
    expect(enabledMarkup).toContain('aria-label="Production Reports"');
    expect(enabledMarkup).toContain('aria-label="Fountain Source"');
  });

  it('StudioHeader hides revision pill and Share button when disabled', () => {
    const markup = renderToStaticMarkup(
      <StudioHeader
        projectTitle="Test Script"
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
        systemFlags={{
          enable_production_revisions: false,
          enable_realtime_collab: false,
          enable_cloud_storage_modal: false,
        }}
      />
    );

    expect(markup).not.toContain('data-testid="revision-menu-trigger"');
    expect(markup).not.toContain('>Share<');
  });

  it('StudioHeader shows standalone Title Page button when production revisions disabled', () => {
    const markup = renderToStaticMarkup(
      <StudioHeader
        projectTitle="Test Script"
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
        systemFlags={{
          enable_production_revisions: false,
        }}
      />
    );

    expect(markup).not.toContain('data-testid="revision-menu-trigger"');
    expect(markup).toContain('data-testid="header-title-page-button"');
  });

  it('StudioHeader hides Title Page button for unauthorized (non-owner) users', () => {
    const markup = renderToStaticMarkup(
      <StudioHeader
        projectTitle="Test Script"
        currentRevDraft={PRODUCTION_REVISION_SEQUENCE[0]}
        activeRevisionColor="white"
        onSelectRevision={vi.fn()}
        showRevisionMarks={false}
        onToggleShowRevisionMarks={vi.fn()}
        onOpenTitleModal={vi.fn()}
        onBackToProjects={vi.fn()}
        presencePeers={[]}
        currentUserRole="co-writer"
        onOpenShareModal={vi.fn()}
        onOpenNotes={vi.fn()}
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
        systemFlags={{
          enable_production_revisions: false,
        }}
      />
    );

    expect(markup).not.toContain('data-testid="header-title-page-button"');
  });

  it('StudioHeader shows revision menu when flag is enabled', () => {
    const markup = renderToStaticMarkup(
      <StudioHeader
        projectTitle="Test Script"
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
        systemFlags={{
          enable_production_revisions: true,
        }}
      />
    );

    expect(markup).toContain('data-testid="revision-menu-trigger"');
    expect(markup).not.toContain('data-testid="header-title-page-button"');
  });

  it('UserProfileModal hides AI & MCP tab when enableMcpPat is false', () => {
    const markup = renderToStaticMarkup(
      <UserProfileModal
        isOpen={true}
        onClose={vi.fn()}
        user={{ id: 'u1', email: 'a@b.com', displayName: 'Writer', role: 'owner' }}
        onLogout={vi.fn()}
        onOpenLogin={vi.fn()}
        enableMcpPat={false}
      />
    );
    expect(markup).not.toContain('AI &amp; MCP');
  });

  it('AuthModal hides Google SSO and signup link when disabled', () => {
    const markup = renderToStaticMarkup(
      <AuthModal
        isOpen={true}
        onClose={vi.fn()}
        onAuthSuccess={vi.fn()}
        defaultMode="register"
        allowPublicSignups={false}
        enableGoogleOauth={false}
      />
    );
    expect(markup).not.toContain('data-testid="google-sso-button"');
    expect(markup).not.toContain('Create account');
    expect(markup).toContain('Invite-only studio access');
  });
});
