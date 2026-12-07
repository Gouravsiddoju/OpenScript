import React, { useCallback, useEffect, useState } from 'react';
import { FolderKanban, Loader2, Search, Sparkles } from 'lucide-react';
import { AdminProjectSummary, PlatformRole } from '@openscript/screenplay-schema';
import { AdminReasonModal } from './AdminReasonModal';
import { adminFetch } from '../../utils/adminApi';

export interface AdminProjectsTabProps {
  authToken: string;
  actorRole: PlatformRole;
  targetEnv?: string;
  onActionSuccess?: () => void;
}

interface StorageSummary {
  status: { configured: boolean; provider: string; bucket?: string };
  totalObjects: number;
  totalBytes: number;
  trackedProjectPrefixes: number;
  orphanProjectFolders: number;
  orphanObjects: number;
  orphanBytes: number;
}

type ProjectConfirmState =
  | { kind: 'transfer'; project: AdminProjectSummary }
  | { kind: 'delete'; project: AdminProjectSummary }
  | { kind: 'cleanup' }
  | null;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AdminProjectsTab: React.FC<AdminProjectsTabProps> = ({
  authToken,
  actorRole,
  targetEnv,
  onActionSuccess,
}) => {
  const [projects, setProjects] = useState<AdminProjectSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [storageSummary, setStorageSummary] = useState<StorageSummary | null>(null);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmState, setConfirmState] = useState<ProjectConfirmState>(null);

  const canMutate = actorRole === 'admin' || actorRole === 'super_admin';

  const loadProjects = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '100', offset: '0' });
      if (search.trim()) qs.set('q', search.trim());

      const [projRes, storageRes] = await Promise.all([
        adminFetch(`/api/v1/admin/projects?${qs.toString()}`, authToken, targetEnv),
        adminFetch('/api/v1/admin/storage/summary', authToken, targetEnv),
      ]);

      if (projRes.ok) {
        const data = await projRes.json();
        setProjects(Array.isArray(data.projects) ? data.projects : []);
        setTotal(typeof data.total === 'number' ? data.total : 0);
      } else {
        setProjects([]);
        setTotal(0);
      }
      if (storageRes.ok) {
        setStorageSummary(await storageRes.json());
      } else {
        setStorageSummary(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [authToken, search, targetEnv]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const executeConfirmedAction = async (reason: string, extraTarget?: string) => {
    if (!confirmState) return;
    setIsBusy(true);
    setFeedback(null);

    try {
      if (confirmState.kind === 'transfer') {
        const res = await adminFetch(`/api/v1/admin/projects/${confirmState.project.id}/transfer-owner`, authToken, targetEnv, {
          method: 'POST',
          body: JSON.stringify({ newOwnerEmail: extraTarget, reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Ownership transfer failed.' });
          return;
        }
        setFeedback({
          kind: 'ok',
          text: `Transferred "${confirmState.project.name}" to ${data.newOwner?.email || extraTarget}.`,
        });
      } else if (confirmState.kind === 'delete') {
        const res = await adminFetch(`/api/v1/admin/projects/${confirmState.project.id}`, authToken, targetEnv, {
          method: 'DELETE',
          body: JSON.stringify({ reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Failed to delete project.' });
          return;
        }
        setFeedback({ kind: 'ok', text: `Deleted project "${confirmState.project.name}".` });
      } else if (confirmState.kind === 'cleanup') {
        const res = await adminFetch('/api/v1/admin/storage/cleanup-orphans', authToken, targetEnv, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Orphan cleanup failed.' });
          return;
        }
        setFeedback({
          kind: 'ok',
          text: `Removed ${data.deletedObjects || 0} orphan objects (${formatBytes(data.freedBytes || 0)} freed).`,
        });
      }

      setConfirmState(null);
      await loadProjects();
      onActionSuccess?.();
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-5">
      <div>
        <h1 className="text-[20px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
          Projects &amp; Storage
        </h1>
        <p className="text-[13px] text-admin-muted">
          Metadata-only catalog ({total} project{total === 1 ? '' : 's'}) — Fountain &amp; Yjs bodies never queried
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-[13px] ${
            feedback.kind === 'ok'
              ? 'border-success/25 bg-success-container text-success'
              : 'border-admin-danger/25 bg-admin-danger-container text-admin-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Backup Storage Footprint Card */}
      <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-admin-muted uppercase">Storage Provider</span>
            <span className="px-2.5 py-1 rounded-lg bg-admin-ink text-light-on-primary font-mono text-[11px] uppercase w-fit">
              {storageSummary?.status?.provider || 'local'}
            </span>
          </div>
          <div className="hidden sm:block h-10 w-px bg-admin-border" />
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-admin-muted">Total Objects</span>
            <span className="font-mono text-[20px] font-semibold text-admin-ink tabular-nums">
              {storageSummary?.totalObjects ?? 0}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-admin-muted">Total Footprint</span>
            <span className="font-mono text-[20px] font-semibold text-admin-ink tabular-nums">
              {formatBytes(storageSummary?.totalBytes ?? 0)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-admin-muted">Tracked Prefixes</span>
            <span className="font-mono text-[20px] font-semibold text-admin-ink tabular-nums">
              {storageSummary?.trackedProjectPrefixes ?? 0}
            </span>
          </div>
          <div className="rounded-lg bg-warning-container border border-warning/25 px-3.5 py-2 flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-warning">Orphaned Backups</span>
            <span className="font-mono text-[13px] font-semibold text-warning tabular-nums">
              {storageSummary?.orphanObjects ?? 0} obj · {formatBytes(storageSummary?.orphanBytes ?? 0)}
            </span>
          </div>
        </div>

        {canMutate && (
          <button
            type="button"
            disabled={isBusy || (storageSummary?.orphanObjects ?? 0) === 0}
            onClick={() => setConfirmState({ kind: 'cleanup' })}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-40 transition-colors shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            <span>Clean Orphan Backups</span>
          </button>
        )}
      </div>

      {/* Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="relative w-full sm:w-96">
          <Search className="w-4 h-4 text-admin-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search project title, UUID, or owner email..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[13px] text-admin-ink placeholder:text-admin-muted focus:outline-none focus:ring-2 focus:ring-admin-ink"
          />
        </div>
        <span className="font-mono text-[11px] text-admin-muted">
          Metadata-only index · Screenplay bodies excluded
        </span>
      </div>

      {isLoading ? (
        <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 flex items-center justify-center gap-2 text-[13px] text-admin-muted">
          <Loader2 className="w-4 h-4 animate-spin text-admin-ink" />
          <span>Loading projects metadata...</span>
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 text-center text-[13px] text-admin-muted">
          <FolderKanban className="w-5 h-5 mx-auto mb-2 opacity-60" />
          No projects matched your search.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-admin-border bg-admin-panel">
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Project Title &amp; UUID</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Owner</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Collab / Docs / Revs</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Backup Footprint</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Last Updated</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border">
                {projects.map((p) => (
                  <tr key={p.id} className="hover:bg-admin-bg transition-colors">
                    <td className="px-4 py-3.5">
                      <p className="text-[14px] font-semibold text-admin-ink">{p.name}</p>
                      <p className="font-mono text-[11px] text-admin-muted">{p.id}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-[13px] text-admin-ink">{p.ownerDisplayName || 'Unknown'}</p>
                      <p className="font-mono text-[11px] text-admin-muted">{p.ownerEmail || p.ownerId}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-admin-ink tabular-nums">
                      {p.collaboratorCount} / {p.documentCount} / {p.revisionCount}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-admin-ink tabular-nums">
                      {p.backupObjectCount} obj · {formatBytes(p.backupTotalBytes)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-[11px] text-admin-muted whitespace-nowrap tabular-nums">
                      {new Date(p.updatedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {canMutate ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmState({ kind: 'transfer', project: p })}
                            className="px-2.5 py-1 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink hover:bg-light-surface-container-high"
                          >
                            Transfer Ownership
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmState({ kind: 'delete', project: p })}
                            className="px-2.5 py-1 rounded-lg bg-admin-danger-container text-[11px] font-medium text-admin-danger"
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <span className="font-mono text-[11px] text-admin-muted">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden flex flex-col gap-3">
            {projects.map((p) => (
              <article
                key={p.id}
                className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 flex flex-col gap-2.5"
              >
                <div>
                  <p className="text-[14px] font-semibold text-admin-ink">{p.name}</p>
                  <p className="font-mono text-[11px] text-admin-muted truncate">{p.id}</p>
                </div>
                <p className="font-mono text-[11px] text-admin-ink truncate">
                  Owner: {p.ownerEmail || p.ownerId}
                </p>
                <div className="flex items-center justify-between font-mono text-[11px] text-admin-muted tabular-nums">
                  <span>
                    {p.collaboratorCount} collab · {p.documentCount} docs · {p.revisionCount} rev
                  </span>
                  <span>{formatBytes(p.backupTotalBytes)}</span>
                </div>
                {canMutate && (
                  <div className="pt-2 border-t border-admin-border grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmState({ kind: 'transfer', project: p })}
                      className="py-1.5 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink"
                    >
                      Transfer Owner
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmState({ kind: 'delete', project: p })}
                      className="py-1.5 rounded-lg bg-admin-danger-container text-[11px] font-medium text-admin-danger"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      {confirmState && (
        <AdminReasonModal
          isOpen={true}
          title={
            confirmState.kind === 'transfer'
              ? `Transfer "${confirmState.project.name}"`
              : confirmState.kind === 'delete'
                ? `Delete "${confirmState.project.name}"`
                : 'Clean Orphaned Backups'
          }
          description={
            confirmState.kind === 'transfer'
              ? 'Reassign project ownership and owner membership to another registered user.'
              : confirmState.kind === 'delete'
                ? `Permanently delete project ${confirmState.project.id} and its associated records.`
                : `Delete ${storageSummary?.orphanObjects || 0} orphaned backup object(s) (${formatBytes(
                    storageSummary?.orphanBytes || 0
                  )}).`
          }
          confirmLabel={
            confirmState.kind === 'transfer'
              ? 'Transfer Ownership'
              : confirmState.kind === 'delete'
                ? 'Delete Project'
                : 'Run Cleanup'
          }
          confirmTone={confirmState.kind === 'delete' ? 'danger' : 'primary'}
          defaultReason={
            confirmState.kind === 'transfer'
              ? 'Producer ownership handoff'
              : confirmState.kind === 'delete'
                ? 'Spam or orphaned test project removal'
                : 'Scheduled orphan backup storage cleanup'
          }
          showTargetInput={confirmState.kind === 'transfer'}
          targetInputLabel="Target New Owner Email"
          targetInputPlaceholder="producer@studio.com"
          isBusy={isBusy}
          onCancel={() => setConfirmState(null)}
          onConfirm={executeConfirmedAction}
        />
      )}
    </section>
  );
};
