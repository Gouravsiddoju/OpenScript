import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { collaboratorInitials, ProjectCardCollaborators } from '../ProjectCardCollaborators';

describe('project collaborator avatars', () => {
  it('shows initials and groups additional members without duplicating people', () => {
    const people = [
      { id: '1', displayName: 'Gourav Siddoju' },
      { id: '2', displayName: 'Nina Mercer' },
      { id: '3', displayName: 'Sam Rao' },
      { id: '4', displayName: 'Alex Lee' },
      { id: '1', displayName: 'Gourav Siddoju' },
    ];
    expect(collaboratorInitials('Gourav Siddoju')).toBe('GS');
    const html = renderToStaticMarkup(<ProjectCardCollaborators people={people} />);
    expect(html).toContain('+1');
    expect(html).toContain('Project collaborators: Gourav Siddoju, Nina Mercer, Sam Rao, Alex Lee');
    expect(renderToStaticMarkup(<ProjectCardCollaborators people={[]} />)).toBe('');
  });
});
