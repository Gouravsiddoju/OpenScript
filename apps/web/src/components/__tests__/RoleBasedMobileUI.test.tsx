import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CollaboratorRole,
  PRODUCTION_REVISION_SEQUENCE,
  canAccessWorkspaceViews,
  canAddNotes,
  canEditTitlePage,
  canExportScript,
  canImportScript,
  canManageDraftRevisions,
  canShareProject,
} from '@openscript/screenplay-schema';
import { StudioHeader, LeftIconRail } from '../StudioShell';

function renderHeader(role: CollaboratorRole, notesCount = 2) {
  return renderToStaticMarkup(
    <StudioHeader
      projectTitle="CHAI & CHAPTERS"
      currentRevDraft={PRODUCTION_REVISION_SEQUENCE[0]}
      activeRevisionColor="white"
      onSelectRevision={vi.fn()}
      showRevisionMarks={false}
      onToggleShowRevisionMarks={vi.fn()}
      onOpenTitleModal={vi.fn()}
      onBackToProjects={vi.fn()}
      presencePeers={[]}
      currentUserRole={role}
      isProjectRoleVerified={true}
      onOpenShareModal={vi.fn()}
      onOpenNotes={vi.fn()}
      notesCount={notesCount}
      onOpenRevisionsDrawer={vi.fn()}
      hasExistingTakes={true}
      hasCollaborators={true}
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
        enable_beat_board: true,
        enable_writers_room: true,
        enable_production_reports: true,
        enable_fountain_source_view: true,
        enable_production_revisions: true,
        enable_realtime_collab: true,
        enable_cloud_storage_modal: true,
      }}
    />
  );
}

describe('Role-specific mobile & desktop studio UI', () => {
  it('enforces owner-only capabilities for export, import, share, title page, revisions, and extra views', () => {
    for (const role of ['reader', 'commenter', 'guest', 'co-writer'] as CollaboratorRole[]) {
      expect(canExportScript(role)).toBe(false);
      expect(canImportScript(role)).toBe(false);
      expect(canEditTitlePage(role)).toBe(false);
      expect(canAccessWorkspaceViews(role)).toBe(false);
      expect(canManageDraftRevisions(role)).toBe(false);
      expect(canShareProject(role)).toBe(false);
    }
    expect(canExportScript('owner')).toBe(true);
    expect(canImportScript('owner')).toBe(true);
    expect(canEditTitlePage('owner')).toBe(true);
    expect(canAccessWorkspaceViews('owner')).toBe(true);
    expect(canManageDraftRevisions('owner')).toBe(true);
    expect(canShareProject('owner')).toBe(true);
    expect(canAddNotes('reader')).toBe(false);
    expect(canAddNotes('commenter')).toBe(true);
    expect(canAddNotes('co-writer')).toBe(true);
    expect(canAddNotes('owner')).toBe(true);
  });

  it('gives reader a clean reading header with no export, notes, share, or tools sheet', () => {
    const html = renderHeader('reader');
    expect(html).toContain('Read only');
    expect(html).toContain('data-testid="mobile-outline-button"');
    expect(html).toContain('data-testid="mobile-focus-button"');
    expect(html).not.toContain('data-testid="mobile-notes-button"');
    expect(html).not.toContain('data-testid="mobile-tools-button"');
    expect(html).not.toContain('data-testid="header-export-button"');
    expect(html).not.toContain('data-testid="header-takes-button"');
    expect(html).not.toContain('data-testid="revision-menu-trigger"');
    expect(html).not.toContain('>Share<');
  });

  it('gives commenter a focused Notes button with count and hides export/share/tools', () => {
    const html = renderHeader('commenter', 3);
    expect(html).toContain('Comment');
    expect(html).toContain('data-testid="mobile-outline-button"');
    expect(html).toContain('data-testid="mobile-notes-button"');
    expect(html).toContain('Notes');
    expect(html).toContain('3');
    expect(html).not.toContain('data-testid="mobile-focus-button"');
    expect(html).not.toContain('data-testid="mobile-tools-button"');
    expect(html).not.toContain('data-testid="header-export-button"');
    expect(html).not.toContain('data-testid="header-takes-button"');
    expect(html).not.toContain('>Share<');
  });

  it('gives co-writer outline & notes controls without export, share, revisions, or review changes', () => {
    const html = renderHeader('co-writer', 1);
    expect(html).toContain('My copy');
    expect(html).toContain('data-testid="mobile-outline-button"');
    expect(html).toContain('data-testid="mobile-notes-button"');
    expect(html).not.toContain('data-testid="mobile-tools-button"');
    expect(html).not.toContain('data-testid="header-export-button"');
    expect(html).not.toContain('data-testid="header-takes-button"');
    expect(html).not.toContain('data-testid="revision-menu-trigger"');
    expect(html).not.toContain('>Share<');
  });

  it('gives owner full studio access including export, share, revisions, review changes, and mobile tools', () => {
    const html = renderHeader('owner');
    expect(html).not.toContain('data-testid="header-role-badge"');
    expect(html).toContain('data-testid="mobile-tools-button"');
    expect(html).toContain('data-testid="header-export-button"');
    expect(html).toContain('data-testid="header-takes-button"');
    expect(html).toContain('data-testid="revision-menu-trigger"');
    expect(html).toContain('>Share<');
  });

  it('hides Beat Board, Writers Room, Reports, and Fountain icons from non-owners in LeftIconRail', () => {
    const renderRail = (role: CollaboratorRole) =>
      renderToStaticMarkup(
        <LeftIconRail
          activeMode="screenplay"
          onSwitchMode={vi.fn()}
          currentUserRole={role}
          isOutlineOpen={false}
          onToggleOutline={vi.fn()}
          currentUserDisplayName="User"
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
          }}
        />
      );

    for (const role of ['reader', 'commenter', 'co-writer'] as CollaboratorRole[]) {
      const html = renderRail(role);
      expect(html).toContain('aria-label="Script"');
      expect(html).not.toContain('aria-label="Beat Board"');
      expect(html).not.toContain('aria-label="Writers\' Room"');
      expect(html).not.toContain('aria-label="Production Reports"');
      expect(html).not.toContain('aria-label="Fountain Source"');
    }

    const ownerHtml = renderRail('owner');
    expect(ownerHtml).toContain('aria-label="Beat Board"');
    expect(ownerHtml).toContain('aria-label="Writers&#x27; Room"');
    expect(ownerHtml).toContain('aria-label="Production Reports"');
    expect(ownerHtml).toContain('aria-label="Fountain Source"');
  });
});
