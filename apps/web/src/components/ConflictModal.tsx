import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  Copy,
  Check,
  ArrowRight,
  RefreshCw,
  GitMerge,
  GitBranch,
  ShieldAlert,
  Eye,
  Columns,
  Layers,
  X,
} from 'lucide-react';
import { smartMergeFountain, stripConflictMarkers } from '../utils/conflictResolver';

interface ConflictModalProps {
  isOpen: boolean;
  serverRevisionNumber?: number;
  localRevisionNumber?: number;
  localContentPreview?: string;
  serverContentPreview?: string;
  serverUpdatedAt?: string;
  onSmartMerge: (mergedText: string) => void;
  onForkDraft: () => void;
  onOverwrite: () => void;
  onReloadServer: () => void;
  onClose: () => void;
}

export const ConflictModal: React.FC<ConflictModalProps> = ({
  isOpen,
  serverRevisionNumber = 2,
  localRevisionNumber = 1,
  localContentPreview = '',
  serverContentPreview = '',
  serverUpdatedAt,
  onSmartMerge,
  onForkDraft,
  onOverwrite,
  onReloadServer,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'merge' | 'compare' | 'server'>('merge');

  // Compute merged text automatically
  const mergedPreview = useMemo(() => {
    return stripConflictMarkers(smartMergeFountain(
      localContentPreview,
      serverContentPreview,
      localRevisionNumber,
      serverRevisionNumber
    ));
  }, [localContentPreview, serverContentPreview, localRevisionNumber, serverRevisionNumber]);

  if (!isOpen) return null;

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/80 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto">
      <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-warning/50 rounded-2xl w-full max-w-3xl studio-dialog-shadow overflow-hidden animate-fadeIn text-light-on-surface dark:text-dark-on-surface">
        {/* Header */}
        <div className="p-5 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-start justify-between bg-warning/10">
          <div className="flex items-start gap-4">
            <div className="p-2.5 rounded-xl bg-warning/15 text-warning shrink-0 border border-warning/30">
              <AlertTriangle className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-light-on-surface dark:text-dark-on-surface font-serif">Autosave Concurrency Conflict</h3>
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-red-500/15 text-red-500 border border-red-500/30">
                  Multiple Writers / Sessions
                </span>
              </div>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 font-sans">
                Another writer, tab, or device saved changes to this screenplay while you were editing.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Revision Chips & Context */}
        <div className="p-5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
          <div className="p-3 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-xl border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant block text-[10px] uppercase tracking-wider">YOUR LOCAL BASE</span>
            <span className="text-light-primary dark:text-dark-primary font-bold text-base">Rev #{localRevisionNumber}</span>
            <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant block mt-0.5 truncate font-sans">Currently in your browser</span>
          </div>
          <div className="p-3 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-xl border border-light-outline-variant dark:border-dark-outline-variant">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant block text-[10px] uppercase tracking-wider">SERVER REVISION</span>
            <span className="text-success font-bold text-base">Rev #{serverRevisionNumber}</span>
            <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant block mt-0.5 truncate font-sans">
              {serverUpdatedAt ? new Date(serverUpdatedAt).toLocaleTimeString() : 'Latest saved draft'}
            </span>
          </div>
          <div className="p-3 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-xl border border-light-outline-variant dark:border-dark-outline-variant flex flex-col justify-between">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant block text-[10px] uppercase tracking-wider">PRECAUTION</span>
            <button
              onClick={() => handleCopy(localContentPreview)}
              className="flex items-center justify-center gap-1.5 py-1 px-2 rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary text-xs font-mono font-semibold transition-opacity hover:opacity-90 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied Local Script' : 'Copy Local Text'}</span>
            </button>
          </div>
        </div>

        {/* Tabbed Diff / Preview Explorer */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Inspect Conflict &amp; Resolution:
            </span>
            <div className="flex items-center space-x-1 bg-light-surface-container-low dark:bg-dark-surface-container-low p-1 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-xs font-mono">
              <button
                onClick={() => setActiveTab('merge')}
                className={`flex items-center space-x-1.5 px-3 py-1 rounded-md transition-all cursor-pointer ${
                  activeTab === 'merge'
                    ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold shadow-sm'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>Smart Merge</span>
              </button>
              <button
                onClick={() => setActiveTab('compare')}
                className={`flex items-center space-x-1.5 px-3 py-1 rounded-md transition-all cursor-pointer ${
                  activeTab === 'compare'
                    ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold shadow-sm'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                <span>Side-by-Side</span>
              </button>
              <button
                onClick={() => setActiveTab('server')}
                className={`flex items-center space-x-1.5 px-3 py-1 rounded-md transition-all cursor-pointer ${
                  activeTab === 'server'
                    ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold shadow-sm'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Server Content</span>
              </button>
            </div>
          </div>

          {/* Tab 1: Smart Merge Preview */}
          {activeTab === 'merge' && (
            <div className="rounded-xl border border-light-primary/35 dark:border-dark-primary/35 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-xs font-mono">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-light-outline-variant dark:border-dark-outline-variant text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span className="text-light-primary dark:text-dark-primary flex items-center gap-1.5 font-semibold">
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>Reconciled Screenplay (Zero Data Loss)</span>
                </span>
                <span>{mergedPreview.split('\n').length} lines</span>
              </div>
              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap font-mono text-light-on-surface dark:text-dark-on-surface leading-relaxed p-2.5 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-lg">
                {mergedPreview}
              </pre>
            </div>
          )}

          {/* Tab 2: Side-by-Side Comparison */}
          {activeTab === 'compare' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
              <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-3">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary text-[11px] font-semibold">
                  <span>YOUR LOCAL BASE (Rev #{localRevisionNumber})</span>
                </div>
                <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap font-mono text-light-on-surface dark:text-dark-on-surface leading-relaxed p-2.5 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-lg">
                  {localContentPreview || '(empty)'}
                </pre>
              </div>

              <div className="rounded-xl border border-success/30 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-light-outline-variant dark:border-dark-outline-variant text-success text-[11px] font-semibold">
                  <span>SERVER REMOTE (Rev #{serverRevisionNumber})</span>
                </div>
                <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap font-mono text-light-on-surface dark:text-dark-on-surface leading-relaxed p-2.5 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-lg">
                  {serverContentPreview || '(empty)'}
                </pre>
              </div>
            </div>
          )}

          {/* Tab 3: Server Content View */}
          {activeTab === 'server' && (
            <div className="rounded-xl border border-success/35 bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 text-xs font-mono">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-light-outline-variant dark:border-dark-outline-variant text-[11px] text-success">
                <span>Server Document Content (Rev #{serverRevisionNumber})</span>
                <button
                  onClick={() => handleCopy(serverContentPreview)}
                  className="hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy Server Text</span>
                </button>
              </div>
              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap font-mono text-light-on-surface dark:text-dark-on-surface leading-relaxed p-2.5 bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-lg">
                {serverContentPreview || '(No server content retrieved)'}
              </pre>
            </div>
          )}
        </div>

        {/* Action Panel */}
        <div className="p-5 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low space-y-3 font-mono">
          <div className="text-[11px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Choose Resolution Strategy:
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Primary Action 1: Smart Merge */}
            <button
              onClick={() => onSmartMerge(mergedPreview)}
              className="flex items-start gap-3 p-3 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary transition-opacity text-left shadow-sm cursor-pointer"
            >
              <div className="p-2 rounded-lg bg-white/15 shrink-0 mt-0.5">
                <GitMerge className="w-4 h-4 stroke-[2.5]" />
              </div>
              <div>
                <span className="font-bold text-xs block">1. Smart Merge (Recommended)</span>
                <span className="text-[10px] opacity-85 font-sans block leading-tight mt-0.5">
                  Combines both writers&apos; changes into one screenplay with zero data loss.
                </span>
              </div>
            </button>

            {/* Action 2: Fork as New Draft */}
            <button
              onClick={onForkDraft}
              className="flex items-start gap-3 p-3 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container hover:border-collab-1 border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface transition-colors text-left cursor-pointer"
            >
              <div className="p-2 rounded-lg bg-collab-1/10 text-collab-1 shrink-0 mt-0.5">
                <GitBranch className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs block text-collab-1">2. Save Mine as New Draft (Fork)</span>
                <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-sans block leading-tight mt-0.5">
                  Saves your edits into a separate project in Dashboard, then loads server here.
                </span>
              </div>
            </button>

            {/* Action 3: Load Server Version */}
            <button
              onClick={onReloadServer}
              className="flex items-start gap-3 p-3 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface transition-colors text-left cursor-pointer"
            >
              <div className="p-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0 mt-0.5">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs block">3. Load Server Version</span>
                <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant font-sans block leading-tight mt-0.5">
                  Replaces screen with server text. Auto-creates local safety backup first.
                </span>
              </div>
            </button>

            {/* Action 4: Force Overwrite Server */}
            <button
              onClick={onOverwrite}
              className="flex items-start gap-3 p-3 rounded-xl bg-red-500/5 hover:bg-red-500/10 border border-red-500/30 text-red-500 transition-colors text-left cursor-pointer"
            >
              <div className="p-2 rounded-lg bg-red-500/15 shrink-0 mt-0.5">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs block">4. Overwrite Server (Save Mine)</span>
                <span className="text-[10px] opacity-80 font-sans block leading-tight mt-0.5">
                  Force-saves local edits over server draft. Safety backup saved first.
                </span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
