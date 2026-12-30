import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  LockOpen,
  Megaphone,
  Plus,
  Rocket,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AdminEmailLog,
  AdminRateLimitEntry,
  DEFAULT_SYSTEM_SETTINGS,
  MaintenanceBanner,
  MaintenanceSeverity,
  PlatformRole,
  SystemSettingsMap,
} from '@openscript/screenplay-schema';
import { adminFetch } from '../../utils/adminApi';

export interface AdminOpsTabProps {
  authToken: string;
  actorRole: PlatformRole;
  targetEnv?: string;
  onActionSuccess?: () => void;
  initialSettings?: SystemSettingsMap;
}

export interface KillSwitchDefinition {
  key:
    | 'enable_beat_board'
    | 'enable_writers_room'
    | 'enable_production_reports'
    | 'enable_fountain_source_view'
    | 'enable_cloud_storage_modal'
    | 'enable_production_revisions'
    | 'enable_realtime_collab'
    | 'enable_mcp_pat';
  group: 'workspace' | 'collab';
  label: string;
  desc: string;
  defaultNote: string;
}

export const WORKSPACE_KILL_SWITCHES: KillSwitchDefinition[] = [
  {
    key: 'enable_beat_board',
    group: 'workspace',
    label: 'Beat Board',
    desc: 'Visual outlining & story beat cards in the left workspace rail.',
    defaultNote: 'Default: ON',
  },
  {
    key: 'enable_writers_room',
    group: 'workspace',
    label: "Writers' Room",
    desc: 'Logline, synopsis, and pitch/room sidebar mode.',
    defaultNote: 'Default: ON',
  },
  {
    key: 'enable_production_reports',
    group: 'workspace',
    label: 'Production Reports',
    desc: 'Pre-production scene, cast, and location breakdown reports.',
    defaultNote: 'Default: OFF',
  },
  {
    key: 'enable_fountain_source_view',
    group: 'workspace',
    label: 'Fountain Source View',
    desc: 'Raw Fountain markup tab (Import/Export .fountain remains available).',
    defaultNote: 'Default: OFF',
  },
  {
    key: 'enable_cloud_storage_modal',
    group: 'workspace',
    label: 'Cloud Backups Modal',
    desc: 'Manual cloud storage/backup modal in the Export split menu.',
    defaultNote: 'Default: OFF',
  },
  {
    key: 'enable_production_revisions',
    group: 'workspace',
    label: 'Production Revisions & * Marks',
    desc: 'Revision color sequence, * margin marks on paper, Track Revisions *, and Lock Script.',
    defaultNote: 'Default: OFF',
  },
  {
    key: 'enable_realtime_collab',
    group: 'collab',
    label: 'Realtime Collaboration',
    desc: 'Emergency kill switch for live Yjs multiplayer editing and Share invites.',
    defaultNote: 'Default: ON',
  },
  {
    key: 'enable_mcp_pat',
    group: 'collab',
    label: 'AI MCP & PAT Access',
    desc: 'Global kill switch for Personal Access Tokens and external AI MCP connections (/mcp).',
    defaultNote: 'Default: ON',
  },
];

