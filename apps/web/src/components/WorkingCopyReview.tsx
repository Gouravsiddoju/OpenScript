import React, { useEffect, useRef, useState } from 'react';
import { ScreenplayBlock } from '@openscript/screenplay-schema';
import { ScreenplayPaperScene } from './ScreenplayPaperScene';

interface Change { id: string; heading: string; structural: boolean }
interface Copy { id: string; authorDisplayName: string; version: number; baseContent: ScreenplayBlock[]; content: ScreenplayBlock[]; changes: Change[] }
interface HistoryEntry { id: string; copyId: string; authorDisplayName: string; changeId: string; reviewedAt: string; restoredAt: string | null; scope: 'scene' | 'script'; before: ScreenplayBlock[]; after: ScreenplayBlock[] }
interface Props {
  open: boolean; documentId: string; authHeaders: (extra?: Record<string, string>) => Record<string, string>;
  onClose: () => void; onMerged: () => void; onGoToScene: (id: string) => void; onLegacyTakes: () => void;
}

function sceneBlocks(blocks: ScreenplayBlock[], id: string): ScreenplayBlock[] {
  if (id === 'script') return blocks;
  const start = blocks.findIndex((b) => b.type === 'sceneHeading' && b.sceneId === id);
  if (start < 0) return [];
  const end = blocks.findIndex((b, i) => i > start && b.type === 'sceneHeading');
  return blocks.slice(start, end < 0 ? undefined : end);
}

