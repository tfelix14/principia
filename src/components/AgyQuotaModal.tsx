import React from 'react';
import { Activity, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { AgyModelOption, AgyQuotaGroup, AgyUsageData } from '../types/workbench';

function formatTimeUntilReset(resetTimeIso: string): string {
  const ts = Date.parse(resetTimeIso);
  if (Number.isNaN(ts)) return '';
  const diffMs = Math.max(0, ts - Date.now());
  if (diffMs < 60_000) return 'Resets in <1m';
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `Resets in ${days}d ${hours}h`;
  if (hours > 0) return `Resets in ${hours}h ${mins}m`;
  return `Resets in ${mins}m`;
}

function getQuotaBarColor(pct: number): string {
  if (pct >= 50) return 'bg-emerald-500';
  if (pct >= 20) return 'bg-amber-500';
  return 'bg-red-500';
}

function getQuotaTextColor(pct: number): string {
  if (pct >= 50) return 'text-emerald-700';
  if (pct >= 20) return 'text-amber-700';
  return 'text-red-600';
}

function isGroupMatchingActiveModel(groupName: string, activeModel: AgyModelOption): boolean {
  const lowerGroup = groupName.toLowerCase();
  const lowerModel = activeModel.toLowerCase();
  if (lowerModel.includes('argon')) return lowerGroup.includes('argon');
  if (lowerModel.includes('claude') || lowerModel.includes('gpt')) {
    return lowerGroup.includes('claude') || lowerGroup.includes('gpt');
  }
  return lowerGroup.includes('gemini') && !lowerGroup.includes('argon');
}

export function getActiveQuotaSummary(
  usage: AgyUsageData | null,
  activeModel: AgyModelOption
): { fiveHourPct?: number; weeklyPct?: number; group?: AgyQuotaGroup } {
  if (!usage?.ok || !usage.groups?.length) return {};
  const group =
    usage.groups.find((g) => isGroupMatchingActiveModel(g.name, activeModel)) ||
    usage.groups[0];
  if (!group) return {};
  const b5 = group.buckets.find((b) => b.window === '5h');
  const bw = group.buckets.find((b) => b.window === 'weekly');
  return {
    group,
    fiveHourPct: b5 ? Math.round(b5.remaining_fraction * 100) : undefined,
    weeklyPct: bw ? Math.round(bw.remaining_fraction * 100) : undefined,
  };
}

interface AgyQuotaPillProps {
  usage: AgyUsageData | null;
  loading?: boolean;
  activeModel: AgyModelOption;
  onClick: () => void;
}

export const AgyQuotaPill: React.FC<AgyQuotaPillProps> = ({
  usage,
  loading,
  activeModel,
  onClick,
}) => {
  const { fiveHourPct, weeklyPct } = getActiveQuotaSummary(usage, activeModel);
  const primaryPct = fiveHourPct ?? weeklyPct;

  return (
    <button
      type="button"
      onClick={onClick}
      title="View Antigravity (agy) model quota & reset timers"
      className="flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] border border-black/[0.08] text-xs font-medium text-[#1D1D1F] transition shrink-0"
    >
      {loading && primaryPct === undefined ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#86868B]" />
      ) : (
        <Activity
          className={`w-3.5 h-3.5 ${
            primaryPct === undefined
              ? 'text-[#86868B]'
              : primaryPct >= 50
                ? 'text-emerald-600'
                : primaryPct >= 20
                  ? 'text-amber-600'
                  : 'text-red-600'
          }`}
        />
      )}

      {primaryPct !== undefined ? (
        <div className="flex items-center gap-2">
          <div className="w-10 h-1.5 rounded-full bg-black/[0.1] overflow-hidden">
            <div
              style={{ width: `${Math.max(0, Math.min(100, primaryPct))}%` }}
              className={`h-full rounded-full transition-all duration-300 ${getQuotaBarColor(primaryPct)}`}
            />
          </div>
          <span className="font-mono text-[11px] font-semibold">
            {fiveHourPct !== undefined && weeklyPct !== undefined
              ? `${fiveHourPct}% · ${weeklyPct}%`
              : `${primaryPct}%`}
          </span>
        </div>
      ) : (
        <span className="text-[11px] text-[#86868B]">Agy Quota</span>
      )}
    </button>
  );
};

interface AgyQuotaPanelProps {
  usage: AgyUsageData | null;
  loading: boolean;
  activeModel: AgyModelOption;
  onRefresh: () => void;
  onSelectModel?: (model: AgyModelOption) => void;
}

