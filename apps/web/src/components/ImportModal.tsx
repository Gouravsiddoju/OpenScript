import React, { useState, useRef } from 'react';
import {
  Upload,
  FileCode,
  FileText,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  X,
  ArrowRight,
  Sparkles,
  Info,
  Loader2,
} from 'lucide-react';
import { importScreenplayFile, ImportedScreenplayResult, parseScrivenerFolderEntries, FileEntry } from '../utils/importer';
import JSZip from 'jszip';

export interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportScreenplay: (result: ImportedScreenplayResult) => void;
  droppedFile?: File | null;
  droppedFolderEntry?: any;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  onClose,
  onImportScreenplay,
  droppedFile,
  droppedFolderEntry,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<ImportedScreenplayResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFolderEntry = async (dirEntry: any) => {
    try {
      setIsLoading(true);
      setError(null);

      const readEntriesBatch = (reader: any): Promise<any[]> => {
        return new Promise((res, rej) => reader.readEntries(res, rej));
      };

      const fileEntries: FileEntry[] = [];
      const traverse = async (entry: any, currentPath: string): Promise<void> => {
        if (entry.isFile) {
          const f: File = await new Promise((res, rej) => entry.file(res, rej));
          fileEntries.push({ path: currentPath + entry.name, file: f });
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          let batch: any[];
          do {
            batch = await readEntriesBatch(reader);
            for (const child of batch) {
              await traverse(child, `${currentPath}${entry.name}/`);
            }
          } while (batch.length > 0);
        }
      };

      const topReader = dirEntry.createReader();
      let topBatch: any[];
      do {
        topBatch = await readEntriesBatch(topReader);
        for (const entry of topBatch) {
          await traverse(entry, '');
        }
      } while (topBatch.length > 0);

      const result = await parseScrivenerFolderEntries(fileEntries, dirEntry.name);
      setPreviewResult(result);
    } catch (err: any) {
      setError(err?.message || 'Failed to process dropped Scrivener folder.');
      setPreviewResult(null);
    } finally {
      setIsLoading(false);
    }
  };

  // Automatically process droppedFile or droppedFolderEntry if supplied
  React.useEffect(() => {
    if (droppedFile) {
      processFile(droppedFile);
    } else if (droppedFolderEntry) {
      processFolderEntry(droppedFolderEntry);
    }
  }, [droppedFile, droppedFolderEntry]);

  if (!isOpen) return null;

  const resetModalState = () => {
    setPreviewResult(null);
    setError(null);
    setIsLoading(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCloseModal = () => {
    resetModalState();
    onClose();
  };

  const processFile = async (file: File) => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await importScreenplayFile(file);
      setPreviewResult(result);
    } catch (err: any) {
      setError(err?.message || 'Failed to parse file. Please verify it is a valid screenplay file.');
      setPreviewResult(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input value so re-selecting the exact same file fires onChange
    e.target.value = '';
    if (file) {
      processFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    // Check for directory items
    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const firstEntry = items[0].webkitGetAsEntry?.();
      if (firstEntry && firstEntry.isDirectory) {
        await processFolderEntry(firstEntry);
        return;
      }
    }

    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleConfirmImport = () => {
    if (previewResult) {
      onImportScreenplay(previewResult);
      handleCloseModal();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 dark:bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div 
        className="w-full max-w-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-2xl studio-dialog-shadow flex flex-col max-h-[90vh] overflow-hidden text-light-on-surface dark:text-dark-on-surface"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-light-primary-container dark:bg-dark-primary-container flex items-center justify-center text-light-primary dark:text-dark-primary">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
                Import Existing Screenplay Project
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                Load scripts from PDF, Final Draft, Scrivener, Highland, Fountain, RTF, or Celtx
              </p>
            </div>
          </div>
          <button
            onClick={handleCloseModal}
            className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          
          <input
            ref={fileInputRef}
            type="file"
            accept=".fdx,.fountain,.spmd,.scrivx,.scriv,.zip,.rtf,.html,.htm,.txt,.json,.openscript,.pdf,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* Drag & Drop Zone / Loading / Preview */}
          {isLoading ? (
            <div
              role="status"
              aria-live="polite"
              className="border-2 border-dashed border-light-primary/40 dark:border-dark-primary/40 rounded-2xl p-8 flex flex-col items-center justify-center text-center bg-light-surface-container-low dark:bg-dark-surface-container"
            >
              <div className="w-12 h-12 rounded-2xl bg-light-primary-container dark:bg-dark-primary-container flex items-center justify-center text-light-primary dark:text-dark-primary mb-3">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
              <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface mb-1">
                Parsing screenplay file...
              </h3>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-sm">
                Extracting scenes, dialogue blocks, and title page metadata.
              </p>
            </div>
          ) : !previewResult ? (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-light-primary dark:border-dark-primary bg-light-primary-container/50 dark:bg-dark-primary-container/50 scale-[0.99]'
                  : 'border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary/60 dark:hover:border-dark-primary/60 bg-light-surface-container-low/60 dark:bg-dark-surface-container'
              }`}
            >
              <div className="w-12 h-12 rounded-2xl bg-light-primary-container dark:bg-dark-primary-container flex items-center justify-center text-light-primary dark:text-dark-primary mb-3">
                <Upload className="w-6 h-6" />
              </div>

              <h3 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface mb-1">
                Drag &amp; drop your screenplay file or folder here
              </h3>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-sm mb-4">
                or click to browse. Drop .pdf, .scriv folder, .zip, .fdx, .fountain, or .rtf files.
              </p>

              <button
                type="button"
                className="px-4 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant text-xs font-mono font-semibold rounded-xl transition-colors shadow-sm"
              >
                Browse Files
              </button>
            </div>
          ) : (
            /* Parsed File Preview Card */
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-primary/40 dark:border-dark-primary/40 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-success animate-pulse"></span>
                    <span className="text-xs font-mono font-bold text-success uppercase tracking-wider">
                      Ready to Import
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary text-[11px] font-mono font-bold">
                    {previewResult.sourceApp}
                  </span>
                </div>

                <div className="border-t border-light-outline-variant dark:border-dark-outline-variant pt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-[11px] block font-mono">Title</span>
                    <span className="font-bold text-light-on-surface dark:text-dark-on-surface font-screenplay truncate block">
                      {previewResult.title || 'Untitled Script'}
                    </span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-[11px] block font-mono">Author</span>
                    <span className="font-semibold text-light-on-surface dark:text-dark-on-surface truncate block">
                      {previewResult.author || 'Author'}
                    </span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-[11px] block font-mono">Scenes Detected</span>
                    <span className="font-bold text-light-primary dark:text-dark-primary font-mono">
                      {previewResult.sceneCount} {previewResult.sceneCount === 1 ? 'Scene' : 'Scenes'}
                    </span>
                  </div>
                  <div>
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant text-[11px] block font-mono">Word Count</span>
                    <span className="font-semibold text-light-on-surface dark:text-dark-on-surface font-mono">
                      ~{previewResult.wordCount} words
                    </span>
                  </div>
                </div>

                {/* Warnings Banner if present */}
                {previewResult.warnings && previewResult.warnings.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning space-y-1.5">
                    {previewResult.warnings.map((w, idx) => (
                      <div key={idx} className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Script Snippet Preview */}
                <div className="pt-2">
                  <span className="text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider block mb-1">
                    First Scene Content Preview:
                  </span>
                  <div className="p-3 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant max-h-36 overflow-y-auto font-mono text-[11px] leading-relaxed text-light-on-surface dark:text-dark-on-surface whitespace-pre-wrap">
                    {previewResult.fountainText.slice(0, 350)}...
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetModalState}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant transition-colors cursor-pointer"
                >
                  Choose Different File
                </button>

                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className="flex items-center gap-1.5 px-4 py-2 bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-mono font-semibold rounded-xl shadow-sm transition-opacity cursor-pointer"
                >
                  <span>Load into OpenScript</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Supported Apps Matrix */}
          <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant space-y-2.5">
            <span className="text-[11px] font-mono font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider block">
              Supported Formats (Dissected into Screenplay Blocks):
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 text-xs font-mono">
              {[
                { label: 'PDF Script', ext: '.pdf' },
                { label: 'Final Draft', ext: '.fdx' },
                { label: 'Scrivener', ext: '.scriv, .zip, .rtf' },
                { label: 'Highland / Duet', ext: '.fountain, .spmd' },
                { label: 'Plain Text', ext: '.txt' },
                { label: 'Celtx / Web', ext: '.html' },
                { label: 'OpenScript', ext: '.openscript, .json' },
              ].map((item) => (
                <div key={item.label} className="p-2 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                  <span className="text-light-on-surface dark:text-dark-on-surface block text-[11px] font-semibold">{item.label}</span>
                  <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">{item.ext}</span>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant italic pt-1">
              * Note: Screenplays can be imported from vector PDF files, Scrivener (<code className="font-mono">.scriv</code> folders or <code className="font-mono">.zip</code>), Final Draft (<code className="font-mono">.fdx</code>), Fountain, and RTF.
            </p>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container flex justify-end">
          <button
            onClick={handleCloseModal}
            className="px-4 py-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-high hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-xs font-mono rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
