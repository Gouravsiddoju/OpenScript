import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import {
  AdminAuditLog,
  AdminOverview,
  AdminTargetDescriptor,
  AdminTargetsResponse,
  DEFAULT_SYSTEM_SETTINGS,
  PlatformRole,
  SystemSettingsMap,
} from '@openscript/screenplay-schema';
import { formatAdminUptime } from '../../utils/adminRouting';
import {
  adminFetch,
  clearStoredAdminSession,
  getStoredAdminTarget,
  setStoredAdminSession,
} from '../../utils/adminApi';
import { AdminNibLogo } from './AdminNibLogo';
import { AdminUsersTab } from './AdminUsersTab';
import { AdminProjectsTab } from './AdminProjectsTab';
import { AdminOpsTab } from './AdminOpsTab';
import { AdminBillingTab } from './AdminBillingTab';

interface AdminIdentity {
  id: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole;
  status: string;
  lastLoginAt: string | null;
}

export interface AdminDashboardProps {
  authToken: string;
  activeEmailHint?: string;
  activeRoleHint?: string;
  onExitAdmin: () => void;
  onUnauthorized?: () => void;
  onLogout?: () => void;
}

type AdminTab = 'overview' | 'users' | 'projects' | 'ops' | 'billing' | 'audit-logs';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  authToken,
  activeEmailHint,
  activeRoleHint,
  onExitAdmin,
  onUnauthorized,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [adminIdentity, setAdminIdentity] = useState<AdminIdentity | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [runtimeSettings, setRuntimeSettings] = useState<SystemSettingsMap>(DEFAULT_SYSTEM_SETTINGS);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [accessError, setAccessError] = useState<{ status: number; message: string } | null>(null);
  const [targets, setTargets] = useState<AdminTargetDescriptor[]>([]);
  const [sessionScope, setSessionScope] = useState<'all' | 'scoped'>('scoped');
  const [activeTarget, setActiveTarget] = useState<string>(() => getStoredAdminTarget() || '');

  const AUDIT_LIMIT = 25;

  const handleUnauthorizedSession = useCallback(() => {
    clearStoredAdminSession();
    onUnauthorized?.();
  }, [onUnauthorized]);

  const handleSignOut = useCallback(() => {
    clearStoredAdminSession();
    onLogout?.();
  }, [onLogout]);

  const fetchAdminState = useCallback(async (opts?: { offset?: number; action?: string; silent?: boolean; targetOverride?: string }) => {
    const nextOffset = opts?.offset ?? auditOffset;
    const nextAction = (opts?.action ?? auditActionFilter).trim();
    const targetToUse = opts?.targetOverride ?? activeTarget;

    if (opts?.silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setAccessError(null);

    try {
      const targetsRes = await adminFetch('/api/v1/admin/targets', authToken, targetToUse);
      if (targetsRes.status === 401) {
        handleUnauthorizedSession();
        setAccessError({ status: 401, message: 'Your admin session expired. Please sign in again.' });
        return;
      }

      let resolvedTarget = targetToUse;
      if (targetsRes.ok) {
        const tData: AdminTargetsResponse = await targetsRes.json();
        setTargets(Array.isArray(tData.targets) ? tData.targets : []);
        const nextScope = tData.sessionScope === 'all' ? 'all' : 'scoped';
        setSessionScope(nextScope);
        if (
          !resolvedTarget ||
          (Array.isArray(tData.allowedTargets) &&
            tData.allowedTargets.length > 0 &&
            !tData.allowedTargets.includes(resolvedTarget))
        ) {
          resolvedTarget = tData.currentEnv || tData.allowedTargets?.[0] || '';
          if (resolvedTarget) {
            setActiveTarget(resolvedTarget);
            setStoredAdminSession(resolvedTarget, nextScope);
          }
        }
      }

      const meRes = await adminFetch('/api/v1/admin/me', authToken, resolvedTarget);

      if (meRes.status === 401) {
        handleUnauthorizedSession();
        setAccessError({ status: 401, message: 'Your admin session expired. Please sign in again.' });
        return;
      }

      if (!meRes.ok) {
        const body = await meRes.json().catch(() => ({}));
        setAccessError({
          status: meRes.status,
          message: body.error || 'Platform administrator privileges are required to access /admin.',
        });
        return;
      }

      const meData = await meRes.json();
      setAdminIdentity(meData.admin || null);

      const query = new URLSearchParams({
        limit: String(AUDIT_LIMIT),
        offset: String(nextOffset),
      });
      if (nextAction) {
        query.set('action', nextAction);
      }

      const [overviewRes, logsRes, settingsRes] = await Promise.all([
        adminFetch('/api/v1/admin/overview', authToken, resolvedTarget),
        adminFetch(`/api/v1/admin/audit-logs?${query.toString()}`, authToken, resolvedTarget),
        adminFetch('/api/v1/admin/settings', authToken, resolvedTarget),
      ]);

      if (overviewRes.ok) {
        setOverview(await overviewRes.json());
      }
      if (logsRes.ok) {
        const logsData = await logsRes.json();
        setAuditLogs(Array.isArray(logsData.logs) ? logsData.logs : []);
        setAuditTotal(typeof logsData.total === 'number' ? logsData.total : 0);
      }
      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        if (sData.settings) setRuntimeSettings(sData.settings);
      }
    } catch (err: any) {
      setAccessError({
        status: 500,
        message: err?.message || 'Unable to connect to OpenScript Admin API.',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [authToken, activeTarget, auditOffset, auditActionFilter, handleUnauthorizedSession]);

  const handleSelectTarget = (nextTargetId: string) => {
    setActiveTarget(nextTargetId);
    setStoredAdminSession(nextTargetId, sessionScope);
    setOverview(null);
    setAuditLogs([]);
    setAuditTotal(0);
    setAuditOffset(0);
    fetchAdminState({ offset: 0, silent: true, targetOverride: nextTargetId });
  };

  const handleSelectTab = (tabId: AdminTab) => {
    setActiveTab(tabId);
    if (tabId === 'overview' || tabId === 'audit-logs') {
      fetchAdminState({ silent: true });
    }
  };

  useEffect(() => {
    fetchAdminState();
  }, [fetchAdminState]);

  const handleAuditFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAuditOffset(0);
    fetchAdminState({ offset: 0, action: auditActionFilter, silent: true });
  };

  const handleExportAuditCsv = async () => {
    const qs = auditActionFilter.trim()
      ? `?action=${encodeURIComponent(auditActionFilter.trim())}`
      : '';
    const res = await adminFetch(`/api/v1/admin/audit-logs/export${qs}`, authToken, activeTarget);
    if (!res.ok) return;
    const csvText = await res.text();
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'openscript-admin-audit-logs.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (isLoading && !adminIdentity && !accessError) {
    return (
      <div className="min-h-screen bg-admin-bg text-admin-ink flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 text-admin-ink animate-spin" />
          <p className="text-[13px] text-admin-muted">Verifying platform administrator session...</p>
        </div>
      </div>
    );
  }

  // Screen 1D — 403 Access Restricted Gate (Stitch Design System)
  if (accessError) {
    return (
      <div className="min-h-screen bg-admin-bg text-admin-ink font-sans antialiased flex flex-col justify-between">
        <header className="w-full px-4 sm:px-8 py-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-light-surface-container-lowest border border-admin-border flex items-center justify-center p-1">
              <AdminNibLogo />
            </div>
            <span className="text-[16px] font-semibold text-admin-ink">OpenScript</span>
            <span className="font-mono text-[11px] text-admin-danger px-2 py-0.5 rounded-lg bg-admin-danger-container border border-admin-danger/20">
              {accessError.status} RESTRICTED
            </span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8">
          <section
            className="w-full max-w-md rounded-xl bg-light-surface-container-lowest border border-admin-border p-6 sm:p-8 flex flex-col items-center text-center gap-5"
            style={{ boxShadow: '0 2px 12px rgba(27,42,61,0.05)' }}
          >
            <div className="w-14 h-14 rounded-full bg-admin-danger-container border border-admin-danger/20 flex items-center justify-center text-admin-danger">
              <ShieldAlert className="w-7 h-7" />
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-mono text-[11px] text-admin-danger tracking-wider uppercase">
                HTTP {accessError.status} • ACCESS RESTRICTED
              </span>
              <h1 className="text-[22px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
                {accessError.status === 403
                  ? 'Administrator Privileges Required'
                  : 'Admin Console Unavailable'}
              </h1>
              <p className="text-[13px] text-admin-muted leading-relaxed">
                {accessError.message}
                {activeEmailHint ? (
                  <>
                    {' '}
                    Signed in as <span className="font-mono text-admin-ink">{activeEmailHint}</span>.
                  </>
                ) : null}
              </p>
            </div>

            {activeRoleHint && (
              <div className="w-full rounded-lg bg-admin-panel border border-admin-border px-4 py-3 flex items-center justify-between">
                <span className="text-[11px] font-medium text-admin-muted">Active Role</span>
                <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-lowest border border-admin-border font-mono text-[11px] text-admin-muted uppercase">
                  {activeRoleHint}
                </span>
              </div>
            )}

            <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={onExitAdmin}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Studio</span>
              </button>
              {onLogout && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-admin-panel border border-admin-border text-admin-ink text-[13px] font-medium hover:bg-light-surface-container-high transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </section>
        </main>

        <footer className="w-full px-8 py-4 text-center">
          <p className="font-mono text-[11px] text-admin-muted">
            Unauthorized admin portal requests are rejected at API middleware
          </p>
        </footer>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; shortLabel: string; badge?: number }> = [
    { id: 'overview', label: 'Overview', shortLabel: 'Overview' },
    { id: 'users', label: 'Users & Roles', shortLabel: 'Users', badge: overview?.totalUsers },
    { id: 'projects', label: 'Projects & Storage', shortLabel: 'Projects', badge: overview?.totalProjects },
    { id: 'ops', label: 'Ops & Flags', shortLabel: 'Ops' },
    { id: 'billing', label: 'Billing & AI', shortLabel: 'Billing' },
    { id: 'audit-logs', label: 'Audit Logs', shortLabel: 'Audit', badge: auditTotal },
  ];

  return (
    <div className="min-h-screen bg-admin-bg text-admin-ink font-sans antialiased flex flex-col">
      {/* Persistent Responsive Admin Shell Header */}
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-admin-border">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-12 sm:h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-light-surface-container-lowest border border-admin-border flex items-center justify-center p-0.5 shrink-0">
                <AdminNibLogo />
              </div>
              <span className="text-[14px] sm:text-[16px] font-semibold text-admin-ink truncate">
                <span className="sm:hidden">Admin Console</span>
                <span className="hidden sm:inline">Platform Admin Console</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {targets.length > 0 && sessionScope === 'all' && targets.length > 1 ? (
              <div
                aria-label="Target environment switcher"
                className="inline-flex items-center rounded-lg bg-admin-panel border border-admin-border p-0.5"
              >
                {targets.map((t) => {
                  const selected = t.id === activeTarget;
                  const isProd = t.kind === 'production';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTarget(t.id)}
                      className={`px-2 sm:px-2.5 py-1 rounded-md font-mono text-[10px] sm:text-[11px] uppercase transition-colors ${
                        selected
                          ? isProd
                            ? 'bg-admin-ink text-light-on-primary font-semibold'
                            : 'bg-warning-container text-warning font-semibold'
                          : 'text-admin-muted hover:text-admin-ink'
                      }`}
                    >
                      <span className="sm:hidden">{isProd ? 'PROD' : t.id}</span>
                      <span className="hidden sm:inline">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : targets.length > 0 ? (
              <span
                className={`px-2 py-0.5 rounded-lg font-mono text-[10px] sm:text-[11px] uppercase border ${
                  targets.find((t) => t.id === activeTarget)?.kind === 'production'
                    ? 'bg-admin-ink text-light-on-primary border-admin-ink'
                    : 'bg-warning-container text-warning border-warning/30'
                }`}
              >
                {targets.find((t) => t.id === activeTarget)?.label || activeTarget || 'Dev'}
              </span>
            ) : null}
            {adminIdentity && (
              <div className="inline-flex items-center gap-2 px-2 sm:px-3 py-1 rounded-full bg-admin-panel border border-admin-border">
                <span className="hidden md:inline font-mono text-[11px] text-admin-ink max-w-[180px] truncate">
                  {adminIdentity.email}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-admin-ink text-light-on-primary font-mono text-[10px] sm:text-[11px] uppercase">
                  {adminIdentity.platformRole}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => fetchAdminState({ silent: true })}
              disabled={isRefreshing}
              aria-label="Refresh"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink hover:bg-light-surface-container-high disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Sign Out"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[11px] font-medium text-admin-danger hover:bg-admin-danger-container transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab Navigation Bar */}
        <nav
          aria-label="Admin sections"
          className="max-w-[1440px] mx-auto px-4 sm:px-8 flex items-center gap-1 border-t border-admin-border bg-light-surface-container-lowest overflow-x-auto"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-2 px-3 sm:px-4 py-2 sm:py-2.5 border-b-2 text-[12px] sm:text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'border-admin-ink text-admin-ink'
                    : 'border-transparent text-admin-muted hover:text-admin-ink'
                }`}
              >
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {typeof tab.badge === 'number' && (
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded-lg bg-admin-panel font-mono text-[11px] text-admin-ink tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Persistent Privacy Boundary Strip */}
        <div className="bg-success-container border-t border-success/20">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-1.5 sm:py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-success shrink-0" />
              <p className="text-[11px] sm:text-[12px] text-success">
                <strong className="font-semibold">Privacy Boundary Active:</strong>{' '}
                <span className="sm:hidden">Metadata &amp; health only.</span>
                <span className="hidden sm:inline">
                  Metadata, health, billing &amp; rate limits only — private screenplay body text and Yjs states are never exposed.
                </span>
              </p>
            </div>
            {overview?.timestamp && (
              <span className="hidden md:inline font-mono text-[11px] text-success tabular-nums shrink-0">
                SYNCED {new Date(overview.timestamp).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-5 sm:py-8 flex flex-col gap-6 sm:gap-8">
        {activeTab === 'overview' && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h1 className="text-[20px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
                  Platform Overview &amp; Live Telemetry
                </h1>
                <p className="text-[13px] text-admin-muted">
                  Real-time operational health, catalog volume, and collaborative socket activity across OpenScript Studio.
                </p>
              </div>
              <span className="font-mono text-[11px] text-admin-muted px-3 py-1.5 rounded-lg bg-light-surface-container-lowest border border-admin-border w-fit">
                {overview?.dbActive ? 'PostgreSQL Primary' : 'In-Memory Store'}
              </span>
            </div>

            {/* KPI Grid */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
                <span className="text-[11px] font-medium text-admin-muted uppercase tracking-wider">
                  Registered Users
                </span>
                <div className="flex items-baseline gap-2 sm:gap-3 flex-wrap">
                  <span className="font-mono text-[22px] sm:text-[34px] font-semibold text-admin-ink tabular-nums">
                    {overview?.totalUsers ?? 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-success-container text-success font-mono text-[11px] tabular-nums">
                    +{overview?.activeUsers24h ?? 0} (24h)
                  </span>
                </div>
                <div className="pt-2 border-t border-admin-border flex items-center justify-between font-mono text-[11px]">
                  <span className="text-admin-muted">Suspended</span>
                  <span
                    className={`tabular-nums ${(overview?.suspendedUsers ?? 0) > 0 ? 'text-admin-danger font-semibold' : 'text-admin-ink'}`}
                  >
                    {overview?.suspendedUsers ?? 0}
                  </span>
                </div>
              </article>

              <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
                <span className="text-[11px] font-medium text-admin-muted uppercase tracking-wider">
                  Active Sessions
                </span>
                <div className="flex items-baseline gap-2 sm:gap-3 flex-wrap">
                  <span className="font-mono text-[22px] sm:text-[34px] font-semibold text-admin-ink tabular-nums">
                    {overview?.activeSessions ?? 0}
                  </span>
                  <span className="hidden sm:inline px-2 py-0.5 rounded-full bg-admin-panel border border-admin-border text-admin-ink font-mono text-[11px]">
                    Bearer
                  </span>
                </div>
                <div className="pt-2 border-t border-admin-border flex items-center justify-between font-mono text-[11px]">
                  <span className="text-admin-muted">Admin seats</span>
                  <span className="text-admin-accent tabular-nums">{overview?.adminUsers ?? 0} total</span>
                </div>
              </article>

              <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
                <span className="text-[11px] font-medium text-admin-muted uppercase tracking-wider">
                  Screenplay Catalog
                </span>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-mono text-[22px] sm:text-[34px] font-semibold text-admin-ink tabular-nums">
                    {overview?.totalProjects ?? 0}
                  </span>
                  <span className="font-mono text-[11px] text-admin-muted">projects</span>
                </div>
                <div className="pt-2 border-t border-admin-border flex items-center justify-between font-mono text-[11px]">
                  <span className="text-admin-muted tabular-nums">{overview?.totalDocuments ?? 0} docs</span>
                  <span className="text-admin-ink tabular-nums">{overview?.totalRevisions ?? 0} revs</span>
                </div>
              </article>

              <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-3.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
                <span className="text-[11px] font-medium text-admin-muted uppercase tracking-wider">
                  Live Collaboration
                </span>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-mono text-[22px] sm:text-[34px] font-semibold text-admin-ink tabular-nums">
                    {overview?.liveCollabRooms ?? 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-success-container text-success font-mono text-[11px]">
                    WS rooms
                  </span>
                </div>
                <div className="pt-2 border-t border-admin-border flex items-center justify-between font-mono text-[11px]">
                  <span className="text-admin-muted tabular-nums">{overview?.liveCollabSockets ?? 0} sockets</span>
                  <span className="text-admin-ink tabular-nums">
                    {overview?.presencePeers ?? 0} peers
                  </span>
                </div>
              </article>
            </section>

            {/* Infrastructure & Service Health */}
            <section className="flex flex-col gap-3">
              <h2 className="hidden md:block text-[16px] font-semibold text-admin-ink">
                Infrastructure &amp; Service Health
              </h2>

              {/* Mobile Compact Service Health Card (Stitch Mobile Spec) */}
              <div className="md:hidden rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-admin-ink">Service Health</h2>
                <div className="flex flex-col divide-y divide-admin-border">
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[13px] text-admin-ink">PostgreSQL</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] ${
                        overview?.dbActive ? 'bg-success-container text-success' : 'bg-warning-container text-warning'
                      }`}
                    >
                      {overview?.dbActive ? 'CONNECTED' : 'FALLBACK'}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[13px] text-admin-ink">
                      Backup Storage ({overview?.storage?.provider?.toUpperCase() || 'LOCAL'})
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] uppercase ${
                        overview?.storage?.configured
                          ? 'bg-success-container text-success'
                          : 'bg-warning-container text-warning'
                      }`}
                    >
                      {overview?.storage?.configured ? 'ACTIVE' : 'LOCAL'}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[13px] text-admin-ink">Email (Resend / SMTP)</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] ${
                        overview?.emailConfigured
                          ? 'bg-success-container text-success'
                          : 'bg-admin-panel text-admin-muted'
                      }`}
                    >
                      {overview?.emailConfigured ? 'READY' : 'DEV FALLBACK'}
                    </span>
                  </div>
                  <div className="pt-2 flex items-center justify-between gap-2">
                    <span className="text-[13px] text-admin-ink">API Uptime</span>
                    <span className="font-mono text-[12px] text-admin-ink tabular-nums">
                      {formatAdminUptime(overview?.serverUptimeSeconds ?? 0)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Desktop Service Health Grid */}
              <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-4 gap-5">
                <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-admin-ink">Database Engine</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] ${
                        overview?.dbActive ? 'bg-success-container text-success' : 'bg-warning-container text-warning'
                      }`}
                    >
                      {overview?.dbActive ? 'HEALTHY' : 'FALLBACK'}
                    </span>
                  </div>
                  <p className="font-mono text-[13px] text-admin-ink">
                    {overview?.dbActive ? 'PostgreSQL Connected' : 'In-Memory Store'}
                  </p>
                </article>

                <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-admin-ink">Backup Storage</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] uppercase ${
                        overview?.storage?.configured
                          ? 'bg-success-container text-success'
                          : 'bg-warning-container text-warning'
                      }`}
                    >
                      {overview?.storage?.provider || 'local'}
                    </span>
                  </div>
                  <p className="font-mono text-[13px] text-admin-ink">
                    {overview?.storage?.configured ? 'Cloud S3 / R2 Active' : 'Local Persistent Volume'}
                  </p>
                  {overview?.storage?.bucket && (
                    <p className="font-mono text-[11px] text-admin-muted truncate">
                      Bucket: {overview.storage.bucket}
                    </p>
                  )}
                </article>

                <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-admin-ink">Email Transport</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] ${
                        overview?.emailConfigured
                          ? 'bg-success-container text-success'
                          : 'bg-admin-panel text-admin-muted'
                      }`}
                    >
                      {overview?.emailConfigured ? 'READY' : 'UNCONFIGURED'}
                    </span>
                  </div>
                  <p className="font-mono text-[13px] text-admin-ink">
                    {overview?.emailConfigured ? 'Resend / SMTP Active' : 'Console Dev Fallback'}
                  </p>
                </article>

                <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-admin-ink">API Uptime</span>
                    <span className="px-2 py-0.5 rounded-full bg-success-container text-success font-mono text-[11px]">
                      ONLINE
                    </span>
                  </div>
                  <p className="font-mono text-[13px] text-admin-ink tabular-nums">
                    {formatAdminUptime(overview?.serverUptimeSeconds ?? 0)}
                  </p>
                </article>
              </div>
            </section>

            {/* Quick Runtime Flags Summary Strip */}
            <section className="rounded-xl bg-admin-panel border border-admin-border p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-2 shrink-0">
                <Sliders className="w-4 h-4 text-admin-accent" />
                <span className="text-[14px] font-semibold text-admin-ink">Quick Runtime Flags</span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 flex-1">
                <div className="rounded-lg bg-light-surface-container-lowest border border-admin-border px-3 py-2 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-admin-ink">Public Signups</span>
                  <span
                    className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                      runtimeSettings.allow_public_signups
                        ? 'bg-success-container text-success'
                        : 'bg-admin-danger-container text-admin-danger'
                    }`}
                  >
                    {runtimeSettings.allow_public_signups ? 'ON' : 'OFF'}
                  </span>
                </div>
                <div className="rounded-lg bg-light-surface-container-lowest border border-admin-border px-3 py-2 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-admin-ink">Google OAuth</span>
                  <span
                    className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                      runtimeSettings.enable_google_oauth
                        ? 'bg-success-container text-success'
                        : 'bg-admin-danger-container text-admin-danger'
                    }`}
                  >
                    {runtimeSettings.enable_google_oauth ? 'ON' : 'OFF'}
                  </span>
                </div>
                <div className="rounded-lg bg-light-surface-container-lowest border border-admin-border px-3 py-2 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-admin-ink">AI Copilot</span>
                  <span
                    className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                      runtimeSettings.enable_ai_copilot
                        ? 'bg-success-container text-success'
                        : 'bg-admin-danger-container text-admin-danger'
                    }`}
                  >
                    {runtimeSettings.enable_ai_copilot ? 'ON' : 'OFF'}
                  </span>
                </div>
                <div className="rounded-lg bg-light-surface-container-lowest border border-admin-border px-3 py-2 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-admin-ink">Banner</span>
                  <span
                    className={`px-2 py-0.5 rounded-lg font-mono text-[11px] ${
                      runtimeSettings.maintenance_banner?.enabled
                        ? 'bg-warning-container text-warning'
                        : 'bg-admin-panel text-admin-muted'
                    }`}
                  >
                    {runtimeSettings.maintenance_banner?.enabled ? 'VISIBLE' : 'HIDDEN'}
                  </span>
                </div>
              </div>
            </section>
          </>
        )}

        {activeTab === 'users' && adminIdentity && (
          <AdminUsersTab
            authToken={authToken}
            actorUserId={adminIdentity.id}
            actorRole={adminIdentity.platformRole}
            targetEnv={activeTarget}
            onActionSuccess={() => fetchAdminState({ silent: true })}
          />
        )}

        {activeTab === 'projects' && adminIdentity && (
          <AdminProjectsTab
            authToken={authToken}
            actorRole={adminIdentity.platformRole}
            targetEnv={activeTarget}
            onActionSuccess={() => fetchAdminState({ silent: true })}
          />
        )}

        {activeTab === 'ops' && adminIdentity && (
          <AdminOpsTab
            authToken={authToken}
            actorRole={adminIdentity.platformRole}
            targetEnv={activeTarget}
            onActionSuccess={() => fetchAdminState({ silent: true })}
          />
        )}

        {activeTab === 'billing' && adminIdentity && (
          <AdminBillingTab
            authToken={authToken}
            actorRole={adminIdentity.platformRole}
            targetEnv={activeTarget}
            onActionSuccess={() => fetchAdminState({ silent: true })}
          />
        )}

        {activeTab === 'audit-logs' && (
          <section className="flex flex-col gap-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h1 className="text-[20px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
                  Immutable Audit Logs
                </h1>
                <p className="text-[13px] text-admin-muted">
                  Chronological security ledger of all privileged administrator actions ({auditTotal} entries)
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportAuditCsv}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-admin-panel border border-admin-border text-[13px] font-medium text-admin-ink hover:bg-light-surface-container-high w-fit"
              >
                <Download className="w-4 h-4" />
                <span>Export CSV</span>
              </button>
            </div>

            <form onSubmit={handleAuditFilterSubmit} className="flex items-center gap-2.5 max-w-md">
              <input
                type="text"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                placeholder="Filter by action (e.g. admin.user.suspend)..."
                className="flex-1 px-3.5 py-2 rounded-lg bg-light-surface-container-lowest border border-admin-border font-mono text-[13px] text-admin-ink placeholder:text-admin-muted focus:outline-none focus:ring-2 focus:ring-admin-ink"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container"
              >
                Apply
              </button>
            </form>

            {auditLogs.length === 0 ? (
              <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 text-center text-[13px] text-admin-muted">
                <AlertTriangle className="w-5 h-5 mx-auto mb-2 opacity-60" />
                No audit log entries recorded yet.
              </div>
            ) : (
              <>
                <div className="hidden md:block rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-admin-border bg-admin-panel">
                        <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Timestamp</th>
                        <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Actor Email</th>
                        <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Action</th>
                        <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Target</th>
                        <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Mandatory Written Reason</th>
                        <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider text-right">IP Address</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-admin-border">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-admin-bg">
                          <td className="px-4 py-3.5 font-mono text-[11px] text-admin-muted whitespace-nowrap tabular-nums">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[12px] text-admin-ink">
                            {log.actorEmail || log.actorUserId || 'system'}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="px-2 py-0.5 rounded-lg bg-admin-panel border border-admin-border font-mono text-[11px] text-admin-ink">
                              {log.action}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[11px] text-admin-muted">
                            {log.targetType}
                            {log.targetId ? `:${log.targetId}` : ''}
                          </td>
                          <td className="px-4 py-3.5 text-[13px] text-admin-ink max-w-xs truncate">
                            {log.reason || '—'}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-[11px] text-admin-muted text-right tabular-nums">
                            {log.ipAddress || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden flex flex-col gap-3">
                  {auditLogs.map((log) => (
                    <article
                      key={log.id}
                      className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 rounded-lg bg-admin-panel border border-admin-border font-mono text-[11px] text-admin-ink truncate">
                          {log.action}
                        </span>
                        <span className="font-mono text-[11px] text-admin-muted shrink-0 tabular-nums">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="text-[13px] text-admin-ink">{log.reason || '—'}</p>
                      <p className="font-mono text-[11px] text-admin-muted truncate">
                        {log.actorEmail || log.actorUserId || 'system'} {log.ipAddress ? `· ${log.ipAddress}` : ''}
                      </p>
                    </article>
                  ))}
                </div>
              </>
            )}

            <div className="px-4 py-3 rounded-xl bg-admin-panel border border-admin-border flex items-center justify-between">
              <span className="font-mono text-[11px] text-admin-muted tabular-nums">
                Showing {auditLogs.length} of {auditTotal} entries
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={auditOffset === 0}
                  onClick={() => {
                    const next = Math.max(0, auditOffset - AUDIT_LIMIT);
                    setAuditOffset(next);
                    fetchAdminState({ offset: next, silent: true });
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[11px] font-medium text-admin-ink disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={auditOffset + AUDIT_LIMIT >= auditTotal}
                  onClick={() => {
                    const next = auditOffset + AUDIT_LIMIT;
                    setAuditOffset(next);
                    fetchAdminState({ offset: next, silent: true });
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[11px] font-medium text-admin-ink disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
