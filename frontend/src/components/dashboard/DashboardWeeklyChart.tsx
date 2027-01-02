import React, { useMemo, useState } from 'react';
import { BarChart3, CalendarRange, TrendingDown, TrendingUp } from 'lucide-react';
import {
  EmployeeItem,
  JobdeskItem,
  LeaveRecord,
  RosterChangeRequest,
  ScheduleAssignment,
  ShiftMasterItem
} from '../../types';
import { isOffShiftCode } from '../../utils/codeStyles';
import { formatLocalDateIso, parseLocalDate } from '../../utils/dateUtils';

type WeeklyTab = 'shift' | 'jobdesk' | 'off_requests' | 'hub';

interface SeriesItem {
  key: string;
  label: string;
  color: string;
}

interface DayBucket {
  iso: string;
  dayShort: string;
  dayNum: string;
  monthShort: string;
  isSelected: boolean;
  isWeekend: boolean;
  counts: Record<string, number>;
  total: number;
  pendingCount: number;
}

export interface DashboardWeeklyChartProps {
  selectedDate: string;
  onSelectDate: (isoDate: string) => void;
  locationFilter: 'All' | 'Badung' | 'Denpasar';
  schedules: ScheduleAssignment[];
  employees: EmployeeItem[];
  empMap: Map<string, EmployeeItem>;
  shifts: ShiftMasterItem[];
  jobdesks: JobdeskItem[];
  requests: RosterChangeRequest[];
  leaves: LeaveRecord[];
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getMondayOfWeek(isoDate: string): Date {
  const d = parseLocalDate(isoDate);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function buildWeekDays(monday: Date, selectedDate: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = formatLocalDateIso(d);
    return {
      iso,
      dayShort: DAY_NAMES[d.getDay()],
      dayNum: String(d.getDate()),
      monthShort: MONTH_NAMES[d.getMonth()],
      isSelected: iso === selectedDate,
      isWeekend: d.getDay() === 0 || d.getDay() === 6
    };
  });
}

function normalizeOffCategory(shiftCode: string): string {
  const c = (shiftCode || '').trim().toLowerCase();
  if (c.includes('cuti')) return 'Cuti';
  if (c.includes('ijin') || c.includes('izin')) return 'Ijin';
  if (c.includes('sakit')) return 'Sakit';
  return 'OFF';
}

