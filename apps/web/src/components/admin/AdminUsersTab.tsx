import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Lock, Search, UserPlus, Users, X } from 'lucide-react';
import { AdminUserSummary, PlanTier, PlatformRole, UserAccountStatus } from '@openscript/screenplay-schema';
import { AdminReasonModal } from './AdminReasonModal';
import { adminFetch } from '../../utils/adminApi';

export interface AdminUsersTabProps {
  authToken: string;
  actorUserId: string;
  actorRole: PlatformRole;
  targetEnv?: string;
  onActionSuccess?: () => void;
}

type ConfirmActionState =
  | { kind: 'status'; user: AdminUserSummary; nextStatus: UserAccountStatus }
  | { kind: 'revoke'; user: AdminUserSummary }
  | { kind: 'reset'; user: AdminUserSummary }
  | { kind: 'role'; user: AdminUserSummary; nextRole: PlatformRole }
  | null;

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({
  authToken,
  actorUserId,
  actorRole,
  targetEnv,
  onActionSuccess,
}) => {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | UserAccountStatus>('');
  const [planFilter, setPlanFilter] = useState<'' | PlanTier>('');
  const [isLoading, setIsLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);

  // Plan grant modal state
  const [planModalUser, setPlanModalUser] = useState<AdminUserSummary | null>(null);
  const [nextPlanTier, setNextPlanTier] = useState<PlanTier>('pro');
  const [promoDays, setPromoDays] = useState<string>('30');
  const [creditsDelta, setCreditsDelta] = useState<string>('0');
  const [planReason, setPlanReason] = useState<string>('Festival / beta partner grant');

  // Internal staff provisioning modal state
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<Exclude<PlatformRole, 'user'>>('support');
  const [staffSamplePassword, setStaffSamplePassword] = useState('');
  const [isProvisioningStaff, setIsProvisioningStaff] = useState(false);

  const canMutateUsers = actorRole === 'admin' || actorRole === 'super_admin';
  const isSuperAdmin = actorRole === 'super_admin';

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '100', offset: '0' });
      if (search.trim()) qs.set('q', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (planFilter) qs.set('planTier', planFilter);

      const res = await adminFetch(`/api/v1/admin/users?${qs.toString()}`, authToken, targetEnv);
      if (res.ok) {
        const data = await res.json();
        setUsers(Array.isArray(data.users) ? data.users : []);
        setTotal(typeof data.total === 'number' ? data.total : 0);
      } else {
        setUsers([]);
        setTotal(0);
      }
    } finally {
      setIsLoading(false);
    }
  }, [authToken, targetEnv, search, statusFilter, planFilter]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const executeConfirmAction = async (reason: string) => {
    if (!confirmAction) return;
    const target = confirmAction.user;
    setBusyUserId(target.id);
    setFeedback(null);

    try {
      if (confirmAction.kind === 'status') {
        const res = await adminFetch(`/api/v1/admin/users/${target.id}/status`, authToken, targetEnv, {
          method: 'PATCH',
          body: JSON.stringify({ status: confirmAction.nextStatus, reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Failed to update user status.' });
          return;
        }
        setFeedback({ kind: 'ok', text: `${target.email} is now ${confirmAction.nextStatus}.` });
      } else if (confirmAction.kind === 'revoke') {
        const res = await adminFetch(`/api/v1/admin/users/${target.id}/revoke-sessions`, authToken, targetEnv, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Failed to revoke sessions.' });
          return;
        }
        setFeedback({ kind: 'ok', text: data.message || `Sessions revoked for ${target.email}.` });
      } else if (confirmAction.kind === 'reset') {
        const res = await adminFetch(`/api/v1/admin/users/${target.id}/trigger-password-reset`, authToken, targetEnv, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Failed to initiate password reset.' });
          return;
        }
        setFeedback({
          kind: 'ok',
          text: data.emailDispatched
            ? `Password reset email sent to ${target.email}.`
            : `Reset token created for ${target.email} (email delivery logged).`,
        });
      } else if (confirmAction.kind === 'role') {
        const res = await adminFetch(`/api/v1/admin/users/${target.id}/role`, authToken, targetEnv, {
          method: 'PATCH',
          body: JSON.stringify({ platformRole: confirmAction.nextRole, reason }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFeedback({ kind: 'err', text: data.error || 'Failed to update platform role.' });
          return;
        }
        setFeedback({ kind: 'ok', text: `${target.email} role changed to ${confirmAction.nextRole}.` });
      }

      setConfirmAction(null);
      await loadUsers();
      onActionSuccess?.();
    } finally {
      setBusyUserId(null);
    }
  };

  const openPlanModal = (u: AdminUserSummary) => {
    setPlanModalUser(u);
    setNextPlanTier(u.planTier || 'free');
    setPromoDays('30');
    setCreditsDelta('0');
    setPlanReason('Promotional studio grant');
  };

  const handlePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planModalUser) return;
    setBusyUserId(planModalUser.id);
    setFeedback(null);

    const parsedDays = Number(promoDays);
    const expiresAt =
      nextPlanTier === 'free'
        ? null
        : Number.isFinite(parsedDays) && parsedDays > 0
          ? new Date(Date.now() + parsedDays * 86400_000).toISOString()
          : null;

    const delta = Number(creditsDelta) || 0;

    try {
      const res = await adminFetch(`/api/v1/admin/users/${planModalUser.id}/plan`, authToken, targetEnv, {
        method: 'PATCH',
        body: JSON.stringify({
          planTier: nextPlanTier,
          planExpiresAt: expiresAt,
          bonusAiCreditsDelta: delta,
          reason: planReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Failed to update plan / AI credits.' });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: `Updated ${planModalUser.email} to ${nextPlanTier.toUpperCase()} (${delta >= 0 ? `+${delta}` : delta} AI credits).`,
      });
      setPlanModalUser(null);
      await loadUsers();
      onActionSuccess?.();
    } finally {
      setBusyUserId(null);
    }
  };

  const handleProvisionStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProvisioningStaff(true);
    setFeedback(null);
    try {
      const res = await adminFetch('/api/v1/admin/users/provision-internal', authToken, targetEnv, {
        method: 'POST',
        body: JSON.stringify({
          email: staffEmail.trim(),
          displayName: staffName.trim() || undefined,
          platformRole: staffRole,
          samplePassword: staffSamplePassword.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Failed to provision internal staff account.' });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: `Seeded ${staffEmail.trim()} (${staffRole}) with must_change_password=true and dispatched setup link.`,
      });
      setIsStaffModalOpen(false);
      setStaffEmail('');
      setStaffName('');
      setStaffSamplePassword('');
      await loadUsers();
      onActionSuccess?.();
    } finally {
      setIsProvisioningStaff(false);
    }
  };

  const confirmModalCopy = (() => {
    if (!confirmAction) return null;
    if (confirmAction.kind === 'status') {
      const susp = confirmAction.nextStatus === 'suspended';
      return {
        title: susp ? 'Suspend User Account' : 'Restore User Account',
        description: susp
          ? `Suspending ${confirmAction.user.email} immediately revokes all active sessions and blocks REST & WebSocket logins.`
          : `Reactivating ${confirmAction.user.email} restores normal authentication access.`,
        confirmLabel: susp ? 'Confirm Suspension' : 'Confirm Restore',
        tone: (susp ? 'danger' : 'primary') as 'danger' | 'primary',
        defaultReason: susp ? 'Policy or abuse review' : 'Account restored after review',
      };
    }
    if (confirmAction.kind === 'revoke') {
      return {
        title: 'Revoke Active Sessions',
        description: `Force sign-out of every active bearer session for ${confirmAction.user.email}.`,
        confirmLabel: 'Revoke All Sessions',
        tone: 'primary' as const,
        defaultReason: 'Security session reset requested',
      };
    }
    if (confirmAction.kind === 'reset') {
      return {
        title: 'Send Password Reset Link',
        description: `Dispatches a single-use password reset/setup email to ${confirmAction.user.email}.`,
        confirmLabel: 'Dispatch Reset Email',
        tone: 'primary' as const,
        defaultReason: 'User requested password assistance',
      };
    }
    return {
      title: 'Change Platform Role',
      description: `Update platform privilege for ${confirmAction.user.email} from '${confirmAction.user.platformRole}' to '${confirmAction.nextRole}'.`,
      confirmLabel: 'Confirm Role Change',
      tone: 'primary' as const,
      defaultReason: `Role updated to ${confirmAction.nextRole}`,
    };
  })();

  return (
    <section className="flex flex-col gap-5">
      {/* Page Title & Quick Search / Filters */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
            Users &amp; Roles
          </h1>
          <p className="text-[13px] text-admin-muted">
            {total} total account{total === 1 ? '' : 's'} matching current filter
          </p>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setIsStaffModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container transition-colors shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>+ Provision Internal Staff</span>
          </button>
        )}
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

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative flex-1 md:max-w-sm">
          <Search className="w-4 h-4 text-admin-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email, name, UUID..."
            className="w-full pl-9 pr-3.5 py-2 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[13px] text-admin-ink placeholder:text-admin-muted focus:outline-none focus:ring-2 focus:ring-admin-ink"
          />
        </div>
        <div className="grid grid-cols-2 md:flex items-center gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as '' | UserAccountStatus)}
            className="px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[13px] text-admin-ink focus:outline-none"
          >
            <option value="">Status: All</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value as '' | PlanTier)}
            className="px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-admin-border text-[13px] text-admin-ink focus:outline-none"
          >
            <option value="">Tier: All</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="studio">Studio</option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 flex items-center justify-center gap-2 text-[13px] text-admin-muted">
          <Loader2 className="w-4 h-4 animate-spin text-admin-ink" />
          <span>Loading user directory...</span>
        </div>
      ) : users.length === 0 ? (
        <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 text-center text-[13px] text-admin-muted">
          <Users className="w-5 h-5 mx-auto mb-2 opacity-60" />
          No users matched the current filter.
        </div>
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="hidden md:block rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-admin-border bg-admin-panel">
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">User</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Platform Role</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Plan &amp; Bonus AI</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Projects / Sess</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider">Last Login</th>
                  <th className="px-4 py-3 text-[11px] font-medium text-admin-muted uppercase tracking-wider text-right">Row Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border">
                {users.map((u) => {
                  const isBusy = busyUserId === u.id;
                  const isSelf = u.id === actorUserId;
                  return (
                    <tr key={u.id} className="hover:bg-admin-bg transition-colors">
                      <td className="px-4 py-3.5">
                        <div className="text-[14px] font-semibold text-admin-ink">{u.displayName}</div>
                        <div className="font-mono text-[11px] text-admin-muted">{u.email}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        {isSuperAdmin && !isSelf ? (
                          <select
                            disabled={isBusy}
                            value={u.platformRole}
                            onChange={(e) =>
                              setConfirmAction({
                                kind: 'role',
                                user: u,
                                nextRole: e.target.value as PlatformRole,
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] border ${
                              u.platformRole !== 'user'
                                ? 'bg-admin-ink text-light-on-primary border-admin-ink'
                                : 'bg-admin-panel text-admin-ink border-admin-border'
                            }`}
                          >
                            <option value="user">user</option>
                            <option value="support">support</option>
                            <option value="admin">admin</option>
                            <option value="super_admin">super_admin</option>
                          </select>
                        ) : (
                          <span
                            className={`inline-flex px-2.5 py-1 rounded-lg font-mono text-[11px] ${
                              u.platformRole !== 'user'
                                ? 'bg-admin-ink text-light-on-primary'
                                : 'bg-admin-panel border border-admin-border text-admin-muted'
                            }`}
                          >
                            {u.platformRole}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {u.status === 'suspended' ? (
                          <>
                            <span className="px-2.5 py-0.5 rounded-full bg-admin-danger-container text-admin-danger font-mono text-[11px]">
                              Suspended
                            </span>
                            {u.suspendedReason && (
                              <div className="text-[11px] text-admin-danger mt-0.5 max-w-[170px] truncate">
                                {u.suspendedReason}
                              </div>
                            )}
                          </>
                        ) : u.mustChangePassword ? (
                          <>
                            <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-warning font-mono text-[11px]">
                              Setup Pending
                            </span>
                            <div className="text-[11px] text-admin-muted mt-0.5">Awaiting setup token</div>
                          </>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-success-container text-success font-mono text-[11px]">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono text-[11px] font-semibold uppercase text-admin-ink">
                          {u.planTier}
                        </div>
                        <div className="font-mono text-[11px] text-admin-muted tabular-nums">
                          +{u.bonusAiCredits} bonus
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-admin-ink tabular-nums">
                        {u.projectCount} proj / {u.activeSessionCount} sess
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-admin-muted whitespace-nowrap tabular-nums">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmAction({ kind: 'reset', user: u })}
                            className="px-2.5 py-1 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink hover:bg-light-surface-container-high disabled:opacity-40"
                          >
                            Reset
                          </button>
                          {canMutateUsers && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openPlanModal(u)}
                                className="px-2.5 py-1 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink hover:bg-light-surface-container-high disabled:opacity-40"
                              >
                                Plan
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmAction({ kind: 'revoke', user: u })}
                                className="px-2.5 py-1 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink hover:bg-light-surface-container-high disabled:opacity-40"
                              >
                                Revoke
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    setConfirmAction({
                                      kind: 'status',
                                      user: u,
                                      nextStatus: u.status === 'suspended' ? 'active' : 'suspended',
                                    })
                                  }
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium disabled:opacity-40 ${
                                    u.status === 'suspended'
                                      ? 'bg-success-container text-success'
                                      : 'bg-admin-danger-container text-admin-danger'
                                  }`}
                                >
                                  {u.status === 'suspended' ? 'Restore' : 'Suspend'}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Card List */}
          <div className="md:hidden flex flex-col gap-3">
            {users.map((u) => {
              const isBusy = busyUserId === u.id;
              const isSelf = u.id === actorUserId;
              return (
                <article
                  key={u.id}
                  className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-admin-ink truncate">{u.displayName}</p>
                      <p className="font-mono text-[11px] text-admin-muted truncate">{u.email}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-[11px] shrink-0 ${
                        u.status === 'suspended'
                          ? 'bg-admin-danger-container text-admin-danger'
                          : u.mustChangePassword
                            ? 'bg-warning-container text-warning'
                            : 'bg-success-container text-success'
                      }`}
                    >
                      {u.status === 'suspended'
                        ? 'Suspended'
                        : u.mustChangePassword
                          ? 'Pending'
                          : 'Active'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span
                      className={`px-2 py-0.5 rounded-lg ${
                        u.platformRole !== 'user'
                          ? 'bg-admin-ink text-light-on-primary'
                          : 'bg-admin-panel border border-admin-border text-admin-ink'
                      }`}
                    >
                      {u.platformRole}
                    </span>
                    <span className="text-admin-ink tabular-nums uppercase">
                      {u.planTier} · +{u.bonusAiCredits} AI
                    </span>
                  </div>

                  <div className="pt-2 border-t border-admin-border grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmAction({ kind: 'reset', user: u })}
                      className="py-1.5 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink"
                    >
                      Reset
                    </button>
                    {canMutateUsers && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openPlanModal(u)}
                          className="py-1.5 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink"
                        >
                          Plan
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmAction({ kind: 'revoke', user: u })}
                          className="py-1.5 rounded-lg bg-admin-panel border border-admin-border text-[11px] font-medium text-admin-ink"
                        >
                          Revoke
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmAction({
                                kind: 'status',
                                user: u,
                                nextStatus: u.status === 'suspended' ? 'active' : 'suspended',
                              })
                            }
                            className={`py-1.5 rounded-lg text-[11px] font-medium ${
                              u.status === 'suspended'
                                ? 'bg-success-container text-success'
                                : 'bg-admin-danger-container text-admin-danger'
                            }`}
                          >
                            {u.status === 'suspended' ? 'Restore' : 'Suspend'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* Action Confirmation Modal */}
      {confirmModalCopy && (
        <AdminReasonModal
          isOpen={Boolean(confirmAction)}
          title={confirmModalCopy.title}
          description={confirmModalCopy.description}
          confirmLabel={confirmModalCopy.confirmLabel}
          confirmTone={confirmModalCopy.tone}
          defaultReason={confirmModalCopy.defaultReason}
          isBusy={busyUserId !== null}
          onCancel={() => setConfirmAction(null)}
          onConfirm={executeConfirmAction}
        />
      )}

      {/* Grant Plan & AI Credits Modal */}
      {planModalUser && (
        <div className="fixed inset-0 z-50 bg-admin-ink/40 backdrop-blur-[1px] flex items-center justify-center p-4 sm:p-6">
          <form
            onSubmit={handlePlanSubmit}
            className="w-full max-w-lg rounded-xl bg-light-surface-container-lowest border border-admin-border p-6 flex flex-col gap-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-admin-border pb-3">
              <div>
                <h3 className="text-[16px] font-semibold text-admin-ink">Grant Plan &amp; AI Credits</h3>
                <p className="font-mono text-[11px] text-admin-muted">{planModalUser.email}</p>
              </div>
              <button type="button" onClick={() => setPlanModalUser(null)} className="text-admin-muted hover:text-admin-ink">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Tier</span>
                <select
                  value={nextPlanTier}
                  onChange={(e) => setNextPlanTier(e.target.value as PlanTier)}
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink"
                >
                  <option value="free">Free</option>
                  <option value="pro">Pro</option>
                  <option value="studio">Studio</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Promo Expiry (days)</span>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  disabled={nextPlanTier === 'free'}
                  value={promoDays}
                  onChange={(e) => setPromoDays(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink tabular-nums disabled:opacity-50"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Bonus Credits (+/-)</span>
                <input
                  type="number"
                  value={creditsDelta}
                  onChange={(e) => setCreditsDelta(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink tabular-nums"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-admin-ink">
                Mandatory Written Audit Reason <span className="text-admin-danger">*</span>
              </span>
              <textarea
                rows={2}
                required
                minLength={3}
                value={planReason}
                onChange={(e) => setPlanReason(e.target.value)}
                className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-admin-border">
              <button
                type="button"
                onClick={() => setPlanModalUser(null)}
                className="px-4 py-2 rounded-lg bg-admin-panel border border-admin-border text-[13px] font-medium text-admin-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyUserId === planModalUser.id}
                className="px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container"
              >
                Apply Override &amp; Log
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Provision Internal Staff Modal */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 bg-admin-ink/40 backdrop-blur-[1px] flex items-center justify-center p-4 sm:p-6">
          <form
            onSubmit={handleProvisionStaffSubmit}
            className="w-full max-w-lg rounded-xl bg-light-surface-container-lowest border border-admin-border p-6 flex flex-col gap-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-admin-border pb-3">
              <h3 className="text-[16px] font-semibold text-admin-ink">Provision Internal Staff</h3>
              <button type="button" onClick={() => setIsStaffModalOpen(false)} className="text-admin-muted hover:text-admin-ink">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-lg bg-admin-panel border border-admin-border p-3 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-admin-accent mt-0.5 shrink-0" />
              <p className="text-[12px] text-admin-ink leading-relaxed">
                User is seeded directly in PostgreSQL with <span className="font-mono">must_change_password=true</span> and receives a mandatory one-time email setup link before first login.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Internal Email</span>
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="teammate@ssnpictures.in"
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Display Name</span>
                <input
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Jordan Reid"
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Platform Role</span>
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as Exclude<PlatformRole, 'user'>)}
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink"
                >
                  <option value="support">support</option>
                  <option value="admin">admin</option>
                  <option value="super_admin">super_admin</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-admin-ink">Sample Password (Optional)</span>
                <input
                  type="text"
                  minLength={8}
                  value={staffSamplePassword}
                  onChange={(e) => setStaffSamplePassword(e.target.value)}
                  placeholder="Uses sample default if blank"
                  className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-admin-border">
              <button
                type="button"
                onClick={() => setIsStaffModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-admin-panel border border-admin-border text-[13px] font-medium text-admin-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProvisioningStaff}
                className="px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container"
              >
                {isProvisioningStaff ? 'Seeding...' : 'Seed & Send Setup Link'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
