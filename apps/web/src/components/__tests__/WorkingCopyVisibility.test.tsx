import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { StudioHeader } from '../StudioShell';

function header(overrides: Record<string, unknown> = {}) {
  const props = {
    projectTitle: 'Script', currentRevDraft: { name: 'White', hex: '#fff' },
    currentUserRole: 'owner', presencePeers: [], allScriptCharacters: [], onOpenRevisionsDrawer: () => {},
    hasExistingTakes: false, hasCollaborators: false,
    ...overrides,
  } as unknown as React.ComponentProps<typeof StudioHeader>;
  return renderToStaticMarkup(<StudioHeader {...props} />);
}

describe('Takes visibility', () => {
  it('shows owner review only to the owner', () => {
    const owner = header({ hasCollaborators: true });
    const coWriter = header({ currentUserRole: 'co-writer', hasCollaborators: true });
    const reader = header({ currentUserRole: 'reader', hasCollaborators: true });
    expect(owner).toContain('data-testid="header-takes-button"');
    expect(coWriter).not.toContain('data-testid="header-takes-button"');
    expect(reader).not.toContain('data-testid="header-takes-button"');
  });

  it('shows button for owner with hasCollaborators=true and empty presencePeers', () => {
    const h = header({ hasCollaborators: true, presencePeers: [] });
    expect(h).toContain('data-testid="header-takes-button"');
  });

  it('shows button for owner with online collaborators', () => {
    const h = header({ hasCollaborators: true, presencePeers: [{ userId: '1', displayName: 'Peer', role: 'co-writer', color: '#000' }] });
    expect(h).toContain('data-testid="header-takes-button"');
  });

  it('shows button for owner with legacy Takes but no collaborators', () => {
    const h = header({ hasCollaborators: false, hasExistingTakes: true });
    expect(h).toContain('data-testid="header-takes-button"');
  });

  it('shows button for owner with existing working-copy suggestions/history after collaborators removed', () => {
    // hasCollaborators false but hasExistingTakes true (legacy/accepted) keeps access
    const h = header({ hasCollaborators: false, hasExistingTakes: true });
    expect(h).toContain('data-testid="header-takes-button"');
  });

  it('hides button for solo owner with no collaborators, Takes or history', () => {
    const h = header({ hasCollaborators: false, hasExistingTakes: false });
    expect(h).not.toContain('data-testid="header-takes-button"');
  });

  it('preserves non-owner authorization', () => {
    const coWriter = header({ currentUserRole: 'co-writer', hasCollaborators: true, hasExistingTakes: true });
    const reader = header({ currentUserRole: 'reader', hasCollaborators: true, hasExistingTakes: true });
    expect(coWriter).not.toContain('data-testid="header-takes-button"');
    expect(reader).not.toContain('data-testid="header-takes-button"');
  });

  it('stacks the collaborator working-copy bar above the paper and matches the Review changes label', () => {
    const copySrc = fs.readFileSync(path.resolve(__dirname, '../CollaboratorWorkingCopy.tsx'), 'utf-8');
    expect(copySrc).toContain('flex flex-col items-center w-full min-h-0 flex-1');
    expect(copySrc).toContain('keepalive: true');

    const shareSrc = fs.readFileSync(path.resolve(__dirname, '../WordShareSidebar.tsx'), 'utf-8');
    expect(shareSrc).toContain('Review changes.');
    expect(shareSrc).not.toContain('merges changes in Takes.');
  });
});