export const DashboardWeeklyChart: React.FC<DashboardWeeklyChartProps> = ({
  selectedDate,
  onSelectDate,
  locationFilter,
  schedules,
  empMap,
  shifts,
  jobdesks,
  requests,
  leaves
}) => {
  const [activeTab, setActiveTab] = useState<WeeklyTab>('shift');
  const [hoveredIso, setHoveredIso] = useState<string | null>(null);

  const {
    weekLabel,
    series,
    buckets,
    maxTotal,
    avgOnDuty,
    wowDeltaPct,
    gapDaysCount
  } = useMemo(() => {
    const monday = getMondayOfWeek(selectedDate);
    const days = buildWeekDays(monday, selectedDate);
    const daySet = new Set(days.map((d) => d.iso));

    // Previous week for WoW comparison
    const prevMonday = new Date(monday);
    prevMonday.setDate(monday.getDate() - 7);
    const prevDays = buildWeekDays(prevMonday, '');
    const prevDaySet = new Set(prevDays.map((d) => d.iso));

    const first = days[0];
    const last = days[6];
    const label =
      first.monthShort === last.monthShort
        ? `${first.dayNum}–${last.dayNum} ${last.monthShort}`
        : `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort}`;

    const resolveHub = (s: ScheduleAssignment): 'Badung' | 'Denpasar' => {
      const emp = empMap.get(s.employeeId) || empMap.get(s.employeeCode);
      const raw = (s.location || emp?.defaultLocation || 'Badung').trim().toLowerCase();
      return raw === 'denpasar' ? 'Denpasar' : 'Badung';
    };

    const matchesHub = (s: ScheduleAssignment) => {
      if (activeTab === 'hub' || locationFilter === 'All') return true;
      return resolveHub(s) === locationFilter;
    };

    const weekSchedules = schedules.filter((s) => daySet.has(s.date) && matchesHub(s));
    const prevWeekOnDuty = schedules.filter(
      (s) => prevDaySet.has(s.date) && matchesHub(s) && !isOffShiftCode(s.shiftCode, shifts)
    ).length;

    const currentWeekOnDuty = weekSchedules.filter((s) => !isOffShiftCode(s.shiftCode, shifts)).length;
    const avg = currentWeekOnDuty / 7;
    const delta =
      prevWeekOnDuty > 0
        ? Math.round(((currentWeekOnDuty - prevWeekOnDuty) / prevWeekOnDuty) * 100)
        : null;

    // Pending requests & leaves touching each date in the week
    const pendingByDate: Record<string, number> = {};
    (requests || []).forEach((r) => {
      if (r.status !== 'Pending Approval') return;
      const start = r.workDate;
      const end = r.endDate || r.workDate;
      days.forEach((d) => {
        if ((d.iso >= start && d.iso <= end) || (r.swapDate && d.iso === r.swapDate)) {
          pendingByDate[d.iso] = (pendingByDate[d.iso] || 0) + 1;
        }
      });
    });
    (leaves || []).forEach((l) => {
      if (l.status !== 'Pending') return;
      days.forEach((d) => {
        if (d.iso >= l.startDate && d.iso <= l.endDate) {
          pendingByDate[d.iso] = (pendingByDate[d.iso] || 0) + 1;
        }
      });
    });

    // Coverage gap days (days with >=1 on-duty staff where at least 1 active jobdesk has 0 staff)
    const activeJobdesks = jobdesks.filter((j) => j.status === 'active');
    let gapDays = 0;
    if (activeJobdesks.length > 0) {
      days.forEach((d) => {
        const dayOnDuty = weekSchedules.filter(
          (s) => s.date === d.iso && !isOffShiftCode(s.shiftCode, shifts)
        );
        if (dayOnDuty.length === 0) return;
        const coveredCodes = new Set(
          dayOnDuty.map((s) => (s.jobdeskCode || '').trim().toUpperCase()).filter(Boolean)
        );
        const hasGap = activeJobdesks.some((j) => !coveredCodes.has(j.code.trim().toUpperCase()));
        if (hasGap) gapDays += 1;
      });
    }

    // Build series definition per tab
    let nextSeries: SeriesItem[] = [];
    if (activeTab === 'shift') {
      const workShifts = shifts.filter((sh) => !isOffShiftCode(sh.code, shifts));
      nextSeries = workShifts.map((sh) => ({
        key: sh.code,
        label: sh.code,
        color: sh.color || '#0284C7'
      }));
    } else if (activeTab === 'jobdesk') {
      nextSeries = [
        ...activeJobdesks.map((jd) => ({
          key: jd.code,
          label: jd.code,
          color: jd.color || '#0284C7'
        })),
        { key: '__NONE__', label: 'No Jobdesk', color: '#94A3B8' }
      ];
    } else if (activeTab === 'off_requests') {
      nextSeries = [
        { key: 'OFF', label: 'OFF', color: '#E11D48' },
        { key: 'Cuti', label: 'Cuti', color: '#7C3AED' },
        { key: 'Ijin', label: 'Ijin', color: '#D97706' },
        { key: 'Sakit', label: 'Sakit', color: '#DB2777' }
      ];
    } else {
      nextSeries = [
        { key: 'Badung', label: 'Badung', color: '#F59E0B' },
        { key: 'Denpasar', label: 'Denpasar', color: '#0284C7' }
      ];
    }

    const nextBuckets: DayBucket[] = days.map((d) => {
      const counts: Record<string, number> = {};
      const dayItems = weekSchedules.filter((s) => s.date === d.iso);

      dayItems.forEach((s) => {
        const isOff = isOffShiftCode(s.shiftCode, shifts);
        if (activeTab === 'shift') {
          if (isOff) return;
          counts[s.shiftCode] = (counts[s.shiftCode] || 0) + 1;
        } else if (activeTab === 'jobdesk') {
          if (isOff) return;
          const code = (s.jobdeskCode || '').trim() || '__NONE__';
          counts[code] = (counts[code] || 0) + 1;
        } else if (activeTab === 'off_requests') {
          if (!isOff) return;
          const cat = normalizeOffCategory(s.shiftCode);
          counts[cat] = (counts[cat] || 0) + 1;
        } else {
          if (isOff) return;
          const hub = resolveHub(s);
          counts[hub] = (counts[hub] || 0) + 1;
        }
      });

      const total = nextSeries.reduce((acc, item) => acc + (counts[item.key] || 0), 0);
      return {
        ...d,
        counts,
        total,
        pendingCount: pendingByDate[d.iso] || 0
      };
    });

    // Drop __NONE__ from Jobdesk legend if nobody is unassigned all week
    if (
      activeTab === 'jobdesk' &&
      nextBuckets.every((b) => (b.counts.__NONE__ || 0) === 0)
    ) {
      nextSeries = nextSeries.filter((s) => s.key !== '__NONE__');
    }

    const maxVal = Math.max(1, ...nextBuckets.map((b) => b.total));

    return {
      weekLabel: label,
      series: nextSeries,
      buckets: nextBuckets,
      maxTotal: maxVal,
      avgOnDuty: avg,
      wowDeltaPct: delta,
      gapDaysCount: gapDays
    };
  }, [selectedDate, locationFilter, schedules, empMap, shifts, jobdesks, requests, leaves, activeTab]);

  const hoveredBucket = useMemo(
    () => (hoveredIso ? buckets.find((b) => b.iso === hoveredIso) || null : null),
    [hoveredIso, buckets]
  );

  const tabs: Array<{ id: WeeklyTab; label: string }> = [
    { id: 'shift', label: 'Shift' },
    { id: 'jobdesk', label: 'Jobdesk' },
    { id: 'off_requests', label: 'Off & Leaves' },
    { id: 'hub', label: 'Hub' }
  ];

  return (
    <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-5">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-black text-[#0F172A] dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
              <span>Weekly Operations Overview</span>
            </h2>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 font-mono">
              <CalendarRange className="w-3 h-3" aria-hidden="true" />
              {weekLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              Avg On-Duty:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {avgOnDuty.toFixed(1)}/day
              </strong>
            </span>
            {wowDeltaPct !== null && (
              <span
                className={`inline-flex items-center gap-0.5 font-bold font-mono ${
                  wowDeltaPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {wowDeltaPct >= 0 ? (
                  <TrendingUp className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <TrendingDown className="w-3 h-3" aria-hidden="true" />
                )}
                {wowDeltaPct >= 0 ? `+${wowDeltaPct}%` : `${wowDeltaPct}%`} vs prev week
              </span>
            )}
            <span>
              Jobdesk Coverage:{' '}
              <strong
                className={
                  gapDaysCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
              >
                {gapDaysCount > 0 ? `${gapDaysCount} gap day${gapDaysCount > 1 ? 's' : ''}` : 'Full'}
              </strong>
            </span>
            <span className="hidden sm:inline text-slate-400 dark:text-slate-500">
              • Click a day to jump
            </span>
          </div>
        </div>

        {/* Tab Switcher */}
        <div
          className="flex items-center p-1 rounded-xl bg-slate-100/80 dark:bg-white/5 self-start lg:self-auto"
          role="tablist"
          aria-label="Weekly chart category"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                    : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Stacked Column Chart (7 Days) */}
      <div className="relative pt-4">
        <div className="grid grid-cols-7 gap-2 sm:gap-4 items-end h-52">
          {buckets.map((bucket) => {
            const nonZeroSegments = series.filter((s) => (bucket.counts[s.key] || 0) > 0);
            const barHeightPct = bucket.total > 0 ? Math.max(8, (bucket.total / maxTotal) * 100) : 0;

            return (
              <button
                key={bucket.iso}
                type="button"
                onClick={() => onSelectDate(bucket.iso)}
                onMouseEnter={() => setHoveredIso(bucket.iso)}
                onMouseLeave={() => setHoveredIso((prev) => (prev === bucket.iso ? null : prev))}
                onFocus={() => setHoveredIso(bucket.iso)}
                onBlur={() => setHoveredIso((prev) => (prev === bucket.iso ? null : prev))}
                className={`group h-full flex flex-col items-center justify-end gap-1.5 rounded-xl px-1.5 py-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD416] ${
                  bucket.isSelected
                    ? 'bg-amber-50/80 dark:bg-[#FFD416]/10'
                    : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                }`}
                title={`View ${bucket.dayShort}, ${bucket.dayNum} ${bucket.monthShort}`}
              >
                {/* Top Value + Pending Badge */}
                <div className="flex flex-col items-center gap-0.5 shrink-0">
                  {activeTab === 'off_requests' && bucket.pendingCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] font-extrabold bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono">
                      +{bucket.pendingCount} req
                    </span>
                  )}
                  <span
                    className={`text-[11px] font-mono font-extrabold ${
                      bucket.total > 0
                        ? 'text-slate-700 dark:text-slate-200'
                        : 'text-slate-300 dark:text-slate-600'
                    }`}
                  >
                    {bucket.total}
                  </span>
                </div>

                {/* Stacked Column Track */}
                <div className="w-full max-w-[44px] flex-1 flex items-end justify-center">
                  {bucket.total === 0 ? (
                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/10" />
                  ) : (
                    <div
                      style={{ height: `${barHeightPct}%` }}
                      className="w-full flex flex-col-reverse overflow-hidden transition-all duration-300 group-hover:opacity-90"
                    >
                      {nonZeroSegments.map((seg, segIdx) => {
                        const val = bucket.counts[seg.key] || 0;
                        const segPct = (val / bucket.total) * 100;
                        const isBottom = segIdx === 0;
                        const isTop = segIdx === nonZeroSegments.length - 1;
                        return (
                          <div
                            key={seg.key}
                            style={{
                              height: `${segPct}%`,
                              backgroundColor: seg.color
                            }}
                            className={`w-full transition-all ${
                              isTop ? 'rounded-t-lg' : ''
                            } ${isBottom ? 'rounded-b-lg' : ''}`}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Day X-Axis Label */}
                <div className="text-center leading-tight shrink-0 pt-0.5">
                  <div
                    className={`text-[10px] font-bold uppercase ${
                      bucket.isSelected
                        ? 'text-amber-700 dark:text-[#FFD416]'
                        : bucket.isWeekend
                        ? 'text-rose-500 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {bucket.dayShort}
                  </div>
                  <div
                    className={`text-[11px] font-mono font-extrabold ${
                      bucket.isSelected
                        ? 'text-[#0F172A] dark:text-white'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {bucket.dayNum}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Dynamic Breakdown Bar on Hover/Focus (zero layout shift) */}
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 min-h-[28px]">
          {hoveredBucket ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              <span className="font-extrabold text-slate-800 dark:text-white">
                {hoveredBucket.dayShort}, {hoveredBucket.dayNum} {hoveredBucket.monthShort}:
              </span>
              {series
                .filter((s) => (hoveredBucket.counts[s.key] || 0) > 0)
                .map((s) => (
                  <span key={s.key} className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                    <span>{s.label}:</span>
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {hoveredBucket.counts[s.key]}
                    </strong>
                  </span>
                ))}
              {hoveredBucket.total === 0 && (
                <span className="text-slate-400 italic">No records</span>
              )}
              {activeTab === 'off_requests' && hoveredBucket.pendingCount > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-bold font-mono">
                  • {hoveredBucket.pendingCount} pending request(s)
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              {series.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="font-medium">{s.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
