import * as Y from 'yjs';
import { countScreenplayPages, PaginationBlock } from '@openscript/screenplay-schema';

function xmlText(node: Y.XmlElement | Y.XmlText): string {
  if (node instanceof Y.XmlText) {
    return node.toDelta().map((part: { insert?: unknown }) => typeof part.insert === 'string' ? part.insert : '').join('');
  }
  return node.toArray().map((child) =>
    child instanceof Y.XmlElement || child instanceof Y.XmlText ? xmlText(child) : ''
  ).join('');
}

// Collaborative rooms persist their Yjs state independently of the REST JSON.
// The editor loads that state first, so it is also the source for card metrics.
export function resolveDocumentMetricBlocks(doc: { contentJson?: any; yjsState?: string | null }): PaginationBlock[] {
  if (doc.yjsState) {
    const ydoc = new Y.Doc();
    try {
      Y.applyUpdate(ydoc, Buffer.from(doc.yjsState, 'base64'));
      const fragment = ydoc.getXmlFragment('default');
      if (fragment.length) {
        return fragment.toArray().flatMap((node) =>
          node instanceof Y.XmlElement ? [{ type: node.nodeName, text: xmlText(node) }] : []
        );
      }
    } catch {
      // Older or invalid state can still have usable canonical JSON.
    } finally {
      ydoc.destroy();
    }
  }
  return Array.isArray(doc.contentJson?.content) ? doc.contentJson.content : [];
}

export function calculateDocumentMetrics(doc: { contentJson?: any; yjsState?: string | null }) {
  const blocks = resolveDocumentMetricBlocks(doc).map((block) => ({
    type: typeof block?.type === 'string' ? block.type : 'action',
    text: typeof block?.text === 'string' ? block.text : '',
  }));
  const hasText = blocks.some((block) => block.text.trim().length > 0);
  const sceneCount = blocks.filter((block) =>
    (block.type === 'sceneHeading' || block.type === 'scene_heading') && block.text.trim()
  ).length;
  const wordCount = blocks.reduce((sum, block) => sum + (block.text.trim() ? block.text.trim().split(/\s+/).length : 0), 0);
  return {
    sceneCount,
    wordCount,
    pageCount: hasText ? countScreenplayPages(blocks) : 0,
  };
}
