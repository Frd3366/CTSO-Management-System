import React, { useMemo } from 'react';
import { Scale, Flame, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ScheduleAssignment, ShiftMasterItem } from '../../types';
import { detectClopeningConflicts, detectConsecutiveWorkStreaks } from '../../utils/scheduleRules';
import { formatDateDMY } from '../../utils/dateUtils';

interface EmployeeFairnessInput {
  id: string;
  name: string;
  workingDays: number;
  holidayWork: number;
  nightShifts: number;
}

interface AnalyticsFairnessFatiguePanelProps {
  employeesData: EmployeeFairnessInput[];
  periodSchedules: ScheduleAssignment[];
  shifts: ShiftMasterItem[];
  periodLabel: string;
}

export const AnalyticsFairnessFatiguePanel: React.FC<AnalyticsFairnessFatiguePanelProps> = ({
  employeesData,
  periodSchedules,
  shifts,
  periodLabel,
}) => {
  const fairness = useMemo(() => {
    const active = employeesData.filter((e) => e.workingDays > 0);
    const n = active.length || 1;
    const avgNight = active.reduce((s, e) => s + e.nightShifts, 0) / n;
    const avgHoliday = active.reduce((s, e) => s + e.holidayWork, 0) / n;

    const ranked = [...active]
      .map((e) => {
        const nightRatio = avgNight > 0 ? e.nightShifts / avgNight : 0;
        const holidayRatio = avgHoliday > 0 ? e.holidayWork / avgHoliday : 0;
        const isHighNight = e.nightShifts >= 2 && nightRatio >= 1.45;
        const isHighHoliday = e.holidayWork >= 2 && holidayRatio >= 1.45;
        return { ...e, isHighNight, isHighHoliday, score: e.nightShifts * 2 + e.holidayWork * 2 + e.workingDays * 0.2 };
      })
      .sort((a, b) => b.score - a.score || b.nightShifts - a.nightShifts);

    return { avgNight, avgHoliday, ranked };
  }, [employeesData]);

  const clopenings = useMemo(
    () => detectClopeningConflicts(periodSchedules, shifts, undefined, 9),
    [periodSchedules, shifts]
  );

  const streaks = useMemo(
    () => detectConsecutiveWorkStreaks(periodSchedules, shifts, 7),
    [periodSchedules, shifts]
  );

  const maxNight = Math.max(1, ...fairness.ranked.map((r) => r.nightShifts));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. Shift Fairness & Workload Balance */}
      <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#E5B800] shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
                Shift Fairness &amp; Workload Balance
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-gray-400">
                Period {periodLabel} • Team avg: {fairness.avgNight.toFixed(1)} night, {fairness.avgHoliday.toFixed(1)} holiday duty
              </p>
            </div>
          </div>
        </div>

        {fairness.ranked.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 italic">
            No working shift data in this period.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
            {fairness.ranked.slice(0, 10).map((row) => (
              <div key={row.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-slate-800 dark:text-gray-100 truncate">
                      {row.name}
                    </span>
                    {(row.isHighNight || row.isHighHoliday) && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[9px] font-bold shrink-0">
                        Above Avg
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 font-mono text-[10.5px] shrink-0">
                    <span className="text-violet-600 dark:text-violet-400 font-bold">
                      {row.nightShifts} Night
                    </span>
                    <span className="text-amber-600 dark:text-amber-400 font-bold">
                      {row.holidayWork} Holiday
                    </span>
                    <span className="text-slate-500 dark:text-gray-400">
                      {row.workingDays}d
                    </span>
                  </div>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      row.isHighNight ? 'bg-amber-500' : 'bg-violet-500'
                    }`}
                    style={{ width: `${Math.max(row.nightShifts > 0 ? 8 : 0, (row.nightShifts / maxNight) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Fatigue & Consecutive Workdays Tracker */}
      <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
                Fatigue &amp; Consecutive Workdays
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-gray-400">
                Detects &gt; 6 consecutive working days without OFF &amp; &lt; 9h rest turnarounds
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-gray-400 shrink-0">
            {streaks.length + clopenings.length} alerts
          </span>
        </div>

        {streaks.length === 0 && clopenings.length === 0 ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-center">
            <CheckCircle2 className="w-7 h-7 text-emerald-500" aria-hidden="true" />
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
              Healthy Roster — No Fatigue Alerts
            </div>
            <p className="text-[11px] text-slate-500 dark:text-gray-400 max-w-xs">
              No employee works more than 6 consecutive days or has a short-rest shift turnaround in this period.
            </p>
          </div>
        ) : (
          <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1">
            {streaks.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Consecutive Work Streaks (&gt; 6 days)
                </div>
                {streaks.map((st) => (
                  <div
                    key={`streak-${st.employeeId}-${st.startDate}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/40 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-white truncate">{st.employeeName}</div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                        {formatDateDMY(st.startDate)} → {formatDateDMY(st.endDate)}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white font-mono text-[10px] font-black shrink-0">
                      {st.streakDays}d streak
                    </span>
                  </div>
                ))}
              </div>
            )}

            {clopenings.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                  <span>Short Rest Turnarounds (&lt; 9h)</span>
                </div>
                {clopenings.slice(0, 8).map((c) => (
                  <div
                    key={`clop-${c.employeeId}-${c.prevDate}-${c.nextDate}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/80 dark:border-rose-800/40 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-white truncate">{c.employeeName}</div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                        {c.prevShift} ({formatDateDMY(c.prevDate)}) → {c.nextShift} ({formatDateDMY(c.nextDate)})
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-mono text-[10px] font-black shrink-0">
                      {c.restHours}h rest
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
