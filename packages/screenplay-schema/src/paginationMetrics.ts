export interface PaginationBlock {
  type: string;
  text: string;
}

export function screenplayBlockLines(block: PaginationBlock): number {
  switch (block.type) {
    case 'sceneHeading': return 3;
    case 'action': return Math.max(1, Math.ceil(block.text.length / 60)) + 1;
    case 'character': return 2;
    case 'parenthetical': return 1;
    case 'dialogue': return Math.max(1, Math.ceil(block.text.length / 35));
    default: return 2;
  }
}

// Match the editor's page budget and heading/shot widow protection.
export function countScreenplayPages(blocks: PaginationBlock[]): number {
  if (!blocks.length) return 0;
  let pages = 1;
  let lines = 0;
  for (const block of blocks) {
    const height = screenplayBlockLines(block);
    const heading = block.type === 'sceneHeading' || block.type === 'shot';
    const budget = heading && lines > 50 ? 0 : 54;
    if (lines > 0 && lines + height > budget) {
      pages++;
      lines = 0;
    }
    lines += height;
  }
  return pages;
}