export const AdminOpsTab: React.FC<AdminOpsTabProps> = ({
  authToken,
  actorRole,
  targetEnv,
  onActionSuccess,
  initialSettings,
}) => {
  const [settings, setSettings] = useState<SystemSettingsMap>(initialSettings ?? DEFAULT_SYSTEM_SETTINGS);
  const [freeProjectLimitDraft, setFreeProjectLimitDraft] = useState<string>(
    String((initialSettings ?? DEFAULT_SYSTEM_SETTINGS).free_project_limit ?? DEFAULT_SYSTEM_SETTINGS.free_project_limit)
  );
  const [bannerDraft, setBannerDraft] = useState<MaintenanceBanner>(
    (initialSettings ?? DEFAULT_SYSTEM_SETTINGS).maintenance_banner
  );
  const [emailHealth, setEmailHealth] = useState<{ resendConfigured: boolean; brevoConfigured: boolean; smtpConfigured: boolean; sender: string } | null>(null);
  const [emailLogs, setEmailLogs] = useState<AdminEmailLog[]>([]);
  const [rateLimits, setRateLimits] = useState<AdminRateLimitEntry[]>([]);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [earlyAccessInput, setEarlyAccessInput] = useState('');
  const [releaseStatus, setReleaseStatus] = useState<{
    environment: string;
    isProduction: boolean;
    renderHookConfigured: boolean;
    cfPagesHookConfigured: boolean;
    ready: boolean;
    lastDeploy: { timestamp: string; actorEmail: string | null } | null;
  } | null>(null);
  const [betaRequests, setBetaRequests] = useState<Array<{
    id: string;
    name: string;
    email: string;
    note?: string;
    status: 'pending' | 'approved' | 'declined';
    createdAt: string;
  }>>([]);
  const [betaLoadError, setBetaLoadError] = useState<string | null>(null);
  const [confirmDeployProd, setConfirmDeployProd] = useState(false);
  const [broadcastSubject, setBroadcastSubject] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [isLoading, setIsLoading] = useState(!initialSettings);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const canToggleFlags = actorRole === 'admin' || actorRole === 'super_admin';
  const isSuperAdmin = actorRole === 'super_admin';

  const loadBetaRequests = useCallback(async () => {
    try {
      const res = await adminFetch('/api/v1/admin/beta-requests', authToken, targetEnv);
      if (!res.ok) throw new Error('Could not load early access requests.');
      const data = await res.json();
      setBetaRequests(Array.isArray(data.requests) ? data.requests : []);
      setBetaLoadError(null);
    } catch {
      setBetaLoadError('Could not load early access requests. Please refresh.');
    }
  }, [authToken, targetEnv]);

  const loadOpsState = useCallback(async () => {
    setIsLoading(true);
    try {
      await loadBetaRequests();
      const [settingsRes, emailsRes, rlRes, releaseRes] = await Promise.all([
        adminFetch('/api/v1/admin/settings', authToken, targetEnv),
        adminFetch('/api/v1/admin/ops/emails?limit=50', authToken, targetEnv),
        adminFetch('/api/v1/admin/ops/rate-limits', authToken, targetEnv),
        adminFetch('/api/v1/admin/ops/release-status', authToken, targetEnv),
      ]);

      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        if (sData.settings) {
          setSettings(sData.settings);
          setBannerDraft(sData.settings.maintenance_banner);
          setFreeProjectLimitDraft(
            String(sData.settings.free_project_limit ?? DEFAULT_SYSTEM_SETTINGS.free_project_limit)
          );
        }
      }
      if (emailsRes.ok) {
        const eData = await emailsRes.json();
        setEmailHealth(eData.health || null);
        setEmailLogs(Array.isArray(eData.logs) ? eData.logs : []);
      } else {
        setEmailHealth(null);
        setEmailLogs([]);
      }
      if (rlRes.ok) {
        const rData = await rlRes.json();
        setRateLimits(Array.isArray(rData.entries) ? rData.entries : []);
      } else {
        setRateLimits([]);
      }
      if (releaseRes.ok) {
        const relData = await releaseRes.json();
        setReleaseStatus(relData);
      } else {
        setReleaseStatus(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [authToken, targetEnv, loadBetaRequests]);

  useEffect(() => {
    if (initialSettings) return;
    loadOpsState();
  }, [loadOpsState, initialSettings]);

  const updateSetting = async (key: string, value: unknown, reason: string) => {
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await adminFetch(`/api/v1/admin/settings/${key}`, authToken, targetEnv, {
        method: 'PATCH',
        body: JSON.stringify({ value, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || `Failed to update ${key}` });
        return;
      }
      if (data.settings) {
        setSettings(data.settings);
        setBannerDraft(data.settings.maintenance_banner);
        setFreeProjectLimitDraft(
          String(data.settings.free_project_limit ?? DEFAULT_SYSTEM_SETTINGS.free_project_limit)
        );
      }
      setFeedback({ kind: 'ok', text: `Updated runtime setting '${key}'.` });
      onActionSuccess?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSetting('maintenance_banner', bannerDraft, 'Updated studio maintenance notice');
  };

  const handleSaveFreeProjectLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(freeProjectLimitDraft);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
      setFeedback({ kind: 'err', text: 'Free project limit must be an integer between 1 and 1000.' });
      return;
    }
    await updateSetting(
      'free_project_limit',
      parsed,
      `Updated free_project_limit to ${parsed}`
    );
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testEmailTo.trim()) return;
    setBusyKey('email-test');
    setFeedback(null);
    try {
      const res = await adminFetch('/api/v1/admin/ops/emails/test', authToken, targetEnv, {
        method: 'POST',
        body: JSON.stringify({ toEmail: testEmailTo.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Failed to dispatch test email' });
        return;
      }
      setFeedback({
        kind: data.sent ? 'ok' : 'err',
        text: data.sent
          ? `Test email delivered via ${data.provider} to ${testEmailTo.trim()}.`
          : `Test email logged (${data.provider}): ${data.errorMessage || 'transport not configured'}`,
      });
      await loadOpsState();
      onActionSuccess?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlockRateLimit = async (key: string) => {
    setBusyKey(`rl:${key}`);
    setFeedback(null);
    try {
      const res = await adminFetch(`/api/v1/admin/ops/rate-limits/${encodeURIComponent(key)}`, authToken, targetEnv, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Failed to unlock rate limit key' });
        return;
      }
      setFeedback({ kind: 'ok', text: `Unlocked rate-limit key '${key}'.` });
      await loadOpsState();
      onActionSuccess?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddEarlyAccessEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = earlyAccessInput.trim().toLowerCase();
    if (!email) return;
    const currentList = Array.isArray(settings.early_access_emails) ? settings.early_access_emails : [];
    if (currentList.includes(email)) {
      setEarlyAccessInput('');
      return;
    }
    await updateSetting('early_access_emails', [...currentList, email], `Granted early access to ${email}`);
    setEarlyAccessInput('');
  };

  const handleRemoveEarlyAccessEmail = async (email: string) => {
    const currentList = Array.isArray(settings.early_access_emails) ? settings.early_access_emails : [];
    await updateSetting(
      'early_access_emails',
      currentList.filter((item) => item !== email),
      `Revoked early access for ${email}`
    );
  };

  const handleDeployProduction = async () => {
    setBusyKey('deploy-production');
    setFeedback(null);
    try {
      const res = await adminFetch('/api/v1/admin/ops/deploy-production', authToken, targetEnv, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Production deployment trigger failed' });
        return;
      }
      setConfirmDeployProd(false);
      setFeedback({
        kind: 'ok',
        text: `Production release triggered (${new Date(data.timestamp || Date.now()).toLocaleTimeString()}). Render & Cloudflare Pages are building the latest release branch.`,
      });
      await loadOpsState();
      onActionSuccess?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleBroadcast = async (dryRun: boolean) => {
    if (!broadcastSubject.trim() || !broadcastMessage.trim()) return;
    setBusyKey('broadcast');
    setFeedback(null);
    try {
      const res = await adminFetch('/api/v1/admin/ops/broadcast', authToken, targetEnv, {
        method: 'POST',
        body: JSON.stringify({
          subject: broadcastSubject.trim(),
          message: broadcastMessage.trim(),
          dryRun,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Broadcast failed' });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: dryRun
          ? `Dry run ready: ${data.recipientCount} active recipient(s) would receive this broadcast.`
          : `Broadcast dispatched to ${data.recipientCount} active user(s): ${data.sentCount} sent, ${data.failedCount} failed/skipped.`,
      });
      if (!dryRun) {
        setBroadcastSubject('');
        setBroadcastMessage('');
        await loadOpsState();
      }
      onActionSuccess?.();
    } finally {
      setBusyKey(null);
    }
  };

  if (isLoading) {
    return (
      <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 flex items-center justify-center gap-2 text-[13px] text-admin-muted">
        <Loader2 className="w-4 h-4 animate-spin text-admin-ink" />
        <span>Loading operations &amp; runtime flags...</span>
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-[20px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
          Ops &amp; Feature Flags
        </h1>
        <p className="text-[13px] text-admin-muted">
          Instant runtime toggles, maintenance notices, authentication rate limits, and email transport monitoring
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

      {/* Top 2-Col Grid: Runtime Flags + Maintenance Banner Composer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-admin-border pb-3">
            <h2 className="text-[16px] font-semibold text-admin-ink">Runtime Feature Flags</h2>
            <span className="font-mono text-[11px] text-admin-muted">Instant propagation</span>
          </div>

          <div className="flex flex-col divide-y divide-admin-border">
            {[
              {
                key: 'allow_public_signups' as const,
                label: 'Allow Public Signups (off = invite-only)',
                desc: 'Controls self-service writer registration on Studio login.',
              },
              {
                key: 'enable_google_oauth' as const,
                label: 'Enable Google OAuth SSO',
                desc: 'Writer portal Google sign-in (never active on /admin).',
              },
              {
                key: 'enable_ai_copilot' as const,
                label: 'Enable AI Copilot',
                desc: 'Kill-switch for AI scene completion, review, and shot suggestions.',
                superAdminOnly: false,
              },
              {
                key: 'coming_soon_mode' as const,
                label: 'Early Access Waitlist',
                desc: 'New visitors request access. Only approved emails and admins can sign in while enabled.',
                superAdminOnly: true,
              },
            ].map((flag) => {
              const active = Boolean(settings[flag.key]);
              const allowed = flag.superAdminOnly ? isSuperAdmin : canToggleFlags;
              return (
                <div key={flag.key} className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[14px] font-semibold text-admin-ink">{flag.label}</p>
                    <p className="text-[12px] text-admin-muted">{flag.desc}</p>
                  </div>
                  <button
                    type="button"
                    disabled={!allowed || busyKey === flag.key}
                    onClick={() => updateSetting(flag.key, !active, `Toggled ${flag.key} to ${!active}`)}
                    className={`px-3 py-1 rounded-full font-mono text-[11px] border shrink-0 transition-colors disabled:opacity-40 ${
                      active
                        ? 'bg-success-container text-success border-success/25'
                        : 'bg-admin-danger-container text-admin-danger border-admin-danger/25'
                    }`}
                  >
                    {active ? 'ENABLED' : 'DISABLED'}
                  </button>
                </div>
              );
            })}
          </div>
        </article>

        <form
          onSubmit={handleSaveBanner}
          className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between border-b border-admin-border pb-3">
            <h2 className="text-[16px] font-semibold text-admin-ink">Studio Maintenance Banner Composer</h2>
            <span className="px-2 py-0.5 rounded-lg bg-admin-ink text-light-on-primary font-mono text-[11px]">
              SUPER_ADMIN
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-[13px] font-medium text-admin-ink cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={bannerDraft.enabled}
                onChange={(e) => setBannerDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="rounded-lg border-admin-border text-admin-ink focus:ring-admin-ink"
              />
              <span>Visible to all Studio writers</span>
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-admin-muted">Severity</span>
              <select
                disabled={!isSuperAdmin}
                value={bannerDraft.severity}
                onChange={(e) =>
                  setBannerDraft((prev) => ({ ...prev, severity: e.target.value as MaintenanceSeverity }))
                }
                className="px-3 py-1.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[11px] text-admin-ink"
              >
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>

          <textarea
            rows={2}
            disabled={!isSuperAdmin}
            value={bannerDraft.message}
            onChange={(e) => setBannerDraft((prev) => ({ ...prev, message: e.target.value }))}
            placeholder="Scheduled PostgreSQL maintenance notice..."
            className="w-full px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
          />

          {bannerDraft.message && (
            <div
              className={`rounded-lg border px-3.5 py-2 flex items-center gap-2 text-[12px] ${
                bannerDraft.severity === 'critical'
                  ? 'bg-admin-danger-container border-admin-danger/25 text-admin-danger'
                  : bannerDraft.severity === 'warning'
                    ? 'bg-warning-container border-warning/25 text-warning'
                    : 'bg-admin-panel border-admin-border text-admin-ink'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                <strong>Preview:</strong> {bannerDraft.message}
              </span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!isSuperAdmin || busyKey === 'maintenance_banner'}
              className="px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-40 transition-colors"
            >
              Save Maintenance Notice
            </button>
          </div>
        </form>
      </div>

      {/* Workspace & Collab Kill Switches (#226 / S1-A2) */}
      <article
        data-testid="workspace-kill-switches-card"
        className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-admin-border pb-3">
          <div>
            <h2 className="text-[16px] font-semibold text-admin-ink">
              Workspace &amp; Collab Kill Switches
            </h2>
            <p className="text-[12px] text-admin-muted">
              Toggle writer-facing modules and live collaboration via audited runtime flags
            </p>
          </div>
          <span className="font-mono text-[11px] text-admin-muted">
            GET /api/v1/system/flags
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {(
            [
              { id: 'workspace', title: 'Workspace Modules' },
              { id: 'collab', title: 'Collaboration & Safety' },
            ] as const
          ).map((section) => (
            <div key={section.id} className="flex flex-col">
              <div className="text-[11px] font-mono uppercase tracking-wider text-admin-muted pb-2">
                {section.title}
              </div>
              <div className="flex flex-col divide-y divide-admin-border">
                {WORKSPACE_KILL_SWITCHES.filter((f) => f.group === section.id).map((flag) => {
                  const active = Boolean(settings[flag.key]);
                  return (
                    <div key={flag.key} className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-[14px] font-semibold text-admin-ink">{flag.label}</p>
                          <span className="font-mono text-[10px] text-admin-muted">{flag.defaultNote}</span>
                        </div>
                        <p className="text-[12px] text-admin-muted">{flag.desc}</p>
                      </div>
                      <button
                        type="button"
                        data-testid={`kill-switch-${flag.key}`}
                        aria-pressed={active}
                        disabled={!canToggleFlags || busyKey === flag.key}
                        onClick={() => updateSetting(flag.key, !active, `Toggled ${flag.key} to ${!active}`)}
                        className={`px-3 py-1 rounded-full font-mono text-[11px] border shrink-0 transition-colors disabled:opacity-40 ${
                          active
                            ? 'bg-success-container text-success border-success/25'
                            : 'bg-admin-danger-container text-admin-danger border-admin-danger/25'
                        }`}
                      >
                        {active ? 'ENABLED' : 'DISABLED'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </article>

      {/* Freemium Limits & Export Tuning (#230 / S2-A1) */}
      <article
        data-testid="freemium-settings-card"
        className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-admin-border pb-3">
          <div>
            <h2 className="text-[16px] font-semibold text-admin-ink">
              Freemium Limits &amp; Export Tuning
            </h2>
            <p className="text-[12px] text-admin-muted">
              Dynamically tune Free-tier project limits and PDF export watermarking without redeploying
            </p>
          </div>
          <span className="font-mono text-[11px] text-admin-muted">
            GET /api/v1/system/flags
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveFreeProjectLimit} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor="free-project-limit-input" className="text-[14px] font-semibold text-admin-ink">
                Free Project Limit
              </label>
              <span className="font-mono text-[10px] text-admin-muted">Default: 3</span>
            </div>
            <p className="text-[12px] text-admin-muted">
              Maximum active screenplays a Free account can create (1–1000).
            </p>
            <div className="flex items-center gap-2 pt-1">
              <input
                id="free-project-limit-input"
                data-testid="setting-free_project_limit-input"
                type="number"
                min={1}
                max={1000}
                step={1}
                required
                disabled={!canToggleFlags || busyKey === 'free_project_limit'}
                value={freeProjectLimitDraft}
                onChange={(e) => setFreeProjectLimitDraft(e.target.value)}
                className="w-28 px-3 py-1.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink disabled:opacity-40"
              />
              <button
                type="submit"
                data-testid="setting-free_project_limit-save"
                disabled={!canToggleFlags || busyKey === 'free_project_limit'}
                className="px-3.5 py-1.5 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-40 transition-colors"
              >
                Save Limit
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-[14px] font-semibold text-admin-ink">Watermark Free PDF Exports</p>
                <span className="font-mono text-[10px] text-admin-muted">Default: ON</span>
              </div>
              <p className="text-[12px] text-admin-muted">
                Adds a subtle &ldquo;Written in OpenScript&rdquo; footer/watermark to PDF exports on Free accounts.
              </p>
            </div>
            <button
              type="button"
              data-testid="kill-switch-watermark_free_pdf"
              aria-pressed={Boolean(settings.watermark_free_pdf)}
              disabled={!canToggleFlags || busyKey === 'watermark_free_pdf'}
              onClick={() =>
                updateSetting(
                  'watermark_free_pdf',
                  !settings.watermark_free_pdf,
                  `Toggled watermark_free_pdf to ${!settings.watermark_free_pdf}`
                )
              }
              className={`px-3 py-1 rounded-full font-mono text-[11px] border shrink-0 transition-colors disabled:opacity-40 ${
                settings.watermark_free_pdf
                  ? 'bg-success-container text-success border-success/25'
                  : 'bg-admin-danger-container text-admin-danger border-admin-danger/25'
              }`}
            >
              {settings.watermark_free_pdf ? 'ENABLED' : 'DISABLED'}
            </button>
          </div>

          <div className="lg:col-span-2 flex items-center justify-between gap-4 pt-4 border-t border-admin-border">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-[14px] font-semibold text-admin-ink">Enforce Subscription Tier Gates</p>
                <span className="font-mono text-[10px] text-admin-muted">Default: ON</span>
              </div>
              <p className="text-[12px] text-admin-muted">
                Master switch for subscription enforcement (Free project limits, AI quotas, and Studio co-writing / Takes gates). Turn OFF to unlock all features during beta.
              </p>
            </div>
            <button
              type="button"
              data-testid="kill-switch-enable_tier_gates"
              aria-pressed={Boolean(settings.enable_tier_gates)}
              disabled={!canToggleFlags || busyKey === 'enable_tier_gates'}
              onClick={() =>
                updateSetting(
                  'enable_tier_gates',
                  !settings.enable_tier_gates,
                  `Toggled enable_tier_gates to ${!settings.enable_tier_gates}`
                )
              }
              className={`px-3 py-1 rounded-full font-mono text-[11px] border shrink-0 transition-colors disabled:opacity-40 ${
                settings.enable_tier_gates
                  ? 'bg-success-container text-success border-success/25'
                  : 'bg-admin-danger-container text-admin-danger border-admin-danger/25'
              }`}
            >
              {settings.enable_tier_gates ? 'ENABLED' : 'DISABLED'}
            </button>
          </div>
        </div>
      </article>

      {/* Early Access Allowlist + One-Button Production Release Control */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-admin-border pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-warning" />
              <h2 className="text-[16px] font-semibold text-admin-ink">Early Access Allowlist</h2>
            </div>
            <span className="font-mono text-[11px] text-admin-muted">
              {(settings.early_access_emails || []).length} approved
            </span>
          </div>

          <p className="text-[12px] text-admin-muted">
            When <strong>Early Access Waitlist</strong> is enabled, only these emails (plus platform admins) can sign in or register.
          </p>

          <form onSubmit={handleAddEarlyAccessEmail} className="flex gap-2">
            <input
              type="email"
              required
              disabled={!isSuperAdmin}
              value={earlyAccessInput}
              onChange={(e) => setEarlyAccessInput(e.target.value)}
              placeholder="writer@gmail.com"
              className="flex-1 px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
            />
            <button
              type="submit"
              disabled={!isSuperAdmin || busyKey === 'early_access_emails'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-40 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Approve</span>
            </button>
          </form>

          {(settings.early_access_emails || []).length === 0 ? (
            <div className="rounded-lg bg-admin-panel border border-admin-border p-4 text-center text-[12px] text-admin-muted">
              No writer emails added yet. Only platform admins can sign in while Coming Soon Mode is active.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(settings.early_access_emails || []).map((email) => (
                <span
                  key={email}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-admin-panel border border-admin-border font-mono text-[11px] text-admin-ink"
                >
                  <span>{email}</span>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={busyKey === 'early_access_emails'}
                      onClick={() => handleRemoveEarlyAccessEmail(email)}
                      title={`Revoke ${email}`}
                      className="text-admin-muted hover:text-admin-danger transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-admin-border space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] uppercase tracking-wider text-admin-muted">Early access requests</span>
              <button type="button" onClick={loadBetaRequests} className="text-[12px] text-admin-ink underline">Refresh</button>
            </div>
            {betaLoadError && <p role="alert" className="text-[12px] text-admin-danger">{betaLoadError}</p>}
            {!betaLoadError && betaRequests.filter((r) => r.status === 'pending').length === 0 && (
              <p className="text-[12px] text-admin-muted">No pending access requests.</p>
            )}
          </div>
          {betaRequests.filter((r) => r.status === 'pending').length > 0 && (
            <div className="pt-3 border-t border-admin-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] uppercase tracking-wider text-admin-muted">
                  Pending Beta Requests ({betaRequests.filter((r) => r.status === 'pending').length})
                </span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {betaRequests
                  .filter((r) => r.status === 'pending')
                  .map((req) => (
                    <div
                      key={req.id}
                      className="rounded-lg bg-admin-panel border border-admin-border p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-admin-ink truncate">{req.name}</p>
                        <p className="font-mono text-[11px] text-admin-muted truncate">{req.email}</p>
                        {req.note && (
                          <p className="text-[11px] text-admin-muted mt-0.5 line-clamp-2">{req.note}</p>
                        )}
                      </div>
                      {canToggleFlags && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyKey === `beta-${req.id}`}
                            onClick={async () => {
                              setBusyKey(`beta-${req.id}`);
                              try {
                                const res = await adminFetch(`/api/v1/admin/beta-requests/${req.id}/decision`, authToken, targetEnv, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ decision: 'declined' }),
                                });
                                if (res.ok) {
                                  setFeedback({ kind: 'ok', text: `Declined beta request from ${req.email}.` });
                                  await loadOpsState();
                                }
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-md border border-admin-danger/30 bg-admin-danger-container text-admin-danger text-[11px] font-medium disabled:opacity-40"
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `beta-${req.id}`}
                            onClick={async () => {
                              setBusyKey(`beta-${req.id}`);
                              try {
                                const res = await adminFetch(`/api/v1/admin/beta-requests/${req.id}/decision`, authToken, targetEnv, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ decision: 'approved' }),
                                });
                                if (res.ok) {
                                  const data = await res.json();
                                  setFeedback(data.notification?.sent
                                    ? { kind: 'ok', text: `Approved ${req.email} and sent the setup email.` }
                                    : { kind: 'err', text: `Approved ${req.email}, but the email could not be sent. Use Resend email below.` });
                                  await loadOpsState();
                                }
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-md bg-success text-white text-[11px] font-semibold disabled:opacity-40"
                          >
                            Approve
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
          {betaRequests.filter((r) => r.status === 'approved').map((req) => (
            <div key={req.id} className="flex items-center justify-between gap-2 text-[12px] text-admin-muted">
              <span>{req.email} · Approved</span>
              {canToggleFlags && <button type="button" disabled={busyKey === `notify-${req.id}`} className="underline"
                onClick={async () => {
                  setBusyKey(`notify-${req.id}`);
                  try {
                    const res = await adminFetch(`/api/v1/admin/beta-requests/${req.id}/notify`, authToken, targetEnv, { method: 'POST' });
                    const data = await res.json().catch(() => ({}));
                    setFeedback(res.ok && data.notification?.sent
                      ? { kind: 'ok', text: `Setup email sent to ${req.email}.` }
                      : { kind: 'err', text: `Could not send email to ${req.email}. Check email transport settings.` });
                  } catch {
                    setFeedback({ kind: 'err', text: 'Could not send the setup email.' });
                  } finally { setBusyKey(null); }
                }}>Resend email</button>}
            </div>
          ))}
        </article>

        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-admin-border pb-3">
            <div className="flex items-center gap-2">
              <Rocket className="w-4 h-4 text-admin-ink" />
              <h2 className="text-[16px] font-semibold text-admin-ink">Production Release Control</h2>
            </div>
            <span
              className={`px-2 py-0.5 rounded-lg font-mono text-[11px] border ${
                releaseStatus?.isProduction
                  ? 'bg-warning-container text-warning border-warning/25'
                  : 'bg-admin-panel text-admin-muted border-admin-border'
              }`}
            >
              {releaseStatus?.isProduction ? 'PRODUCTION' : `${(releaseStatus?.environment || 'DEV').toUpperCase()} (LOCKED)`}
            </span>
          </div>

          {!releaseStatus?.isProduction ? (
            <div className="rounded-lg bg-admin-panel border border-admin-border p-4 text-[13px] text-admin-muted leading-relaxed">
              One-button Production release is only active inside the <strong>Production Admin Console</strong> (`ADMIN_ENV_NAME=production`). Dev Admin cannot trigger Production deployments.
            </div>
          ) : (
            <>
              <p className="text-[12px] text-admin-muted leading-relaxed">
                With auto-deploy turned off on Render &amp; Cloudflare Pages, merges to <code className="font-mono text-admin-ink">release</code> stay staged until you press deploy below.
              </p>

              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span
                  className={`px-2.5 py-1 rounded-full border ${
                    releaseStatus.renderHookConfigured
                      ? 'bg-success-container text-success border-success/25'
                      : 'bg-admin-danger-container text-admin-danger border-admin-danger/25'
                  }`}
                >
                  Render API Hook: {releaseStatus.renderHookConfigured ? 'READY' : 'MISSING'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full border ${
                    releaseStatus.cfPagesHookConfigured
                      ? 'bg-success-container text-success border-success/25'
                      : 'bg-admin-danger-container text-admin-danger border-admin-danger/25'
                  }`}
                >
                  Cloudflare Pages Hook: {releaseStatus.cfPagesHookConfigured ? 'READY' : 'MISSING'}
                </span>
              </div>

              {releaseStatus.lastDeploy && (
                <div className="text-[12px] text-admin-muted font-mono">
                  Last release: {new Date(releaseStatus.lastDeploy.timestamp).toLocaleString()}
                  {releaseStatus.lastDeploy.actorEmail ? ` by ${releaseStatus.lastDeploy.actorEmail}` : ''}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {!confirmDeployProd ? (
                  <button
                    type="button"
                    disabled={!isSuperAdmin || !releaseStatus.ready || busyKey === 'deploy-production'}
                    onClick={() => setConfirmDeployProd(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-semibold hover:bg-light-primary-container disabled:opacity-40 transition-colors"
                  >
                    <Rocket className="w-4 h-4" />
                    <span>Deploy Release to Production</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirmDeployProd(false)}
                      className="px-3 py-2 rounded-lg bg-admin-panel border border-admin-border text-[12px] font-medium text-admin-ink"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === 'deploy-production'}
                      onClick={handleDeployProduction}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-admin-danger text-white text-[13px] font-semibold hover:opacity-90 disabled:opacity-40 transition-colors"
                    >
                      {busyKey === 'deploy-production' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Confirm Live Production Deploy</span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </article>
      </div>

      {/* Middle Card: Rate Limit Lockouts */}
      <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-hidden">
        <div className="px-5 py-3.5 bg-admin-panel border-b border-admin-border flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-admin-ink">Active Auth Rate-Limit Lockouts</h2>
          <span className="font-mono text-[11px] text-warning">{rateLimits.length} active key(s)</span>
        </div>

        {rateLimits.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-admin-muted">
            No active login or password-reset lockouts right now.
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-admin-border bg-admin-bg">
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Rate-Limit Key</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Failed Attempts</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Status</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Retry Countdown</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {rateLimits.map((rl) => (
                    <tr key={rl.key}>
                      <td className="px-4 py-3 font-mono text-[13px] text-admin-ink">{rl.key}</td>
                      <td className="px-4 py-3 font-mono text-[13px] text-admin-ink tabular-nums">{rl.count}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-mono text-[11px] ${
                            rl.isBlocked
                              ? 'bg-admin-danger-container text-admin-danger'
                              : 'bg-warning-container text-warning'
                          }`}
                        >
                          {rl.isBlocked ? 'LOCKED' : 'TRACKING'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[13px] text-admin-muted tabular-nums">
                        {rl.retryAfterSeconds > 0 ? `${rl.retryAfterSeconds}s` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={busyKey === `rl:${rl.key}`}
                          onClick={() => handleUnlockRateLimit(rl.key)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink hover:bg-light-surface-container-high"
                        >
                          <LockOpen className="w-3 h-3" />
                          <span>Unlock</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-admin-border">
              {rateLimits.map((rl) => (
                <div key={rl.key} className="p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-admin-ink break-all">{rl.key}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[10px] shrink-0 ${
                        rl.isBlocked
                          ? 'bg-admin-danger-container text-admin-danger'
                          : 'bg-warning-container text-warning'
                      }`}
                    >
                      {rl.isBlocked ? 'LOCKED' : 'TRACKING'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-admin-muted tabular-nums">
                      {rl.count} attempts {rl.retryAfterSeconds > 0 ? `· ${rl.retryAfterSeconds}s` : ''}
                    </span>
                    <button
                      type="button"
                      disabled={busyKey === `rl:${rl.key}`}
                      onClick={() => handleUnlockRateLimit(rl.key)}
                      className="px-3 py-1 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink"
                    >
                      Unlock
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Bottom 2-Col Section: Email Transport & Broadcast + Recent Delivery Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <article className="lg:col-span-5 rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-5">
          <div className="flex items-center justify-between border-b border-admin-border pb-3 gap-2 flex-wrap">
            <h2 className="text-[16px] font-semibold text-admin-ink">Email Transport &amp; Broadcast</h2>
            <div className="flex items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                  emailHealth?.resendConfigured ? 'bg-success-container text-success' : 'bg-admin-panel text-admin-muted'
                }`}
              >
                Resend {emailHealth?.resendConfigured ? 'OK' : 'Off'}
              </span>
              <span className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                emailHealth?.brevoConfigured ? 'bg-success-container text-success' : 'bg-admin-panel text-admin-muted'
              }`}>Brevo {emailHealth?.brevoConfigured ? 'OK' : 'Off'}</span>
              <span
                className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                  emailHealth?.smtpConfigured ? 'bg-success-container text-success' : 'bg-admin-panel text-admin-muted'
                }`}
              >
                SMTP {emailHealth?.smtpConfigured ? 'Ready' : 'Off'}
              </span>
            </div>
          </div>

          <form onSubmit={handleSendTestEmail} className="flex flex-col gap-1.5">
            <label className="text-[11px] font-medium text-admin-ink">Send Diagnostic Test Email</label>
            <div className="flex items-center gap-2">
              <input
                type="email"
                required
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="recipient@studio.com"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink"
              />
              <button
                type="submit"
                disabled={busyKey === 'email-test'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-admin-panel border border-admin-border text-[12px] font-medium text-admin-ink hover:bg-light-surface-container-high shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Test</span>
              </button>
            </div>
          </form>

          {isSuperAdmin && (
            <div className="pt-4 border-t border-admin-border flex flex-col gap-3">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-admin-ink">
                <Megaphone className="w-4 h-4 text-admin-accent" />
                <span>Platform Announcement Broadcast</span>
              </div>
              <input
                type="text"
                value={broadcastSubject}
                onChange={(e) => setBroadcastSubject(e.target.value)}
                placeholder="Email subject line..."
                className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink"
              />
              <textarea
                rows={2}
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="Announcement message body..."
                className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busyKey === 'broadcast'}
                  onClick={() => handleBroadcast(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-admin-panel border border-admin-border text-[13px] font-medium text-admin-ink hover:bg-light-surface-container-high"
                >
                  Dry Run
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'broadcast'}
                  onClick={() => handleBroadcast(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container"
                >
                  Send All
                </button>
              </div>
            </div>
          )}
        </article>

        <article className="lg:col-span-7 rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 bg-admin-panel border-b border-admin-border flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-admin-ink">Recent Email Delivery Logs</h2>
            <span className="font-mono text-[11px] text-admin-muted">{emailLogs.length} record(s)</span>
          </div>

          {emailLogs.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-admin-muted">
              No outbound email dispatches recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-admin-border bg-admin-bg">
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Timestamp</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Template</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Recipient</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Provider</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {emailLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-admin-bg">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-admin-muted whitespace-nowrap tabular-nums">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-admin-accent">{log.templateType}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-admin-ink">{log.recipientEmail}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] uppercase text-admin-muted">{log.provider}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[11px] ${
                            log.status === 'sent'
                              ? 'bg-success-container text-success'
                              : log.status === 'skipped'
                                ? 'bg-warning-container text-warning'
                                : 'bg-admin-danger-container text-admin-danger'
                          }`}
                        >
                          {log.status}
                        </span>
                        {log.errorMessage && (
                          <div className="text-[11px] text-admin-muted max-w-[220px] truncate mt-0.5">
                            {log.errorMessage}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      </div>
    </section>
  );
};
