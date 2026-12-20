import React from 'react';
import { X, ArrowRight, Sparkles, CreditCard, Zap, Users, FileText, Download, ShieldAlert, AlertCircle } from 'lucide-react';
import { BottomSheetModal } from './BottomSheetModal';
import { PlanTier, planLabel, recommendedPlanFor, featureUnlockMessage } from '../utils/entitlements';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  feature: 'project' | 'pdf' | 'fdx' | 'checkpoint' | 'cowriter' | 'ai';
  currentPlan?: PlanTier;
  onUpgrade?: () => void;
}

const FEATURE_ICONS: Record<string, typeof Sparkles> = {
  project: Sparkles,
  pdf: Download,
  fdx: FileText,
  checkpoint: ShieldAlert,
  cowriter: Users,
  ai: Zap,
};

const FEATURE_TITLES: Record<string, string> = {
  project: 'More Screenplays',
  pdf: 'Clean PDF Export',
  fdx: 'Final Draft .fdx Export',
  checkpoint: 'Draft Checkpoints',
  cowriter: 'Co-Writer Invites',
  ai: 'Higher AI Quota',
};

export const UpgradeModal: React.FC<UpgradeModalProps> = ({
  isOpen,
  onClose,
  feature,
  currentPlan = 'free',
  onUpgrade,
}) => {
  if (!isOpen) return null;

  const recommendedPlan = recommendedPlanFor(feature);
  const currentLabel = planLabel(currentPlan);
  const targetLabel = planLabel(recommendedPlan);
  const unlockMsg = featureUnlockMessage(feature, currentPlan);
  const Icon = FEATURE_ICONS[feature] || Sparkles;

  const isAlreadyEligible = currentPlan !== 'free' && PLAN_TIER_ORDER_READONLY(currentPlan) >= PLAN_TIER_ORDER_READONLY(recommendedPlan);

  return (
    <BottomSheetModal onClose={onClose} sheetClassName="max-w-lg bg-[#12141a] sm:bg-[#0f1117] sm:border-[#232733]">
      <div className="flex items-center justify-between px-6 py-4 border-b border-[#1c1f2b] bg-[#131620]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white tracking-wide">Upgrade to Unlock</h2>
            <p className="text-xs text-gray-400 font-mono">{FEATURE_TITLES[feature]}</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#1f2333] transition-colors"
          title="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-5">
        <div className="p-4 rounded-xl bg-[#171a22] border border-[#242733]">
          <h3 className="text-sm font-semibold text-white mb-1">What you get</h3>
          <p className="text-xs text-gray-400 font-mono leading-relaxed">
            {unlockMsg}
          </p>
        </div>

        <div className="flex items-center gap-3 p-3 rounded-xl bg-[#171a22] border border-[#242733]">
          <CreditCard className="w-5 h-5 text-amber-400 shrink-0" />
          <div>
            <div className="text-xs font-mono text-gray-400 uppercase tracking-wider">Recommended plan</div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className={`px-2 py-0.5 rounded text-xs font-bold border ${recommendedPlan === 'studio' ? 'bg-purple-500/10 text-purple-400 border-purple-500/30' : recommendedPlan === 'pro' ? 'bg-blue-500/10 text-blue-400 border-blue-500/30' : 'bg-amber-500/10 text-amber-400 border-amber-500/30'}`}>
                {targetLabel}
              </span>
              {isAlreadyEligible && (
                <span className="text-[10px] font-mono text-emerald-400">Already included</span>
              )}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#1e2230] border border-[#343b52]/50 text-xs text-amber-300 font-mono flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>This is a server-enforced limit. Frontend-only changes will not bypass it.</span>
        </div>

        <div className="pt-2 border-t border-[#22252f] flex items-center justify-between gap-3">
          <button
            onClick={onClose}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg bg-[#1a1d26] hover:bg-[#222634] text-xs font-mono text-gray-300 border border-[#2a2e3d] transition-colors cursor-pointer"
          >
            Maybe later
          </button>
          {isAlreadyEligible ? (
            <button
              onClick={onClose}
              className="min-h-[44px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg bg-[#1a1d26] hover:bg-[#222634] text-xs font-mono text-gray-300 border border-[#2a2e3d] transition-colors cursor-pointer"
            >
              Got it
            </button>
          ) : (
            <button
              onClick={() => {
                onUpgrade?.();
                onClose();
              }}
              className="min-h-[44px] sm:min-h-0 flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-black font-bold text-xs font-mono shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>Upgrade to {targetLabel}</span>
            </button>
          )}
        </div>
      </div>
    </BottomSheetModal>
  );
};

function PLAN_TIER_ORDER_READONLY(tier: PlanTier): number {
  const order: Record<PlanTier, number> = { free: 0, pro: 1, studio: 2 };
  return order[tier] ?? 0;
}
