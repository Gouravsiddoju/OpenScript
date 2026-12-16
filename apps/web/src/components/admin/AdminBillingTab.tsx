import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminBillingSummary, AiTierLimits, PlatformRole } from '@openscript/screenplay-schema';
import { adminFetch } from '../../utils/adminApi';

export interface AdminBillingTabProps {
  authToken: string;
  actorRole: PlatformRole;
  targetEnv?: string;
  onActionSuccess?: () => void;
}

function formatMicrosUsd(micros: number): string {
  return `$${(micros / 1_000_000).toFixed(4)}`;
}

export const AdminBillingTab: React.FC<AdminBillingTabProps> = ({
  authToken,
  actorRole,
  targetEnv,
  onActionSuccess,
}) => {
  const [summary, setSummary] = useState<AdminBillingSummary | null>(null);
  const [limitsDraft, setLimitsDraft] = useState<AiTierLimits>({ free: 25, pro: 250, studio: 1000 });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const isSuperAdmin = actorRole === 'super_admin';

  const loadBilling = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminFetch('/api/v1/admin/billing', authToken, targetEnv);
      if (res.ok) {
        const data: AdminBillingSummary = await res.json();
        setSummary(data);
        if (data.aiTierLimits) setLimitsDraft(data.aiTierLimits);
      } else {
        setSummary(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [authToken, targetEnv]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await adminFetch('/api/v1/admin/settings/ai_tier_limits', authToken, targetEnv, {
        method: 'PATCH',
        body: JSON.stringify({
          value: limitsDraft,
          reason: 'Adjusted monthly AI credit allowances per subscription tier',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: data.error || 'Failed to save AI tier limits' });
        return;
      }
      setFeedback({ kind: 'ok', text: 'Updated monthly AI credit allowances per tier.' });
      await loadBilling();
      onActionSuccess?.();
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-10 flex items-center justify-center gap-2 text-[13px] text-admin-muted">
        <Loader2 className="w-4 h-4 animate-spin text-admin-ink" />
        <span>Loading billing tiers &amp; AI telemetry...</span>
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <div>
        <h1 className="text-[20px] sm:text-[24px] font-semibold text-admin-ink tracking-tight">
          Billing &amp; AI Spend
        </h1>
        <p className="text-[13px] text-admin-muted">
          Subscription tiers, expiring promo grants, monthly credit caps, and LLM token telemetry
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

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
          <span className="text-[11px] font-medium text-admin-muted uppercase">Subscription Tiers</span>
          <div className="font-mono text-[14px] sm:text-[16px] font-semibold text-admin-ink tabular-nums">
            {summary?.tierCounts.free ?? 0} Free / {summary?.tierCounts.pro ?? 0} Pro /{' '}
            <span className="text-admin-accent">{summary?.tierCounts.studio ?? 0} Studio</span>
          </div>
          <span className="font-mono text-[11px] text-admin-muted">Users &amp; Roles assigns overrides</span>
        </article>

        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
          <span className="text-[11px] font-medium text-admin-muted uppercase">Promo Grants</span>
          <span className="font-mono text-[22px] sm:text-[32px] font-semibold text-admin-ink tabular-nums">
            {summary?.activePromoGrants ?? 0}
          </span>
          <span className="font-mono text-[11px] text-warning">Active expiring overrides</span>
        </article>

        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
          <span className="text-[11px] font-medium text-admin-muted uppercase">Bonus Credits</span>
          <span className="font-mono text-[22px] sm:text-[32px] font-semibold text-admin-ink tabular-nums">
            {(summary?.totalBonusCredits ?? 0).toLocaleString()}
          </span>
          <span className="font-mono text-[11px] text-admin-muted">Total bonus issued</span>
        </article>

        <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border p-4 sm:p-5 flex flex-col gap-2">
          <span className="text-[11px] font-medium text-admin-muted uppercase">AI Spend (24h / 30d)</span>
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="font-mono text-[20px] sm:text-[24px] font-semibold text-admin-ink tabular-nums">
              {formatMicrosUsd(summary?.aiSpendLast24h.estimatedCostUsdMicros ?? 0)}
            </span>
            <span className="font-mono text-[11px] text-admin-muted tabular-nums">
              / {formatMicrosUsd(summary?.aiSpendLast30d.estimatedCostUsdMicros ?? 0)}
            </span>
          </div>
          <span className="font-mono text-[11px] text-admin-muted tabular-nums">
            {summary?.aiSpendLast30d.requests ?? 0} req · {summary?.aiSpendLast30d.creditsUsed ?? 0} credits
          </span>
        </article>
      </div>

      {/* Allowances + AI Feature Consumption */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSaveLimits}
          className="lg:col-span-4 rounded-xl bg-light-surface-container-lowest border border-admin-border p-5 sm:p-6 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between border-b border-admin-border pb-3">
            <h2 className="text-[16px] font-semibold text-admin-ink">Monthly AI Credit Allowances</h2>
            <span className="font-mono text-[11px] text-admin-muted">Per tier</span>
          </div>

          <div className="flex flex-col gap-3">
            {(['free', 'pro', 'studio'] as const).map((tier) => (
              <div key={tier} className="flex items-center justify-between gap-4">
                <label className="font-mono text-[13px] font-medium text-admin-ink uppercase">{tier}</label>
                <input
                  type="number"
                  min={0}
                  disabled={!isSuperAdmin}
                  value={limitsDraft[tier]}
                  onChange={(e) =>
                    setLimitsDraft((prev) => ({
                      ...prev,
                      [tier]: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-32 px-3 py-1.5 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink text-right tabular-nums disabled:opacity-50"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={!isSuperAdmin || isSaving}
            className="mt-2 w-full px-4 py-2 rounded-lg bg-admin-ink text-light-on-primary text-[13px] font-medium hover:bg-light-primary-container disabled:opacity-40"
          >
            Save Tier Allowances
          </button>
        </form>

        <article className="lg:col-span-8 rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-hidden">
          <div className="px-5 py-3.5 bg-admin-panel border-b border-admin-border flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-admin-ink">AI Consumption by Copilot Feature (30d)</h2>
            <span className="font-mono text-[11px] text-admin-muted">Metered tokens &amp; USD cost</span>
          </div>

          {!summary?.byFeature || summary.byFeature.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-admin-muted">
              No AI copilot token events recorded yet. Metrics appear here once AI endpoints log usage.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-admin-border bg-admin-bg">
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Feature</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase text-right">Requests</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase text-right">Input / Output</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase text-right">Credits</th>
                    <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase text-right">Est. USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-admin-border">
                  {summary.byFeature.map((f) => (
                    <tr key={f.feature}>
                      <td className="px-4 py-3 font-mono text-[13px] text-admin-ink">{f.feature}</td>
                      <td className="px-4 py-3 font-mono text-[13px] text-admin-ink text-right tabular-nums">
                        {f.requests}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-admin-muted text-right tabular-nums">
                        {f.inputTokens.toLocaleString()} / {f.outputTokens.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-mono text-[13px] text-admin-ink text-right tabular-nums">
                        {f.creditsUsed}
                      </td>
                      <td className="px-4 py-3 font-mono text-[13px] text-success text-right tabular-nums">
                        {formatMicrosUsd(f.estimatedCostUsdMicros)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      </div>

      {/* Bottom Table: Active Plan Overrides & Grants */}
      <article className="rounded-xl bg-light-surface-container-lowest border border-admin-border overflow-hidden">
        <div className="px-5 py-3.5 bg-admin-panel border-b border-admin-border flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-admin-ink">Active Plan Overrides &amp; Bonus Credit Grants</h2>
          <span className="font-mono text-[11px] text-admin-muted">
            {summary?.recentGrants?.length ?? 0} account(s)
          </span>
        </div>

        {!summary?.recentGrants || summary.recentGrants.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-admin-muted">
            No paid tier overrides or bonus credit grants yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-admin-border bg-admin-bg">
                  <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Account</th>
                  <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Tier Override</th>
                  <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Bonus Credits</th>
                  <th className="px-4 py-2.5 text-[11px] font-medium text-admin-muted uppercase">Promo Expiry Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border">
                {summary.recentGrants.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-3 font-mono text-[13px] text-admin-ink">
                      {g.email} <span className="text-admin-muted">({g.displayName})</span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg font-mono text-[11px] uppercase ${
                          g.planTier === 'studio'
                            ? 'bg-warning-container text-warning'
                            : 'bg-admin-ink text-light-on-primary'
                        }`}
                      >
                        {g.planTier}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[13px] text-success tabular-nums">
                      +{g.bonusAiCredits.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[13px] text-admin-muted tabular-nums">
                      {g.planExpiresAt ? new Date(g.planExpiresAt).toLocaleDateString() : 'No expiry'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </section>
  );
};