export const AgyQuotaPanel: React.FC<AgyQuotaPanelProps> = ({
  usage,
  loading,
  activeModel,
  onRefresh,
  onSelectModel,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[#1D1D1F]">Model Quotas</h4>
          <p className="text-[11px] text-[#86868B] mt-0.5">
            Live remaining fuel limits from Antigravity CLI (<code className="font-mono">/usage</code>).
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E8E8ED] border border-black/[0.08] text-xs font-medium text-[#1D1D1F] disabled:opacity-50 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {!usage?.ok && !loading && (
        <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-4 text-xs text-[#86868B]">
          {usage?.error || 'Could not load Antigravity quota right now. Click Refresh to retry.'}
        </div>
      )}

      {loading && (!usage || usage.groups.length === 0) && (
        <div className="rounded-2xl border border-black/[0.08] bg-[#F5F5F7] p-6 flex items-center justify-center gap-2 text-xs text-[#86868B]">
          <Loader2 className="w-4 h-4 animate-spin text-[#1D1D1F]" />
          <span>Fetching Antigravity quotas...</span>
        </div>
      )}

      {usage?.groups && usage.groups.length > 0 && (
        <div className="space-y-3">
          {usage.groups.map((group) => {
            const isActivePool = isGroupMatchingActiveModel(group.name, activeModel);
            return (
              <div
                key={group.name}
                className={`rounded-2xl border p-4 space-y-3 transition ${
                  isActivePool
                    ? 'bg-white border-[#1D1D1F]/30 shadow-[0_2px_10px_rgba(0,0,0,0.04)]'
                    : 'bg-[#F5F5F7]/70 border-black/[0.06]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#1D1D1F]">
                        {group.name}
                      </span>
                      {isActivePool && (
                        <span className="px-2 py-0.5 rounded-full bg-[#1D1D1F] text-white text-[10px] font-medium">
                          Active Pool
                        </span>
                      )}
                    </div>
                    {group.description && (
                      <p className="text-[11px] text-[#86868B] mt-0.5 leading-snug">
                        {group.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {group.buckets.map((bucket) => {
                    const pct = Math.max(
                      0,
                      Math.min(100, Math.round(bucket.remaining_fraction * 100))
                    );
                    const resetLabel = formatTimeUntilReset(bucket.reset_time);
                    return (
                      <div key={bucket.id} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[#1D1D1F]">{bucket.name}</span>
                          <div className="flex items-center gap-2">
                            {resetLabel && (
                              <span className="text-[10px] text-[#86868B]">{resetLabel}</span>
                            )}
                            <span
                              className={`font-mono font-semibold ${getQuotaTextColor(pct)}`}
                            >
                              {pct}%
                            </span>
                          </div>
                        </div>
                        {/* Antigravity-style inverted fuel gauge bar */}
                        <div className="w-full h-2 rounded-full bg-black/[0.08] overflow-hidden">
                          <div
                            style={{ width: `${pct}%` }}
                            className={`h-full rounded-full transition-all duration-300 ${getQuotaBarColor(pct)}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {onSelectModel && (
        <div className="rounded-2xl border border-black/[0.06] bg-[#F5F5F7] p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1D1D1F]">
            <Sparkles className="w-3.5 h-3.5 text-[#86868B]" />
            <span>Quick Switch Checking Model</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'gemini-3.8-flash-medium', label: 'Flash Medium (Fastest)' },
                { id: 'gemini-4-hydrogen-low', label: 'Hydrogen Low' },
                { id: 'gemini-4-hydrogen-medium', label: 'Hydrogen Medium' },
                { id: 'gemini-4-hydrogen-high', label: 'Hydrogen High' },
              ] as Array<{ id: AgyModelOption; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectModel(opt.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                  activeModel === opt.id
                    ? 'bg-[#1D1D1F] text-white'
                    : 'bg-white border border-black/[0.08] text-[#1D1D1F] hover:bg-[#E8E8ED]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

interface AgyQuotaModalProps {
  usage: AgyUsageData | null;
  loading: boolean;
  activeModel: AgyModelOption;
  onRefresh: () => void;
  onSelectModel?: (model: AgyModelOption) => void;
  onClose: () => void;
}

export const AgyQuotaModal: React.FC<AgyQuotaModalProps> = ({
  usage,
  loading,
  activeModel,
  onRefresh,
  onSelectModel,
  onClose,
}) => {
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/25 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88vh] bg-white rounded-3xl border border-black/[0.08] shadow-[0_24px_60px_rgba(0,0,0,0.16)] flex flex-col overflow-hidden text-[#1D1D1F]"
      >
        <div className="px-5 py-4 bg-[#F5F5F7] border-b border-black/[0.06] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-[#1D1D1F]" />
            <h3 className="text-sm font-semibold text-[#1D1D1F]">Antigravity Usage & Quotas</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-black/[0.06] text-[#86868B] hover:text-[#1D1D1F] transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          <AgyQuotaPanel
            usage={usage}
            loading={loading}
            activeModel={activeModel}
            onRefresh={onRefresh}
            onSelectModel={onSelectModel}
          />
        </div>
      </div>
    </div>
  );
};
