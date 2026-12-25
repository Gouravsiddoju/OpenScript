import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StudioHeader } from '../StudioShell';

function header(role: 'owner' | 'co-writer' | 'reader') {
  const props = {
    projectTitle: 'Script', currentRevDraft: { name: 'White', hex: '#fff' },
    currentUserRole: role, presencePeers: [], allScriptCharacters: [], onOpenRevisionsDrawer: () => {},
  } as unknown as React.ComponentProps<typeof StudioHeader>;
  return renderToStaticMarkup(<StudioHeader {...props} />);
}

describe('Takes visibility', () => {
  it('shows owner review only to the owner', () => {
    expect(header('owner')).toContain('data-testid="header-takes-button"');
    expect(header('co-writer')).not.toContain('data-testid="header-takes-button"');
    expect(header('reader')).not.toContain('data-testid="header-takes-button"');
  });
});
