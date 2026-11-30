import React, { useMemo } from 'react';
import {
  Scale,
  Clock,
  AlertTriangle,
  Flame,
  CheckCircle2,
  Moon,
  Sun
} from 'lucide-react';
import {
  EmployeeItem,
  ScheduleAssignment,
  ShiftMasterItem,
  WorkLocation
} from '../../types';
import { isOffShiftCode } from '../../utils/codeStyles';
import { sortByEmployeeOrder } from '../../utils/employeeSort';
import { parseLocalDate, formatDateDMY } from '../../utils/dateUtils';

export interface FairnessFatigueTabProps {
  employees: EmployeeItem[];
  monthSchedules: ScheduleAssignment[];
  shifts: ShiftMasterItem[];
  holidays: Record<string, string>;
  monthName: string;
  locationFilter: 'All' | WorkLocation;
  searchQuery: string;
}

interface QuickTurnaroundAlert {
  fromDate: string;
  toDate: string;
  fromShift: string;
  toShift: string;
  restHours: number;
}

function parseMinutes(hhmm?: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function computeFairnessFatigueData({
  employees,
  monthSchedules,
  shifts,
  holidays,
  locationFilter,
  searchQuery
}: Omit<FairnessFatigueTabProps, 'monthName'>) {
  const shiftMap = new Map(shifts.map((s) => [s.code.toLowerCase(), s]));

  const getShiftInfo = (code: string) => {
    const sh = shiftMap.get((code || '').toLowerCase());
    const startMin = parseMinutes(sh?.startTime);
    const endMin = parseMinutes(sh?.endTime);
    const isOff = isOffShiftCode(code, shifts);
    let durationHours = 0;
    let absEndMin: number | null = null;
    if (!isOff) {
      if (startMin !== null && endMin !== null) {
        const isOvernight = (sh?.endDayOffset || 0) > 0 || endMin <= startMin;
        const totalEnd = endMin + (isOvernight ? 24 * 60 : 0);
        durationHours = Math.max(1, (totalEnd - startMin) / 60);
        absEndMin = totalEnd;
      } else {
        durationHours = 8;
      }
    }
    const lower = `${code} ${sh?.name || ''}`.toLowerCase();
    const isNight =
      !isOff &&
      (lower.includes('malam') ||
        lower.includes('night') ||
        (sh?.endDayOffset || 0) > 0 ||
        (startMin !== null && startMin >= 19 * 60));
    const isEarly = !isOff && startMin !== null && startMin <= 7 * 60 + 30;

    return { startMin, absEndMin, durationHours, isNight, isEarly, isOff };
  };

  const filteredEmployees = sortByEmployeeOrder(
    employees.filter((emp) => {
      if (locationFilter !== 'All' && emp.defaultLocation !== locationFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          emp.name.toLowerCase().includes(q) ||
          (emp.nickname || '').toLowerCase().includes(q) ||
          emp.employeeNo.toLowerCase().includes(q) ||
          (emp.role || '').toLowerCase().includes(q)
        );
      }
      return true;
    }),
    (emp) => emp.name,
    'default'
  );

  const rawRows = filteredEmployees.map((emp) => {
    const workingAssignments = monthSchedules
      .filter(
        (s) =>
          (s.employeeId === emp.id ||
            s.employeeId === emp.employeeNo ||
            s.employeeCode === emp.employeeNo) &&
          !isOffShiftCode(s.shiftCode, shifts)
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    let totalHours = 0;
    let nightCount = 0;
    let earlyCount = 0;
    let holidayWeekendCount = 0;

    let currentStreak = 0;
    let currentStreakStart = '';
    let maxStreak = 0;
    let streakStart = '';
    let streakEnd = '';
    const quickTurnarounds: QuickTurnaroundAlert[] = [];

    for (let i = 0; i < workingAssignments.length; i++) {
      const cur = workingAssignments[i];
      const info = getShiftInfo(cur.shiftCode);
      totalHours += info.durationHours;
      if (info.isNight) nightCount++;
      if (info.isEarly) earlyCount++;

      const curDateObj = parseLocalDate(cur.date);
      if (curDateObj.getDay() === 0 || Boolean(holidays[cur.date])) {
        holidayWeekendCount++;
      }

      if (i === 0) {
        currentStreak = 1;
        currentStreakStart = cur.date;
        maxStreak = 1;
        streakStart = cur.date;
        streakEnd = cur.date;
      } else {
        const prev = workingAssignments[i - 1];
        const prevDateObj = parseLocalDate(prev.date);
        const diffDays = Math.round((curDateObj.getTime() - prevDateObj.getTime()) / (1000 * 60 * 60 * 24));

        if (diffDays === 1) {
          currentStreak++;
          if (currentStreak > maxStreak) {
            maxStreak = currentStreak;
            streakStart = currentStreakStart;
            streakEnd = cur.date;
          }

          // Check rest hours between previous shift end & today's shift start
          const prevInfo = getShiftInfo(prev.shiftCode);
          if (prevInfo.absEndMin !== null && info.startMin !== null) {
            const restMinutes = 24 * 60 + info.startMin - prevInfo.absEndMin;
            const restHours = restMinutes / 60;
            if (restHours < 11) {
              quickTurnarounds.push({
                fromDate: prev.date,
                toDate: cur.date,
                fromShift: prev.shiftCode,
                toShift: cur.shiftCode,
                restHours
              });
            }
          }
        } else if (diffDays > 1) {
          currentStreak = 1;
          currentStreakStart = cur.date;
        }
      }
    }

    return {
      employee: emp,
      workingDays: workingAssignments.length,
      totalHours,
      nightCount,
      earlyCount,
      holidayWeekendCount,
      heavyTotal: nightCount + holidayWeekendCount,
      maxStreak,
      streakRange: maxStreak > 0 ? `${formatDateDMY(streakStart)} - ${formatDateDMY(streakEnd)}` : '-',
      hasStreakRisk: maxStreak > 6,
      quickTurnarounds
    };
  });

  const activeRows = rawRows.filter((r) => r.workingDays > 0);
  const totalTeamHours = rawRows.reduce((acc, r) => acc + r.totalHours, 0);
  const avgHours = activeRows.length > 0 ? activeRows.reduce((acc, r) => acc + r.totalHours, 0) / activeRows.length : 0;
  const avgHeavy = activeRows.length > 0 ? activeRows.reduce((acc, r) => acc + r.heavyTotal, 0) / activeRows.length : 0;
  const maxEmployeeHours = Math.max(1, ...rawRows.map((r) => r.totalHours), avgHours);

  const rows = rawRows.map((r) => {
    let fairnessStatus: 'Seimbang' | 'Beban Tinggi' | 'Beban Ringan' = 'Seimbang';
    if (r.totalHours > avgHours + 16 || r.heavyTotal > avgHeavy + 2) {
      fairnessStatus = 'Beban Tinggi';
    } else if (r.workingDays > 0 && r.totalHours < avgHours - 16) {
      fairnessStatus = 'Beban Ringan';
    }
    return { ...r, fairnessStatus };
  });

  const streakAlerts = rows.filter((r) => r.hasStreakRisk);
  const clopeningAlerts = rows.filter((r) => r.quickTurnarounds.length > 0);
  const totalQuickTurnarounds = clopeningAlerts.reduce((acc, r) => acc + r.quickTurnarounds.length, 0);

  return {
    rows,
    stats: {
      totalTeamHours,
      avgHours,
      maxEmployeeHours,
      streakRiskCount: streakAlerts.length,
      totalQuickTurnarounds,
      streakAlerts,
      clopeningAlerts
    }
  };
}

export const FairnessFatigueTab: React.FC<FairnessFatigueTabProps> = (props) => {
  const { rows, stats } = useMemo(() => computeFairnessFatigueData(props), [props]);

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Rerata Jam Kerja / Org</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {stats.avgHours.toFixed(0)} <span className="text-xs font-normal text-slate-500">jam</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Baseline beban jam kerja {props.monthName}
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Total Jam Kerja Tim</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40 flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {stats.totalTeamHours.toFixed(0)} <span className="text-xs font-normal text-slate-500">jam</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Akumulasi jam dinas aktif (termasuk shift malam)
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Masuk &gt;6 Hari Beruntun</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center">
              <Flame className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {stats.streakRiskCount} <span className="text-xs font-normal text-slate-500">org</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Deteksi kerja berturut-turut tanpa OFF
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Transisi Mepet (&lt;11 Jam)</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {stats.totalQuickTurnarounds}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Jarak istirahat antar-shift terlalu singkat
          </div>
        </div>
      </div>

      {/* Fatigue & Clopening Alerts Panel */}
      <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <span>Peringatan Kelelahan &amp; Transisi Shift Mepet</span>
          </h3>
          {stats.streakAlerts.length === 0 && stats.clopeningAlerts.length === 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-500/30">
              <CheckCircle2 className="w-3.5 h-3.5" /> Rotasi Aman — Tidak Ada Peringatan Fatigue
            </span>
          )}
        </div>

        {(stats.streakAlerts.length > 0 || stats.clopeningAlerts.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {stats.streakAlerts.map((r) => (
              <div
                key={`streak-${r.employee.id}`}
                className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-between gap-3"
              >
                <div>
                  <span className="font-extrabold text-slate-900 dark:text-white">{r.employee.name}</span>
                  <p className="text-[11px] text-amber-800 dark:text-amber-200 mt-0.5">
                    Masuk <strong>{r.maxStreak} hari beruntun</strong> ({r.streakRange})
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-500/30 text-amber-900 dark:text-amber-200 font-black text-[10px] shrink-0">
                  STREAK &gt;6
                </span>
              </div>
            ))}

            {stats.clopeningAlerts.map((r) =>
              r.quickTurnarounds.map((qt, idx) => (
                <div
                  key={`qt-${r.employee.id}-${idx}`}
                  className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-3"
                >
                  <div>
                    <span className="font-extrabold text-slate-900 dark:text-white">{r.employee.name}</span>
                    <p className="text-[11px] text-rose-800 dark:text-rose-200 mt-0.5">
                      {formatDateDMY(qt.fromDate)} (<strong>{qt.fromShift}</strong>) &rarr; {formatDateDMY(qt.toDate)} (<strong>{qt.toShift}</strong>)
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-rose-200/80 dark:bg-rose-500/30 text-rose-900 dark:text-rose-200 font-black font-mono text-[10px] shrink-0">
                    Jeda {qt.restHours.toFixed(1)}j
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Table Matrix */}
      <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
            <Scale className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Matriks Keadilan Shift &amp; Jam Kerja ({rows.length} personel)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
            Evaluasi distribusi jam kerja riil, shift malam, shift pagi awal (&le;07:30), hari libur/Minggu, dan panjang streak kerja beruntun.
          </p>
        </div>

        <div className="overflow-x-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] dark:bg-white/5 text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
              <tr>
                <th className="py-3 px-4 min-w-[180px]">Karyawan</th>
                <th className="py-3 px-4 min-w-[160px]">Total Jam Kerja</th>
                <th className="py-3 px-3 text-center">
                  <span className="inline-flex items-center gap-1">
                    <Moon className="w-3 h-3" /> Malam
                  </span>
                </th>
                <th className="py-3 px-3 text-center">
                  <span className="inline-flex items-center gap-1">
                    <Sun className="w-3 h-3" /> Pagi Awal
                  </span>
                </th>
                <th className="py-3 px-3 text-center">Minggu/Libur</th>
                <th className="py-3 px-3 text-center">Streak Max</th>
                <th className="py-3 px-3 text-center">Transisi Mepet</th>
                <th className="py-3 px-3 text-right">Keseimbangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-slate-500 italic">
                    Tidak ada data karyawan sesuai filter.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.employee.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-white">{r.employee.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                        {r.workingDays} shift &bull; {r.employee.defaultLocation}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-between text-[11px] font-mono font-bold text-slate-900 dark:text-white mb-1">
                        <span>{r.totalHours.toFixed(0)} jam</span>
                        <span className="text-[10px] text-slate-400">avg {stats.avgHours.toFixed(0)}j</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-indigo-500 dark:bg-indigo-400"
                          style={{ width: `${Math.min(100, (r.totalHours / stats.maxEmployeeHours) * 100)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-200">
                      {r.nightCount}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-200">
                      {r.earlyCount}
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-200">
                      {r.holidayWeekendCount}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        title={r.streakRange}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                          r.hasStreakRisk
                            ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40'
                            : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300'
                        }`}
                      >
                        {r.maxStreak} hr
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      {r.quickTurnarounds.length > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-bold text-[10px]">
                          {r.quickTurnarounds.length}x
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          r.fairnessStatus === 'Beban Tinggi'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40'
                            : r.fairnessStatus === 'Beban Ringan'
                            ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300 border border-sky-200 dark:border-sky-500/40'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40'
                        }`}
                      >
                        {r.fairnessStatus}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
