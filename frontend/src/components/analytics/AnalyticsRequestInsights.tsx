import React, { useMemo } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { LeaveRecord, RosterChangeRequest } from '../../types';
import { parseLocalDate } from '../../utils/dateUtils';

interface AnalyticsRequestInsightsProps {
  requests: RosterChangeRequest[];
  leaves: LeaveRecord[];
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const AnalyticsRequestInsights: React.FC<AnalyticsRequestInsightsProps> = ({
  requests,
  leaves,
  periodStart,
  periodEnd,
  periodLabel,
}) => {
  const stats = useMemo(() => {
    const scopedReqs = requests.filter((r) => r.workDate && r.workDate >= periodStart && r.workDate <= periodEnd);
    const scopedLeaves = leaves.filter((l) => {
      const s = l.startDate || '';
      const e = l.endDate || s;
      return Boolean(s) && e >= periodStart && s <= periodEnd;
    });

    let approved = 0;
    let rejected = 0;
    let pending = 0;
    const byWeekday = [0, 0, 0, 0, 0, 0, 0];

    scopedReqs.forEach((r) => {
      if (r.status === 'Approved') approved += 1;
      else if (r.status === 'Rejected') rejected += 1;
      else pending += 1;
      const d = parseLocalDate(r.workDate).getDay();
      byWeekday[d] += 1;
    });

    scopedLeaves.forEach((l) => {
      if (l.status === 'Approved') approved += 1;
      else if (l.status === 'Rejected' || l.status === 'Cancelled') rejected += 1;
      else pending += 1;
      if (l.startDate) {
        const d = parseLocalDate(l.startDate).getDay();
        byWeekday[d] += 1;
      }
    });

    const total = approved + rejected + pending;
    const maxDay = Math.max(1, ...byWeekday);
    return { approved, rejected, pending, total, byWeekday, maxDay };
  }, [requests, leaves, periodStart, periodEnd]);

  const approvedPct = stats.total > 0 ? Math.round((stats.approved / stats.total) * 100) : 0;
  const rejectedPct = stats.total > 0 ? Math.round((stats.rejected / stats.total) * 100) : 0;
  const pendingPct = stats.total > 0 ? Math.max(0, 100 - approvedPct - rejectedPct) : 0;

  return (
    <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-[#E5B800] shrink-0" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
              Request &amp; Leave Patterns
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Period {periodLabel} • Approval ratio and peak request weekdays
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-gray-400">
          {stats.total} total submissions
        </span>
      </div>

      {stats.total === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400 italic">
          No shift request or leave submissions in this period.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          {/* Approval Ratio */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-bold text-slate-600 dark:text-gray-300">
              Approval Status Ratio
            </div>
            <div className="w-full h-3.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden flex">
              {stats.approved > 0 && (
                <div style={{ width: `${approvedPct}%` }} className="bg-emerald-500 h-full" title={`Approved: ${stats.approved}`} />
              )}
              {stats.pending > 0 && (
                <div style={{ width: `${pendingPct}%` }} className="bg-amber-400 h-full" title={`Pending: ${stats.pending}`} />
              )}
              {stats.rejected > 0 && (
                <div style={{ width: `${rejectedPct}%` }} className="bg-rose-500 h-full" title={`Rejected: ${stats.rejected}`} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                Approved {stats.approved} ({approvedPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-bold">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400" />
                Pending {stats.pending} ({pendingPct}%)
              </span>
              <span className="inline-flex items-center gap-1.5 text-rose-700 dark:text-rose-400 font-bold">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
                Rejected {stats.rejected} ({rejectedPct}%)
              </span>
            </div>
          </div>

          {/* Peak Request Days */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-600 dark:text-gray-300">
              Peak Request Days (Mon–Sun)
            </div>
            <div className="grid grid-cols-7 gap-1.5 items-end h-16">
              {[1, 2, 3, 4, 5, 6, 0].map((dIdx) => {
                const cnt = stats.byWeekday[dIdx];
                const hPct = cnt > 0 ? Math.max(18, Math.round((cnt / stats.maxDay) * 100)) : 6;
                return (
                  <div key={DAY_LABELS[dIdx]} className="flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[9.5px] font-mono font-bold text-slate-600 dark:text-gray-300">
                      {cnt}
                    </span>
                    <div
                      style={{ height: `${hPct}%` }}
                      className={`w-full rounded-t-md transition-all ${
                        cnt === stats.maxDay && cnt > 0
                          ? 'bg-[#F9C900]'
                          : cnt > 0
                          ? 'bg-indigo-500/75 dark:bg-indigo-400/75'
                          : 'bg-slate-200 dark:bg-white/10'
                      }`}
                    />
                    <span className="text-[9.5px] font-bold text-slate-500 dark:text-gray-400">
                      {DAY_LABELS[dIdx]}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
