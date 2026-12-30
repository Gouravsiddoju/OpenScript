import React from 'react';
import { BottomSheetModal } from './BottomSheetModal';
import { X, Printer, FileCode, FileText, Download, Globe, Layers } from 'lucide-react';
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
  freePdfWatermarkText?: string;
}

const formatBtnClass =
  'min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface text-xs font-medium transition-colors cursor-pointer';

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
  writersRoom,
  freePdfWatermarkText,
}) => {
  if (!isOpen) return null;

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
    onClose();
  };

  const handleDownloadPdf = (actOverride?: string | null) => {
    exportScreenplayPdf({
      blocks,
      metadata,
      showWatermark: metadata.showWatermark,
      watermarkText: metadata.watermarkText,
      footerWatermarkText: freePdfWatermarkText,
      selectedActId: actOverride !== undefined ? actOverride : selectedActId,
      sceneFolderMap,
      writersRoom,
    });
    onClose();
  };

  const handlePrintPdf = () => {
    onClose();
    setTimeout(() => {
      onTriggerPdfPrint();
    }, 150);
  };

  return (
    <BottomSheetModal centered onClose={onClose} sheetClassName="max-w-sm">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
        <h2 className="text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Export</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          title="Close"
          aria-label="Close export modal"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Format Buttons */}
      <div className="p-4 space-y-2.5">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleDownloadPdf()}
            className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold text-xs shadow-sm transition-opacity cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className={formatBtnClass}
            title="Print"
          >
            <Printer className="w-4 h-4" />
            <span>Print</span>
          </button>
        </div>

        {selectedActId && (
          <button
            type="button"
            onClick={() => handleDownloadPdf(null)}
            className={`w-full ${formatBtnClass}`}
          >
            <Download className="w-4 h-4" />
            <span>PDF (All Acts)</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              exportFinalDraftFdx({ blocks, metadata });
              onClose();
            }}
            className={formatBtnClass}
          >
            <FileCode className="w-4 h-4" />
            <span>Final Draft (.fdx)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              exportFountainFile({ blocks, metadata });
              onClose();
            }}
            className={formatBtnClass}
          >
            <FileText className="w-4 h-4" />
            <span>Fountain (.fountain)</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportOpenScript('openscript')}
            className={formatBtnClass}
          >
            <Layers className="w-4 h-4" />
            <span>OpenScript</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportOpenScript('json')}
            className={formatBtnClass}
          >
            <FileCode className="w-4 h-4" />
            <span>JSON (.json)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              exportHtmlFile({ blocks, metadata });
              onClose();
            }}
            className={`col-span-2 ${formatBtnClass}`}
          >
            <Globe className="w-4 h-4" />
            <span>HTML (.html)</span>
          </button>
        </div>

        {writersRoom && (
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
            <button
              type="button"
              onClick={() => {
                exportStoryBiblePdf(metadata.title || 'Screenplay', writersRoom);
                onClose();
              }}
              className={formatBtnClass}
            >
              <Download className="w-4 h-4" />
              <span>Bible (.pdf)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportStoryBibleTextFile(metadata.title || 'Screenplay', writersRoom);
                onClose();
              }}
              className={formatBtnClass}
            >
              <FileText className="w-4 h-4" />
              <span>Bible (.txt)</span>
            </button>
          </div>
        )}
      </div>
    </BottomSheetModal>
  );
};