export function WorkingCopyReview({ open, documentId, authHeaders, onClose, onMerged, onGoToScene, onLegacyTakes }: Props) {
  const headers = useRef(authHeaders); headers.current = authHeaders;
  const [copies, setCopies] = useState<Copy[]>([]);
  const [main, setMain] = useState<ScreenplayBlock[]>([]);
  const [selection, setSelection] = useState<{ copyId: string; changeId: string } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'suggestions' | 'history'>('suggestions');
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const load = async () => {
    const [list, doc] = await Promise.all([
      fetch(`/api/v1/documents/${documentId}/working-copies`, { headers: headers.current() }),
      fetch(`/api/v1/documents/${documentId}`, { headers: headers.current() }),
    ]);
    if (!list.ok || !doc.ok) throw new Error();
    setCopies((await list.json()).copies || []);
    setMain((await doc.json()).document.contentJson?.content || []);
  };
  const loadHistory = async () => {
    const res = await fetch(`/api/v1/documents/${documentId}/working-copy-history`, { headers: headers.current() });
    if (!res.ok) throw new Error('Could not load change history.');
    setHistory((await res.json()).history || []);
  };
  useEffect(() => {
    if (!open) return;
    setSelection(null); setMessage(''); setTab('suggestions'); setHistoryId(null); setConfirmRestore(false);
    void load().catch(() => setMessage('Could not load suggestions.'));
    const interval = setInterval(() => void load().catch(() => {}), 15000);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => { clearInterval(interval); window.removeEventListener('keydown', key); };
  }, [open, documentId]);
  if (!open) return null;
  const copy = copies.find((c) => c.id === selection?.copyId);
  const change = copy?.changes.find((c) => c.id === selection?.changeId);
  const entry = history.find((h) => h.id === historyId);
  const restore = async () => {
    if (!entry || busy) return;
    setBusy(true); setMessage('');
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/working-copies/${entry.copyId}/history/${entry.id}/restore`, {
        method: 'POST', headers: headers.current(),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Could not restore this version.');
      onMerged(); setConfirmRestore(false); setMessage('Previous version restored.');
      await Promise.all([load(), loadHistory()]);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  };
  const decide = async (decision: 'accepted' | 'rejected') => {
    if (!copy || !change || busy) return;
    setBusy(true); setMessage('');
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/working-copies/${copy.id}/review`, {
        method: 'POST', headers: headers.current({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expectedVersion: copy.version, changeId: change.id, decision }),
      });
      if (!res.ok) { const data = await res.json(); throw new Error(data.error || 'Review failed.'); }
      if (decision === 'accepted') onMerged();
      setSelection(null); setMessage(decision === 'accepted' ? 'Suggestion added to your script.' : 'Suggestion declined.');
      await load();
    } catch (error) { setMessage((error as Error).message || 'Review failed.'); void load().catch(() => {}); }
    finally { setBusy(false); }
  };
  return <div role="dialog" aria-modal="true" aria-label="Review changes" className="no-print fixed inset-0 z-[70] flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
    <header className="flex items-center justify-between gap-3 p-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
      <div><h2 className="text-lg font-semibold">Review changes</h2><p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">Read suggestions and manage your script’s change history.</p></div>
      <button onClick={onClose}>Close</button>
    </header>
    {message && <p role="status" className="px-4 py-2 text-sm">{message}</p>}
    <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
      <aside className="w-full sm:w-56 max-h-[35vh] sm:max-h-none shrink-0 overflow-y-auto p-3 border-b sm:border-b-0 sm:border-r border-light-outline-variant dark:border-dark-outline-variant space-y-3">
        <div className="flex flex-wrap gap-1">
          {(['suggestions', 'history'] as const).map((value) => <button key={value} aria-pressed={tab === value}
            className={`px-3 py-1.5 rounded-full text-xs border border-light-outline-variant dark:border-dark-outline-variant ${tab === value ? 'bg-light-secondary-container dark:bg-dark-secondary-container' : ''}`}
            onClick={() => { setTab(value); setMessage(''); setConfirmRestore(false); if (value === 'history') void loadHistory().catch((e) => setMessage(e.message)); }}>
            {value === 'suggestions' ? 'Suggestions' : 'Change history'}
          </button>)}
        </div>
        {tab === 'history' ? <>
          {!history.length && <p className="text-sm">Accepted suggestions will appear here.</p>}
          {history.map((h) => <button key={h.id} onClick={() => { setHistoryId(h.id); setConfirmRestore(false); setMessage(''); }}
            className={`block w-full text-left text-xs p-2 rounded ${historyId === h.id ? 'bg-light-secondary-container dark:bg-dark-secondary-container' : ''}`}>
            {h.authorDisplayName} · {h.restoredAt ? 'Restored' : 'Added to script'}<br />{new Date(h.reviewedAt).toLocaleString()}
          </button>)}
        </> : <>
        {copies.length === 0 && <p className="text-sm">No suggestions waiting.</p>}
        {copies.map((c) => <section key={c.id}>
          <h3 className="font-semibold text-sm">{c.authorDisplayName}</h3>
          {c.changes.map((ch) => <button key={ch.id} className={`block w-full text-left text-xs p-2 rounded ${selection?.copyId === c.id && selection.changeId === ch.id ? 'bg-light-secondary-container dark:bg-dark-secondary-container' : ''}`}
            onClick={() => setSelection({ copyId: c.id, changeId: ch.id })}>{ch.heading}</button>)}
        </section>)}
        </>}
        <button className="text-xs underline" onClick={onLegacyTakes}>Earlier scene history</button>
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto p-4">
        {tab === 'history' ? (!entry ? <p className="text-sm">Select a change to see its previous version.</p> : <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <strong>{entry.authorDisplayName} · {new Date(entry.reviewedAt).toLocaleString()}</strong>
            {entry.restoredAt ? <span className="text-sm">Restored</span> : confirmRestore ? <>
              <span className="text-sm">Restore the previous version?</span>
              <button disabled={busy} onClick={() => void restore()} className="px-3 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary">Confirm restore</button>
              <button onClick={() => setConfirmRestore(false)}>Cancel</button>
            </> : <button onClick={() => setConfirmRestore(true)} className="px-3 py-1 rounded border">Restore previous version</button>}
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <section><h3 className="text-sm font-semibold mb-2">Before the change</h3><ScreenplayPaperScene blocks={entry.before} /></section>
            <section><h3 className="text-sm font-semibold mb-2">Added version</h3><ScreenplayPaperScene blocks={entry.after} /></section>
          </div>
        </>) : !copy || !change ? <p className="text-sm">Select a suggestion to compare it with your script.</p> : <>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <strong>{change.heading}</strong>
            {!change.structural && sceneBlocks(main, change.id).length > 0 && <button onClick={() => onGoToScene(change.id)}>Go to my scene</button>}
            <button disabled={busy} onClick={() => void decide('accepted')} className="px-3 py-1 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary">Add to my script</button>
            <button disabled={busy} onClick={() => void decide('rejected')} className="px-3 py-1 rounded border">Decline</button>
            <button disabled={busy} onClick={() => setSelection(null)} className="px-3 py-1 rounded border">Decide later</button>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <section><h3 className="text-sm font-semibold mb-2">My script</h3>{sceneBlocks(main, change.id).length
              ? <ScreenplayPaperScene blocks={sceneBlocks(main, change.id)} /> : <p className="text-sm">This scene is not in your script.</p>}</section>
            <section><h3 className="text-sm font-semibold mb-2">{copy.authorDisplayName}’s suggestion</h3>{sceneBlocks(copy.content, change.id).length
              ? <ScreenplayPaperScene blocks={sceneBlocks(copy.content, change.id)} /> : <p className="text-sm">The suggestion removes this scene.</p>}</section>
          </div>
        </>}
      </main>
    </div>
  </div>;
}
