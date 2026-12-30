import React, { useEffect, useRef, useState } from 'react';
import { ScreenplayBlock } from '@openscript/screenplay-schema';
import { ScreenplayEditor } from './ScreenplayEditor';
import { editorJsonToWorkingBlocks, workingBlocksKey, workingCopyHtml } from '../utils/workingCopyEditor';
import { TitlePageMetadata } from './TitlePageModal';

interface Props {
  documentId: string;
  user: { id: string; displayName: string; color?: string };
  authHeaders: (extra?: Record<string, string>) => Record<string, string>;
  metadata: TitlePageMetadata;
  zoomHost?: HTMLDivElement | null;
}

export function CollaboratorWorkingCopy({ documentId, user, authHeaders, metadata, zoomHost }: Props) {
  const headers = useRef(authHeaders);
  headers.current = authHeaders;
  const version = useRef(1);
  const blocks = useRef<ScreenplayBlock[]>([]);
  const pending = useRef<ScreenplayBlock[] | null>(null);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [initialHtml, setInitialHtml] = useState('');
  const [mainHtml, setMainHtml] = useState<string | null>(null);
  const [status, setStatus] = useState('Loading working copy…');
  const [ready, setReady] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [recovery, setRecovery] = useState<ScreenplayBlock[] | null>(null);
  const backupKey = `openscript_working_copy_${user.id}_${documentId}`;

  const save = async (keepaliveOnUnload = false) => {
    if (saving.current || !pending.current) return;
    const content = pending.current;
    pending.current = null;
    saving.current = true;
    setStatus('Saving…');
    try {
      const payload = JSON.stringify({ expectedVersion: version.current, content });
      const res = await fetch(`/api/v1/documents/${documentId}/working-copy`, {
        method: 'PUT',
        headers: headers.current({ 'Content-Type': 'application/json' }),
        body: payload,
        ...(keepaliveOnUnload && payload.length < 60_000 ? { keepalive: true } : {}),
      });
      if (!res.ok) throw new Error(res.status === 409 ? 'conflict' : 'offline');
      const data = await res.json();
      version.current = data.copy.version;
      if (!pending.current) {
        localStorage.removeItem(backupKey);
        setStatus('Saved · ready for owner to review');
      } else {
        localStorage.setItem(backupKey, JSON.stringify({ version: version.current, content: pending.current }));
      }
    } catch (error) {
      if (!pending.current) pending.current = content;
      if ((error as Error).message === 'conflict') {
        setConflict(true);
        setStatus('Copy changed elsewhere. Reload before saving. Your local changes are preserved.');
      } else setStatus('Not synced · local copy preserved. Retry to save.');
      return;
    } finally { saving.current = false; }
    if (pending.current) void save();
  };

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/documents/${documentId}/working-copy/open`, { method: 'POST', headers: headers.current() })
      .then(async (res) => { if (!res.ok) throw new Error(); return res.json(); })
      .then(({ copy }) => {
        if (cancelled) return;
        version.current = copy.version;
        blocks.current = copy.content;
        let backup: { version: number; content: ScreenplayBlock[] } | null = null;
        try { backup = JSON.parse(localStorage.getItem(backupKey) || 'null'); } catch { /* ignore invalid backup */ }
        if (backup && Array.isArray(backup.content)) {
          if (backup.version === copy.version) {
            blocks.current = backup.content;
            pending.current = backup.content;
          } else setRecovery(backup.content);
        }
        setInitialHtml(workingCopyHtml(blocks.current));
        setReady(true);
        setStatus(pending.current ? 'Recovered local changes' : 'Working copy ready');
        if (pending.current) timer.current = setTimeout(() => void save(), 800);
      })
      .catch(() => { if (!cancelled) setStatus('Could not open working copy. Reload to retry.'); });
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
      if (pending.current) void save(true);
    };
  }, [documentId, user.id]);

  const onUpdate = (_html: string, json: any) => {
    if (!ready || mainHtml !== null) return;
    const next = editorJsonToWorkingBlocks(json, blocks.current);
    if (workingBlocksKey(next) === workingBlocksKey(blocks.current)) return;
    blocks.current = next;
    pending.current = next;
    try { localStorage.setItem(backupKey, JSON.stringify({ version: version.current, content: next })); } catch { /* storage may be unavailable */ }
    setStatus('Unsaved changes');
    if (timer.current) clearTimeout(timer.current);
    if (!conflict) timer.current = setTimeout(() => void save(), 800);
  };

  const showMain = async () => {
    if (pending.current || saving.current) { setStatus('Save your changes before viewing the owner’s script.'); return; }
    try {
      const res = await fetch(`/api/v1/documents/${documentId}`, { headers: headers.current() });
      if (!res.ok) throw new Error();
      const { document } = await res.json();
      setInitialHtml(workingCopyHtml(blocks.current));
      setMainHtml(workingCopyHtml(document.contentJson?.content || []));
    } catch { setStatus('Could not load the main script.'); }
  };

  return (
    <div className="flex flex-col items-center w-full min-h-0 flex-1">
      <div
        data-testid="working-copy-status-bar"
        className="no-print w-full max-w-[8.5in] mt-1 sm:mt-6 mb-3 px-2.5 sm:px-4 py-2 rounded-xl bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 border border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm shadow-sm shrink-0"
      >
        <div
          role="group"
          aria-label="Script copy selector"
          className="inline-flex items-center rounded-lg bg-light-surface-container dark:bg-dark-surface-container p-0.5 border border-light-outline-variant dark:border-dark-outline-variant"
        >
          <button
            type="button"
            aria-pressed={mainHtml === null}
            onClick={() => setMainHtml(null)}
            className={`min-h-[34px] px-3 rounded-md font-label text-label-sm transition-colors ${
              mainHtml === null
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            My copy
          </button>
          <button
            type="button"
            aria-pressed={mainHtml !== null}
            onClick={() => mainHtml === null && void showMain()}
            className={`min-h-[34px] px-3 rounded-md font-label text-label-sm transition-colors ${
              mainHtml !== null
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }`}
          >
            Owner’s script
          </button>
        </div>
        <span role="status" className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">{status}</span>
        {ready && status.startsWith('Not synced') && <button type="button" className="min-h-[34px] px-2 text-xs underline" onClick={() => void save()}>Retry</button>}
        {conflict && <button type="button" className="min-h-[34px] px-2 text-xs underline" onClick={() => window.location.reload()}>Reload</button>}
        {recovery && <button type="button" className="min-h-[34px] px-2 text-xs underline" onClick={() => {
          blocks.current = recovery; pending.current = recovery;
          localStorage.setItem(backupKey, JSON.stringify({ version: version.current, content: recovery }));
          setInitialHtml(workingCopyHtml(recovery)); setRecovery(null); setMainHtml(null);
          setStatus('Recovered local changes'); timer.current = setTimeout(() => void save(), 800);
        }}>Restore backup</button>}
      </div>
      {ready && <ScreenplayEditor key={`${documentId}-${mainHtml === null ? 'copy' : 'main'}-${initialHtml.length}`}
        zoomHost={zoomHost} documentId={documentId} initialContent={mainHtml ?? initialHtml}
        currentUser={user} currentUserRole="co-writer" isWorkingCopy forceReadOnly={mainHtml !== null}
        metadata={metadata} onUpdate={onUpdate} />}
    </div>
  );
}
