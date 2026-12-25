import React from 'react';
import { ScreenplayBlock } from '@openscript/screenplay-schema';

interface ScreenplayPaperSceneProps {
  blocks: ScreenplayBlock[];
  authorLabel?: string;
  sceneHeading?: string;
  compact?: boolean;
}

/**
 * Renders ScreenplayBlock[] as authentic Courier screenplay paper
 * (proper margins, centered character cues, indented dialogue, uppercase headings)
 * with no raw block-type tags or form inputs.
 */
export const ScreenplayPaperScene: React.FC<ScreenplayPaperSceneProps> = ({
  blocks,
  authorLabel,
  sceneHeading,
  compact = false,
}) => {
  return (
    <div
      className={`bg-white dark:bg-[#1a1917] text-[#1a1917] dark:text-[#ece8df] border border-light-outline-variant dark:border-dark-outline-variant rounded-lg shadow-md mx-auto ${
        compact ? 'p-5 text-[12px]' : 'max-w-[780px] px-8 sm:px-14 py-10 text-[14px]'
      }`}
      style={{ fontFamily: '"Courier Prime", "Courier New", Courier, monospace', lineHeight: 1.45 }}
    >
      {(authorLabel || sceneHeading) && (
        <div className="mb-5 pb-2.5 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2 text-[11px] font-sans text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <span className="truncate font-medium">{sceneHeading || 'Scene Preview'}</span>
          {authorLabel && <span className="shrink-0 font-mono">{authorLabel}</span>}
        </div>
      )}

      <div className="space-y-3">
        {blocks.map((block) => {
          const text = block.text || '';
          switch (block.type) {
            case 'sceneHeading':
              return (
                <p key={block.id} className="font-bold uppercase tracking-wide pt-1">
                  {text}
                </p>
              );
            case 'character':
              return (
                <p
                  key={block.id}
                  className={`uppercase font-semibold pt-1 ${
                    compact ? 'pl-[30%]' : 'pl-[34%]'
                  }`}
                >
                  {text}
                </p>
              );
            case 'parenthetical':
              return (
                <p
                  key={block.id}
                  className={compact ? 'pl-[22%] pr-[18%]' : 'pl-[26%] pr-[22%]'}
                >
                  {text}
                </p>
              );
            case 'dialogue':
              return (
                <p
                  key={block.id}
                  className={compact ? 'pl-[14%] pr-[12%]' : 'pl-[18%] pr-[16%]'}
                >
                  {text}
                </p>
              );
            case 'transition':
              return (
                <p key={block.id} className="uppercase text-right font-semibold pt-1">
                  {text}
                </p>
              );
            case 'shot':
              return (
                <p key={block.id} className="uppercase font-semibold">
                  {text}
                </p>
              );
            case 'action':
            default:
              return (
                <p key={block.id} className="whitespace-pre-wrap">
                  {text}
                </p>
              );
          }
        })}
      </div>
    </div>
  );
};
