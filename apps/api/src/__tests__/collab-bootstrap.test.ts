import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { seedYdocFromCanonicalContent } from '../collab/server';

describe('canonical screenplay collaboration bootstrap', () => {
  it('preserves revision metadata and scene numbering on screenplay blocks', () => {
    const ydoc = new Y.Doc();
    const didSeed = seedYdocFromCanonicalContent(ydoc, [{
      type: 'sceneHeading',
      text: 'INT. STUDIO - NIGHT',
      sceneNumber: '12A',
      revisionMark: true,
      revisionColor: 'blue',
    }]);

    expect(didSeed).toBe(true);
    const heading = ydoc.getXmlFragment('default').get(0) as Y.XmlElement;
    expect(heading.nodeName).toBe('sceneHeading');
    expect(heading.getAttribute('sceneNumber')).toBe('12A');
    expect(heading.getAttribute('revisionMark')).toBe(true);
    expect(heading.getAttribute('revisionColor')).toBe('blue');
    expect(heading.toString()).toContain('INT. STUDIO - NIGHT');
    ydoc.destroy();
  });

  it('bootstraps dual dialogue as four nested screenplay blocks', () => {
    const ydoc = new Y.Doc();
    const didSeed = seedYdocFromCanonicalContent(ydoc, [{
      type: 'dualDialogue',
      dualDialogue: {
        leftCharacter: 'MAYA',
        leftDialogue: 'We need to leave.',
        rightCharacter: 'ELI',
        rightDialogue: 'Not without the drive.',
      },
    }]);

    expect(didSeed).toBe(true);
    const dualDialogue = ydoc.getXmlFragment('default').get(0) as Y.XmlElement;
    expect(dualDialogue.nodeName).toBe('dualDialogue');
    expect(dualDialogue.length).toBe(4);
    expect((dualDialogue.get(0) as Y.XmlElement).nodeName).toBe('character');
    expect((dualDialogue.get(0) as Y.XmlElement).toString()).toContain('MAYA');
    expect((dualDialogue.get(1) as Y.XmlElement).nodeName).toBe('dialogue');
    expect((dualDialogue.get(1) as Y.XmlElement).toString()).toContain('We need to leave.');
    expect((dualDialogue.get(2) as Y.XmlElement).toString()).toContain('ELI');
    expect((dualDialogue.get(3) as Y.XmlElement).toString()).toContain('Not without the drive.');
    ydoc.destroy();
  });

  it('does not overwrite an existing Yjs document or seed an empty canonical payload', () => {
    const ydoc = new Y.Doc();
    expect(seedYdocFromCanonicalContent(ydoc, [])).toBe(false);
    const firstSeed = seedYdocFromCanonicalContent(ydoc, [{ type: 'action', text: 'Original.' }]);
    const secondSeed = seedYdocFromCanonicalContent(ydoc, [{ type: 'action', text: 'Duplicate.' }]);

    expect(firstSeed).toBe(true);
    expect(secondSeed).toBe(false);
    expect(ydoc.getXmlFragment('default').length).toBe(1);
    expect(ydoc.getXmlFragment('default').toString()).toContain('Original.');
    expect(ydoc.getXmlFragment('default').toString()).not.toContain('Duplicate.');
    ydoc.destroy();
  });
});
