import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';

export interface AdminReasonModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: 'primary' | 'danger';
  defaultReason?: string;
  showTargetInput?: boolean;
  targetInputLabel?: string;
  targetInputPlaceholder?: string;
  isBusy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string, extraTarget?: string) => void | Promise<void>;
}

export const AdminReasonModal: React.FC<AdminReasonModalProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  confirmTone = 'primary',
  defaultReason = '',
  showTargetInput = false,
  targetInputLabel = 'Target',
  targetInputPlaceholder = '',
  isBusy = false,
  onCancel,
  onConfirm,
}) => {
  const [reason, setReason] = useState(defaultReason);
  const [extraTarget, setExtraTarget] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason(defaultReason);
      setExtraTarget('');
    }
  }, [isOpen, defaultReason]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return;
    if (showTargetInput && !extraTarget.trim()) return;
    onConfirm(reason.trim(), extraTarget.trim() || undefined);
  };

  return (
    <div className="fixed inset-0 z-50 bg-admin-ink/40 backdrop-blur-[1px] flex items-center justify-center p-4 sm:p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl bg-light-surface-container-lowest border border-admin-border p-6 flex flex-col gap-4 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-admin-border pb-3">
          <h3 className="text-[16px] font-semibold text-admin-ink">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close modal"
            className="text-admin-muted hover:text-admin-ink transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-[13px] text-admin-muted leading-relaxed">{description}</p>

        {showTargetInput && (
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] font-medium text-admin-ink">
              {targetInputLabel} <span className="text-admin-danger">*</span>
            </label>
            <input
              type="text"
              required
              value={extraTarget}
              onChange={(e) => setExtraTarget(e.target.value)}
              placeholder={targetInputPlaceholder}
              className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border font-mono text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-medium text-admin-ink">
            Mandatory Written Audit Reason <span className="text-admin-danger">*</span>
          </label>
          <textarea
            rows={2}
            required
            minLength={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Record operator rationale for the immutable audit log..."
            className="px-3 py-2 rounded-lg bg-admin-bg border border-admin-border text-[13px] text-admin-ink focus:outline-none focus:ring-2 focus:ring-admin-ink"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-admin-border">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-admin-panel border border-admin-border text-[13px] font-medium text-admin-ink hover:bg-light-surface-container-high transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isBusy || reason.trim().length < 3 || (showTargetInput && !extraTarget.trim())}
            className={`px-4 py-2 rounded-lg text-[13px] font-medium disabled:opacity-50 transition-colors ${
              confirmTone === 'danger'
                ? 'bg-admin-danger text-white hover:opacity-90'
                : 'bg-admin-ink text-white hover:bg-light-primary-container'
            }`}
          >
            {isBusy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
