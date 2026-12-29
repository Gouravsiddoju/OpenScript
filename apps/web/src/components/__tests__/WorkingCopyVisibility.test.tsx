import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { StudioHeader } from '../StudioShell';

function header(role: 'owner' | 'co-writer' | 'reader') {
  const props = {
    projectTitle: 'Script', currentRevDraft: { name: 'White', hex: '#fff' },
    currentUserRole: role, presencePeers: [], allScriptCharacters: [], onOpenRevisionsDrawer: () => {},
    hasExistingTakes: true,
  } as unknown as React.ComponentProps<typeof StudioHeader>;
  return renderToStaticMarkup(<StudioHeader {...props} />);
}

describe('Takes visibility', () => {
  it('shows owner review only to the owner', () => {
    expect(header('owner')).toContain('data-testid="header-takes-button"');
    expect(header('co-writer')).not.toContain('data-testid="header-takes-button"');
    expect(header('reader')).not.toContain('data-testid="header-takes-button"');
  });

  it('hides the Takes button for a solo writer with no peers and no existing takes', () => {
    const props = {
      projectTitle: 'Script', currentRevDraft: { name: 'White', hex: '#fff' },
      currentUserRole: 'owner', presencePeers: [], allScriptCharacters: [], onOpenRevisionsDrawer: () => {},
      hasExistingTakes: false,
    } as unknown as React.ComponentProps<typeof StudioHeader>;
    const soloHeader = renderToStaticMarkup(<StudioHeader {...props} />);
    expect(soloHeader).not.toContain('data-testid="header-takes-button"');
  });

  it('shows the Takes button for a solo writer with existing takes', () => {
    const props = {
      projectTitle: 'Script', currentRevDraft: { name: 'White', hex: '#fff' },
      currentUserRole: 'owner', presencePeers: [], allScriptCharacters: [], onOpenRevisionsDrawer: () => {},
      hasExistingTakes: true,
    } as unknown as React.ComponentProps<typeof StudioHeader>;
    const soloHeader = renderToStaticMarkup(<StudioHeader {...props} />);
    expect(soloHeader).toContain('data-testid="header-takes-button"');
  });

  it('shows the Takes button when collaborators are present', () => {
    const props = {
      projectTitle: 'Script', currentRevDraft: { name: 'White', hex: '#fff' },
      currentUserRole: 'owner', presencePeers: [{ userId: '1', displayName: 'Peer', role: 'co-writer', color: '#000' }],
      allScriptCharacters: [], onOpenRevisionsDrawer: () => {},
      hasExistingTakes: false,
    } as unknown as React.ComponentProps<typeof StudioHeader>;
    const collabHeader = renderToStaticMarkup(<StudioHeader {...props} />);
    expect(collabHeader).toContain('data-testid="header-takes-button"');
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
