import React, { useMemo } from 'react';
import { Grid3X3, Shuffle } from 'lucide-react';
import { JobdeskItem, ScheduleAssignment, ShiftMasterItem } from '../../types';
import { parseLocalDate } from '../../utils/dateUtils';
import { getContrastTextColor } from '../../utils/codeStyles';

interface DailyRowLike {
  day: { iso: string; dayNumber: number; dayName: string };
  shiftCounts: Record<string, number>;
}

interface AnalyticsCoverageHeatmapProps {
  dailyData: DailyRowLike[];
  workingShifts: ShiftMasterItem[];
  periodSchedules: ScheduleAssignment[];
  jobdesks: JobdeskItem[];
  periodLabel: string;
}

const WEEKDAYS = [
  { idx: 1, label: 'Mon' },
  { idx: 2, label: 'Tue' },
  { idx: 3, label: 'Wed' },
  { idx: 4, label: 'Thu' },
  { idx: 5, label: 'Fri' },
  { idx: 6, label: 'Sat' },
  { idx: 0, label: 'Sun' },
];

export const AnalyticsCoverageHeatmap: React.FC<AnalyticsCoverageHeatmapProps> = ({
  dailyData,
  workingShifts,
  periodSchedules,
  jobdesks,
  periodLabel,
}) => {
  const heatmap = useMemo(() => {
    const dayTotals = new Map<number, number>();
    const cellSums = new Map<string, number>();

    dailyData.forEach((row) => {
      const wd = parseLocalDate(row.day.iso).getDay();
      dayTotals.set(wd, (dayTotals.get(wd) || 0) + 1);
      workingShifts.forEach((sh) => {
        const key = `${sh.code}::${wd}`;
        cellSums.set(key, (cellSums.get(key) || 0) + (row.shiftCounts[sh.code] || 0));
      });
    });

    let maxAvg = 0;
    const grid = workingShifts.map((sh) => {
      const cells = WEEKDAYS.map((wd) => {
        const nDays = dayTotals.get(wd.idx) || 0;
        const avg = nDays > 0 ? (cellSums.get(`${sh.code}::${wd.idx}`) || 0) / nDays : 0;
        if (avg > maxAvg) maxAvg = avg;
        return { wd: wd.label, avg };
      });
      return { shift: sh, cells };
    });

    return { grid, maxAvg: Math.max(1, maxAvg) };
  }, [dailyData, workingShifts]);

  const rotationStats = useMemo(() => {
    return jobdesks.map((jd) => {
      const items = periodSchedules.filter((s) => s.jobdeskCode === jd.code);
      const counts = new Map<string, { name: string; count: number }>();
      items.forEach((s) => {
        const key = s.employeeId || s.employeeName;
        const prev = counts.get(key);
        if (prev) prev.count += 1;
        else counts.set(key, { name: s.employeeName, count: 1 });
      });
      const ranked = Array.from(counts.values()).sort((a, b) => b.count - a.count);
      const total = items.length;
      const top = ranked[0] || null;
      const topSharePct = top && total > 0 ? Math.round((top.count / total) * 100) : 0;
      const isConcentrated = total >= 4 && topSharePct >= 45;
      return {
        jobdesk: jd,
        total,
        uniqueCount: ranked.length,
        top,
        topSharePct,
        isConcentrated,
      };
    });
  }, [jobdesks, periodSchedules]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 1. Coverage Heatmap (Weekday x Shift) */}
      <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
          <Grid3X3 className="w-4 h-4 text-[#E5B800] shrink-0" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
              Coverage Heatmap (Weekday × Shift)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Period {periodLabel} • Average employees scheduled per shift by day of week
            </p>
          </div>
        </div>

        {heatmap.grid.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 italic">
            No shift data to render heatmap.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[11px] border-separate border-spacing-1">
              <thead>
                <tr>
                  <th className="text-left text-[10px] font-bold text-slate-400 px-1.5 py-1">Shift</th>
                  {WEEKDAYS.map((wd) => (
                    <th key={wd.label} className="text-[10px] font-bold text-slate-500 dark:text-gray-400 py-1">
                      {wd.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {heatmap.grid.map(({ shift, cells }) => (
                  <tr key={shift.code}>
                    <td className="text-left pr-2 py-1 whitespace-nowrap">
                      <span
                        style={{
                          backgroundColor: shift.color || '#0284C7',
                          color: shift.textColor || getContrastTextColor(shift.color || '#0284C7'),
                        }}
                        className="px-2 py-0.5 rounded-md font-mono text-[10px] font-black"
                      >
                        {shift.code}
                      </span>
                    </td>
                    {cells.map((c) => {
                      const ratio = c.avg / heatmap.maxAvg;
                      const alpha = c.avg === 0 ? 0.04 : 0.14 + ratio * 0.72;
                      return (
                        <td
                          key={`${shift.code}-${c.wd}`}
                          title={`${shift.code} on ${c.wd}: avg ${c.avg.toFixed(1)} employees`}
                          style={{
                            backgroundColor:
                              c.avg === 0
                                ? undefined
                                : `rgba(249, 201, 0, ${alpha.toFixed(2)})`,
                          }}
                          className={`py-2 px-1 rounded-lg font-mono font-bold ${
                            c.avg === 0
                              ? 'bg-slate-100/70 dark:bg-white/[0.04] text-slate-400 dark:text-zinc-600'
                              : ratio > 0.55
                              ? 'text-[#111111]'
                              : 'text-slate-800 dark:text-white'
                          }`}
                        >
                          {c.avg.toFixed(1)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Jobdesk Rotation & Concentration */}
      <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-white/10 pb-3">
          <Shuffle className="w-4 h-4 text-[#E5B800] shrink-0" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
              Jobdesk Rotation &amp; Concentration
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Checks rotation diversity and single-person dependency per jobdesk
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {rotationStats.map((st) => (
            <div
              key={st.jobdesk.code}
              className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    style={{
                      backgroundColor: st.jobdesk.color || '#0284C7',
                      color: st.jobdesk.textColor || getContrastTextColor(st.jobdesk.color || '#0284C7'),
                    }}
                    className="px-2.5 py-0.5 rounded-lg font-mono text-[10.5px] font-black shrink-0"
                  >
                    {st.jobdesk.code}
                  </span>
                  <span className="text-xs font-bold text-slate-700 dark:text-gray-200 truncate">
                    {st.jobdesk.name}
                  </span>
                </div>
                <span className="text-[10.5px] font-mono font-bold text-slate-500 dark:text-gray-400 shrink-0">
                  {st.uniqueCount} rotated • {st.total} shifts
                </span>
              </div>

              {st.top ? (
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-600 dark:text-gray-300 truncate">
                    Most assigned: <strong className="text-[#0F172A] dark:text-white">{st.top.name}</strong> ({st.top.count}×)
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold shrink-0 ${
                      st.isConcentrated
                        ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {st.topSharePct}% share {st.isConcentrated ? '• High' : '• Balanced'}
                  </span>
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 italic">No assignments in this period.</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
