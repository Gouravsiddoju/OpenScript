import React from 'react';
import { Code2, Copy, Check } from 'lucide-react';

interface FountainViewProps {
  fountainText: string;
  onChange: (newText: string) => void;
}

export const FountainView: React.FC<FountainViewProps> = ({ fountainText, onChange }) => {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(fountainText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const lineCount = fountainText ? fountainText.split('\n').length : 0;

  return (
    <div className="w-full max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4 animate-fadeIn">
      {/* Slim Fountain Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-light-on-surface dark:text-dark-on-surface font-medium">
          <Code2 className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
          <span>Fountain Plain-Text Mode</span>
          <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
            .fountain · UTF-8 · {lineCount} lines
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-light-surface-container-low dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container text-xs font-mono font-medium text-light-on-surface dark:text-dark-on-surface rounded-lg border border-light-outline-variant dark:border-dark-outline-variant transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy Fountain'}</span>
        </button>
      </div>

      {/* Centered Manuscript Sheet */}
      <div className="relative rounded-xl overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant paper-sheet-shadow bg-light-surface-container-lowest dark:bg-dark-surface-container-low">
        <textarea
          value={fountainText}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type or paste Fountain script here..."
          className="w-full min-h-[680px] h-[calc(100vh-14rem)] bg-transparent text-light-on-surface dark:text-dark-on-surface font-screenplay text-[11pt] sm:text-[12pt] p-6 sm:p-10 placeholder-light-on-surface-variant/50 dark:placeholder-dark-on-surface-variant/50 focus:outline-none resize-none leading-[1.65]"
          spellCheck={false}
        />
      </div>
    </div>
  );
};
