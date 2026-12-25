import { describe, it, expect } from 'vitest';
import { isNonCharacterCue } from '../packages/screenplay-schema/src';

describe('Dialogue Voice Isolator & Character Analytics Engine', () => {
  const sampleScriptLines = [
    { type: 'sceneHeading', text: 'INT. POLICE HEADQUARTERS - NIGHT' },
    { type: 'action', text: 'Rain beats against the panoramic window.' },
    { type: 'character', text: 'ASSISTANT' },
    { type: 'dialogue', text: 'What do you think, sir?' },
    { type: 'character', text: 'DETECTIVE' },
    { type: 'dialogue', text: 'There are no suspects?' },
    { type: 'character', text: 'ASSISTANT' },
    { type: 'dialogue', text: 'No sir, not at present.' },
    { type: 'character', text: 'DETECTIVE' },
    { type: 'dialogue', text: 'The suspect is girlfriend or wife.' },
    { type: 'character', text: 'NEIGHBOR' },
    { type: 'dialogue', text: 'I heard loud shouting around midnight.' },
  ];

  it('extracts unique speaking character roster from screenplay blocks', () => {
    const characters = new Set<string>();

    for (const line of sampleScriptLines) {
      if (line.type === 'character') {
        const clean = line.text.replace(/\s*\(.*\)$/, '').trim().toUpperCase();
        if (clean && !isNonCharacterCue(clean)) {
          characters.add(clean);
        }
      }
    }

    const roster = Array.from(characters).sort();
    expect(roster).toEqual(['ASSISTANT', 'DETECTIVE', 'NEIGHBOR']);
  });

  it('calculates dialogue line count per character for voice rehearsal', () => {
    const stats: Record<string, number> = {};
    let currentSpeaker = '';

    for (const line of sampleScriptLines) {
      if (line.type === 'character') {
        currentSpeaker = line.text.replace(/\s*\(.*\)$/, '').trim().toUpperCase();
        if (!stats[currentSpeaker]) stats[currentSpeaker] = 0;
      } else if (line.type === 'dialogue' && currentSpeaker) {
        stats[currentSpeaker]++;
      }
    }

    expect(stats['ASSISTANT']).toBe(2);
    expect(stats['DETECTIVE']).toBe(2);
    expect(stats['NEIGHBOR']).toBe(1);
  });

  it('isolates speech lines for an active selected character during table read', () => {
    const isolatedSpeaker = 'ASSISTANT';

    let currentSpeaker = '';
    const dialogueBlocks = sampleScriptLines.map((line) => {
      if (line.type === 'character') {
        currentSpeaker = line.text.replace(/\s*\(.*\)$/, '').trim().toUpperCase();
      }
      return {
        ...line,
        speaker: currentSpeaker,
        isIsolatedMatch: currentSpeaker === isolatedSpeaker,
      };
    });

    const assistantSpokenLines = dialogueBlocks.filter(
      (b) => b.type === 'dialogue' && b.isIsolatedMatch
    );

    expect(assistantSpokenLines.length).toBe(2);
    expect(assistantSpokenLines[0].text).toBe('What do you think, sir?');
    expect(assistantSpokenLines[1].text).toBe('No sir, not at present.');
  });
});
