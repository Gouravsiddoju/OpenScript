import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StudioHeader } from '../StudioShell';

function renderHeader(verified: boolean) {
  const props = {
    projectTitle: 'City of Stars',
    currentRevDraft: { name: 'White', hex: '#ffffff' },
    currentUser: { displayName: 'Writer', role: 'owner' },
    currentUserRole: 'co-writer',
    isProjectRoleVerified: verified,
    presencePeers: [],
    allScriptCharacters: [],
  } as unknown as React.ComponentProps<typeof StudioHeader>;
  return renderToStaticMarkup(<StudioHeader {...props} />);
}

describe('studio header project role', () => {
  it('shows the project role even if the profile has a different role', () => {
    const markup = renderHeader(true);
    expect(markup).toContain('>co-writer</span>');
    expect(markup).not.toContain('>owner</span>');
  });

  it('does not claim a role before project access is verified', () => {
    const markup = renderHeader(false);
    expect(markup).toContain('>Access unverified</span>');
  });
});
