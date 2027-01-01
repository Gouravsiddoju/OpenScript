import { CanonicalScreenplayDocument } from '@openscript/screenplay-schema';

export function serializeFountain(doc: CanonicalScreenplayDocument): string {
  const blocks = doc.content || [];
  if (blocks.length === 0) return '';

  const lines: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const prev = i > 0 ? blocks[i - 1] : null;
    const text =
      block.type === 'transition'
        ? `> ${block.text}`
        : block.type === 'shot'
          ? block.text.toUpperCase()
          : block.text;

    if (prev) {
      const keepTight =
        (prev.type === 'character' && (block.type === 'parenthetical' || block.type === 'dialogue')) ||
        (prev.type === 'parenthetical' && (block.type === 'dialogue' || block.type === 'parenthetical')) ||
        (prev.type === 'dialogue' && block.type === 'dialogue');
      lines.push(keepTight ? `\n${text}` : `\n\n${text}`);
    } else {
      lines.push(text);
    }
  }
  return lines.join('');
}
