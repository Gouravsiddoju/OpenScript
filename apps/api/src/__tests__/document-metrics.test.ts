import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { calculateDocumentMetrics } from '../services/documentMetrics';

function collaborativeState(headings: number): string {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('default');
  const nodes: Y.XmlElement[] = [];
  for (let i = 0; i < headings; i++) {
    for (const [type, text] of [['sceneHeading', `INT. LOCATION ${i + 1} - DAY`], ['action', 'A'.repeat(600)]]) {
      const element = new Y.XmlElement(type);
      const value = new Y.XmlText();
      value.insert(0, text);
      element.insert(0, [value]);
      nodes.push(element);
    }
  }
  fragment.insert(0, nodes);
  const state = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
  doc.destroy();
  return state;
}

describe('project card document metrics', () => {
  it('uses collaborative content when canonical JSON is stale', () => {
    const result = calculateDocumentMetrics({
      contentJson: { content: [{ type: 'sceneHeading', text: 'INT. OLD - DAY' }] },
      yjsState: collaborativeState(9),
    });
    expect(result.sceneCount).toBe(9);
    expect(result.pageCount).toBeGreaterThan(1);
    expect(result.wordCount).toBeGreaterThan(9);
  });

  it('falls back to canonical content for invalid Yjs state', () => {
    expect(calculateDocumentMetrics({
      yjsState: 'invalid',
      contentJson: { content: [{ type: 'sceneHeading', text: 'INT. ROOM - DAY' }] },
    })).toMatchObject({ sceneCount: 1, pageCount: 1 });
  });

  it('does not count empty headings as scenes', () => {
    expect(calculateDocumentMetrics({ contentJson: { content: [{ type: 'sceneHeading', text: '' }] } }))
      .toMatchObject({ sceneCount: 0, pageCount: 0 });
  });
});
