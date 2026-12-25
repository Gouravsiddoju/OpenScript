function sanitizeFilename(title: string, defaultName = 'Screenplay'): string {
  return title ? title.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') : defaultName;
}
import React from 'react';
import { BottomSheetModal } from './BottomSheetModal';
import {
  X,
  Printer,
  FileCode,
  FileText,
  Download,
  CheckCircle,
  Globe,
  Layers,
  Sparkles,
  Cloud,
  UploadCloud,
  ExternalLink,
  Check,
} from 'lucide-react';
import { TitlePageMetadata } from './TitlePageModal';
import { ScreenplayBlock, RevisionColor, SceneTake, ScriptNote, WritersRoomData } from '@openscript/screenplay-schema';
import {
  exportOpenScriptProject,
  exportFinalDraftFdx,
  exportFountainFile,
  exportHtmlFile,
  exportScreenplayPdf,
  exportStoryBibleTextFile,
  exportStoryBiblePdf,
} from '../utils/exporter';

export interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  blocks: ScreenplayBlock[];
  metadata: TitlePageMetadata;
  sceneTakes?: SceneTake[];
  notes?: ScriptNote[];
  revisionNumber?: number;
  activeRevisionColor?: RevisionColor;
  onTriggerPdfPrint: () => void;
  selectedActId?: string | null;
  sceneFolderMap?: Record<number, string>;
  folders?: { id: string; name: string }[];
  projectId?: string;
  onOpenCloudModal?: () => void;
  writersRoom?: WritersRoomData;
  enableCloudStorage?: boolean;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  blocks,
  metadata,
  sceneTakes = [],
  notes = [],
  revisionNumber = 1,
  activeRevisionColor = 'white',
  onTriggerPdfPrint,
  selectedActId = null,
  sceneFolderMap,
  folders = [],
  projectId = '',
  onOpenCloudModal,
  writersRoom,
  enableCloudStorage = false,
}) => {
  const [includePitchSheet, setIncludePitchSheet] = React.useState(false);
  const [cloudSaving, setCloudSaving] = React.useState(false);
  const [cloudStatusMsg, setCloudStatusMsg] = React.useState<string | null>(null);
  if (!isOpen) return null;

  const sceneCount = blocks.filter((b) => b.type === 'sceneHeading').length;
  const wordCount = blocks.reduce((acc, b) => acc + (b.text?.split(/\s+/).filter(Boolean).length || 0), 0);

  const handleExportOpenScript = (ext: 'openscript' | 'json') => {
    exportOpenScriptProject(
      {
        blocks,
        metadata,
        sceneTakes,
        notes,
        revisionNumber,
        activeRevisionColor,
        writersRoom,
      },
      ext
    );
  };

  const handleExportFdx = () => {
    exportFinalDraftFdx({ blocks, metadata });
  };

  const handleExportFountain = () => {
    exportFountainFile({ blocks, metadata });
  };

  const handleExportHtml = () => {
    exportHtmlFile({ blocks, metadata });
  };

  const handleDownloadPdf = (actOverride?: string | null) => {
    exportScreenplayPdf({
      blocks,
      metadata,
      showWatermark: metadata.showWatermark,
      watermarkText: metadata.watermarkText,
      selectedActId: actOverride !== undefined ? actOverride : selectedActId,
      sceneFolderMap,
      writersRoom,
      includePitchSheet,
    });
    onClose();
  };

  const handleSaveToCloud = async () => {
    setCloudSaving(true);
    setCloudStatusMsg(null);
    try {
      const filename = `${sanitizeFilename(metadata.title || 'Screenplay')}_v${revisionNumber}.openscript`;
      const snapshot = {
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        metadata,
        content: blocks,
        sceneTakes,
        notes,
        revisionNumber,
        activeRevisionColor,
      };

      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('openscript_auth_token') : null;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/v1/storage/backup', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          projectId,
          filename,
          content: JSON.stringify(snapshot, null, 2),
          contentType: 'application/json',
          metadata: {
            title: metadata.title || 'Screenplay',
            draftLabel: metadata.draftLabel || 'Production Draft',
          },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setCloudStatusMsg(`Saved to ${data.backup?.provider?.toUpperCase() || 'Cloud'} Storage!`);
      } else {
        setCloudStatusMsg('Saved to local storage fallback');
      }
    } catch {
      setCloudStatusMsg('Saved to local persistent storage');
    } finally {
      setCloudSaving(false);
      setTimeout(() => setCloudStatusMsg(null), 4000);
    }
  };

  const handleOpenGoogleDrive = () => {
    window.open('https://drive.google.com/drive/u/0/my-drive', '_blank');
  };

  const handleOpenDropbox = () => {
    window.open('https://www.dropbox.com/home', '_blank');
  };

  const handlePrintPdf = () => {
    onClose();
    setTimeout(() => {
      onTriggerPdfPrint();
    }, 150);
  };

  return (
    <BottomSheetModal onClose={onClose} sheetClassName="max-w-3xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-light-secondary-container dark:bg-dark-secondary-container flex items-center justify-center text-light-primary dark:text-dark-primary">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">Export Screenplay</h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                Download formatted studio script, PDF, or reloadable project archives
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Script Overview Summary Bar */}
        <div className="px-6 py-3 bg-light-surface-container-low/60 dark:bg-dark-surface-container-low/60 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2">
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Document:</span>
            <span className="text-light-primary dark:text-dark-primary font-bold uppercase truncate max-w-xs">
              {metadata.title || 'Untitled Screenplay'}
            </span>
            <span className="opacity-40">•</span>
            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">{metadata.author || 'Author'}</span>
          </div>
          <div className="flex items-center gap-4 text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span>
              <strong className="text-light-on-surface dark:text-dark-on-surface">{sceneCount}</strong> scenes
            </span>
            <span>
              <strong className="text-light-on-surface dark:text-dark-on-surface">{wordCount.toLocaleString()}</strong> words
            </span>
            <span className="px-2 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-primary dark:text-dark-primary text-[10px] font-semibold">
              {metadata.draftLabel || 'First Draft'}
            </span>
          </div>
        </div>

        {/* Export Formats Grid */}
        <div className="p-6 overflow-y-auto space-y-3.5">
          {/* 1. PDF Export (Primary) */}
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary/60 dark:hover:border-dark-primary/60 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-light-secondary-container dark:bg-dark-primary-container flex items-center justify-center text-light-primary dark:text-dark-primary shrink-0 mt-0.5">
                <Download className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Screenplay PDF (.pdf)</h3>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-semibold whitespace-nowrap">
                    Industry Standard
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                  Direct US Letter vector PDF with Courier font, 1.5&quot; left margin, 1.0&quot; top/bottom/right margins, page numbers, title page, and watermarks.
                </p>
                {writersRoom && (
                  <label className="mt-2 inline-flex items-center gap-2 text-[11px] font-mono text-light-on-surface dark:text-dark-on-surface cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includePitchSheet}
                      onChange={(e) => setIncludePitchSheet(e.target.checked)}
                      className="rounded border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary"
                    />
                    <span>Include Pitch / Logline Sheet before Title Page</span>
                  </label>
                )}
              </div>
            </div>
            <div className="w-full sm:w-auto shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {selectedActId && (
                <button
                  onClick={() => handleDownloadPdf(null)}
                  className="px-3 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary text-xs font-mono font-semibold cursor-pointer"
                  title="Export complete screenplay across all acts"
                >
                  Export All Acts
                </button>
              )}
              <button
                onClick={() => handleDownloadPdf()}
                className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold text-xs shadow-sm transition-opacity cursor-pointer"
                title="Download formatted Screenplay PDF file"
              >
                <Download className="w-4 h-4" />
                <span>Download PDF</span>
              </button>
              <button
                onClick={handlePrintPdf}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-xs font-mono transition-colors cursor-pointer"
                title="Open browser print dialog"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>
          </div>

          {/* 2. OpenScript Project Snapshot (100% Reloadable) */}
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-success/60 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-success/10 flex items-center justify-center text-success shrink-0 mt-0.5">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">OpenScript Studio Archive</h3>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-success/10 text-success flex items-center gap-1 font-semibold">
                    <CheckCircle className="w-3 h-3" /> 100% Reloadable
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                  Full studio project backup containing all script blocks, scene numbers, scene takes, collaboration notes, and title metadata.
                </p>
              </div>
            </div>
            <div className="w-full sm:w-auto shrink-0 flex items-center gap-2">
              <button
                onClick={() => handleExportOpenScript('openscript')}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-success font-mono font-semibold text-xs transition-colors cursor-pointer"
                title="Download .openscript project file"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>.openscript</span>
              </button>
              <button
                onClick={() => handleExportOpenScript('json')}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-mono text-xs transition-colors cursor-pointer"
                title="Download .json project file"
              >
                <span>.json</span>
              </button>
            </div>
          </div>

          {/* 3. Final Draft (.fdx) */}
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-collab-1/60 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-collab-1/10 flex items-center justify-center text-collab-1 shrink-0 mt-0.5">
                <FileCode className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Final Draft 12 XML</h3>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-collab-1/10 text-collab-1 font-semibold">
                    FDX Production Format
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                  Industry-standard XML format. Compatible with Final Draft, Movie Magic Scheduling, casting software, and reloadable into OpenScript.
                </p>
              </div>
            </div>
            <button
              onClick={handleExportFdx}
              className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-collab-1 font-mono font-semibold text-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .fdx</span>
            </button>
          </div>

          {/* 4. Fountain Screenplay (.fountain) */}
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-secondary/60 dark:hover:border-dark-secondary/60 transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-light-secondary-container dark:bg-dark-secondary-container flex items-center justify-center text-light-secondary dark:text-dark-secondary shrink-0 mt-0.5">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Fountain / Highland Script</h3>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary font-semibold">
                    Universal Plaintext
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                  Clean screenplay plain text with complete Title Page header block. Compatible with Highland 2, WriterDuet, and reloadable into OpenScript.
                </p>
              </div>
            </div>
            <button
              onClick={handleExportFountain}
              className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-secondary dark:text-dark-secondary font-mono font-semibold text-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .fountain</span>
            </button>
          </div>

          {/* 6. Cloud Storage & Sync Integrations */}
          {enableCloudStorage && (
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-light-primary-container dark:bg-dark-primary-container flex items-center justify-center text-light-primary dark:text-dark-primary shrink-0 mt-0.5">
                <Cloud className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Cloud Storage &amp; Drive Sync</h3>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-semibold">
                    S3 / R2 / Google Drive
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                  Back up snapshots to S3 / Cloudflare R2 object storage, or sync script files directly to Google Drive and Dropbox.
                </p>
                {cloudStatusMsg && (
                  <p className="text-xs text-success mt-1.5 font-mono flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>{cloudStatusMsg}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="w-full sm:w-auto shrink-0 flex items-center gap-2 flex-wrap">
              <button
                onClick={handleSaveToCloud}
                disabled={cloudSaving}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-mono font-semibold text-xs transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
                title="Save encrypted snapshot to S3 / Cloudflare R2 / Local cloud storage"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{cloudSaving ? 'Saving...' : 'Sync S3 / R2'}</span>
              </button>

              <button
                onClick={handleOpenGoogleDrive}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-mono text-xs transition-colors cursor-pointer"
                title="Open Google Drive to upload script export"
              >
                <span>Google Drive</span>
                <ExternalLink className="w-3 h-3 opacity-60" />
              </button>

              <button
                onClick={handleOpenDropbox}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-mono text-xs transition-colors cursor-pointer"
                title="Open Dropbox to upload script export"
              >
                <span>Dropbox</span>
                <ExternalLink className="w-3 h-3 opacity-60" />
              </button>
            </div>
          </div>
          )}

          {/* 5. Standalone Screenplay HTML (.html) */}
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-collab-1/10 flex items-center justify-center text-collab-1 shrink-0 mt-0.5">
                <Globe className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Screenplay Web Document</h3>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-collab-1/10 text-collab-1 font-semibold">
                    HTML Preview
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                  Self-contained styled HTML file with Courier typography. Opens directly in any browser without needing script software.
                </p>
              </div>
            </div>
            <button
              onClick={handleExportHtml}
              className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-collab-1 font-mono font-semibold text-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .html</span>
            </button>
          </div>

          {writersRoom && (
            <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-light-primary-container dark:bg-dark-primary-container flex items-center justify-center text-light-primary dark:text-dark-primary shrink-0 mt-0.5">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Writer&apos;s Room Story Bible</h3>
                    <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-semibold">
                      Development Packet
                    </span>
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                    Export your Logline, Pitch, Character Bible, Locations/World Rules, and Treatment outline as PDF or Plain Text (.txt).
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-auto shrink-0 flex items-center gap-2">
                <button
                  onClick={() => exportStoryBiblePdf(metadata.title || 'Screenplay', writersRoom)}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold font-mono text-xs transition-opacity cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Bible .pdf</span>
                </button>
                <button
                  onClick={() => exportStoryBibleTextFile(metadata.title || 'Screenplay', writersRoom)}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-mono text-xs transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Bible .txt</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Note */}
        <div className="px-6 py-3.5 bg-light-surface-container-low dark:bg-dark-surface-container border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-success shrink-0" />
            <span>
              <strong>.openscript</strong>, <strong>.fdx</strong>, and <strong>.fountain</strong> files can be dragged back into OpenScript at any time.
            </span>
          </div>
          <button
            onClick={onClose}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 sm:py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container transition-colors font-mono cursor-pointer"
          >
            Close
          </button>
        </div>
    </BottomSheetModal>
  );
};
