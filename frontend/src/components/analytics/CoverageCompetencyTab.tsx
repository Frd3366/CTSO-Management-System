import React, { useState, useMemo } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  MapPin,
  Layers,
  CheckCircle2,
  Users
} from 'lucide-react';
import {
  EmployeeItem,
  ScheduleAssignment,
  ShiftMasterItem,
  JobdeskItem,
  WorkLocation
} from '../../types';
import { isOffShiftCode, getJobdeskBadgeStyle } from '../../utils/codeStyles';
import { formatDateDMY } from '../../utils/dateUtils';

export interface CoverageDayItem {
  iso: string;
  dayNumber: number;
  dayName: string;
  fullDayName: string;
  isSunday: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  isOffDay: boolean;
  isToday: boolean;
}

export interface CoverageCompetencyTabProps {
  employees: EmployeeItem[];
  monthSchedules: ScheduleAssignment[];
  shifts: ShiftMasterItem[];
  jobdesks: JobdeskItem[];
  daysInMonth: CoverageDayItem[];
  monthName: string;
  locationFilter: 'All' | WorkLocation;
}

type LevelTier = 'senior' | 'regular' | 'trainee';

function getLevelTier(level?: string): LevelTier {
  const l = (level || '').toLowerCase();
  if (/lead|spv|supervisor|senior|koordinator|pic|specialist/.test(l)) return 'senior';
  if (/train|inter|magang/.test(l)) return 'trainee';
  return 'regular';
}

export function computeCoverageCompetencyData({
  employees,
  monthSchedules,
  shifts,
  jobdesks,
  daysInMonth,
  locationFilter,
  minBadungTarget,
  minDenpasarTarget
}: Omit<CoverageCompetencyTabProps, 'monthName'> & {
  minBadungTarget: number;
  minDenpasarTarget: number;
}) {
  const activeJobdesks = jobdesks.filter((j) => j.status === 'active' || !j.status);
  const activeJobdeskCodes = activeJobdesks.map((j) => j.code);

  const findEmp = (s: ScheduleAssignment) =>
    employees.find(
      (e) =>
        e.id === s.employeeId ||
        e.employeeNo === s.employeeId ||
        e.employeeNo === s.employeeCode ||
        (s.employeeName && e.name.trim().toLowerCase() === s.employeeName.trim().toLowerCase())
    );

  let totalBadungMonth = 0;
  let totalDenpasarMonth = 0;
  let totalSeniorMonth = 0;
  let totalRegularMonth = 0;
  let totalTraineeMonth = 0;
  const jobdeskDaysCovered: Record<string, number> = {};
  activeJobdeskCodes.forEach((c) => {
    jobdeskDaysCovered[c] = 0;
  });

  const dailyRows = daysInMonth.map((day) => {
    const working = monthSchedules.filter(
      (s) => s.date === day.iso && !isOffShiftCode(s.shiftCode, shifts)
    );

    let badungCount = 0;
    let denpasarCount = 0;
    let seniorCount = 0;
    let regularCount = 0;
    let traineeCount = 0;
    let unassignedJobdesk = 0;
    let unassignedAgent = 0;

    const jobdeskCoveredToday = new Set<string>();
    const shiftTiers: Record<string, { total: number; senior: number; regular: number; trainee: number }> = {};

    working.forEach((s) => {
      const emp = findEmp(s);
      const loc = s.location || emp?.defaultLocation || 'Badung';
      if (loc === 'Denpasar') denpasarCount++;
      else badungCount++;

      const tier = getLevelTier(emp?.level || emp?.role);
      if (tier === 'senior') seniorCount++;
      else if (tier === 'trainee') traineeCount++;
      else regularCount++;

      if (!shiftTiers[s.shiftCode]) {
        shiftTiers[s.shiftCode] = { total: 0, senior: 0, regular: 0, trainee: 0 };
      }
      shiftTiers[s.shiftCode].total++;
      shiftTiers[s.shiftCode][tier]++;

      if (s.jobdeskCode) jobdeskCoveredToday.add(s.jobdeskCode);
      else unassignedJobdesk++;

      if (!s.agent) unassignedAgent++;
    });

    if (working.length > 0) {
      totalBadungMonth += badungCount;
      totalDenpasarMonth += denpasarCount;
      totalSeniorMonth += seniorCount;
      totalRegularMonth += regularCount;
      totalTraineeMonth += traineeCount;
      activeJobdeskCodes.forEach((c) => {
        if (jobdeskCoveredToday.has(c)) jobdeskDaysCovered[c]++;
      });
    }

    const missingJobdesks =
      working.length > 0 ? activeJobdeskCodes.filter((c) => !jobdeskCoveredToday.has(c)) : [];

    const traineeOnlyShifts = Object.entries(shiftTiers)
      .filter(([, counts]) => counts.total > 0 && counts.senior === 0 && counts.regular === 0)
      .map(([shiftCode]) => shiftCode);

    const checkBadungLow = locationFilter !== 'Denpasar' && badungCount < minBadungTarget;
    const checkDenpasarLow = locationFilter !== 'Badung' && denpasarCount < minDenpasarTarget;
    const isUnderstaffed = working.length > 0 && (checkBadungLow || checkDenpasarLow);

    let status: 'empty' | 'ok' | 'warning' | 'risk' = 'ok';
    if (working.length === 0) status = 'empty';
    else if (isUnderstaffed || traineeOnlyShifts.length > 0) status = 'risk';
    else if (missingJobdesks.length > 0 || unassignedJobdesk > 0) status = 'warning';

    return {
      ...day,
      totalWorking: working.length,
      badungCount,
      denpasarCount,
      seniorCount,
      regularCount,
      traineeCount,
      missingJobdesks,
      unassignedJobdesk,
      unassignedAgent,
      traineeOnlyShifts,
      isUnderstaffed,
      status
    };
  });

  const scheduledDays = dailyRows.filter((d) => d.totalWorking > 0);
  const safeDaysCount = scheduledDays.filter((d) => d.status === 'ok').length;
  const understaffedDaysCount = scheduledDays.filter((d) => d.isUnderstaffed).length;
  const traineeRiskShiftCount = scheduledDays.reduce((acc, d) => acc + d.traineeOnlyShifts.length, 0);
  const totalUnassignedSlots = scheduledDays.reduce(
    (acc, d) => acc + d.unassignedJobdesk + d.unassignedAgent,
    0
  );

  const jobdeskCoverageRates = activeJobdesks.map((jd) => ({
    code: jd.code,
    name: jd.name,
    coveredDays: jobdeskDaysCovered[jd.code] || 0,
    totalScheduledDays: scheduledDays.length,
    rate:
      scheduledDays.length > 0
        ? ((jobdeskDaysCovered[jd.code] || 0) / scheduledDays.length) * 100
        : 0
  }));

  return {
    dailyRows,
    summary: {
      scheduledDaysCount: scheduledDays.length,
      safeDaysCount,
      understaffedDaysCount,
      traineeRiskShiftCount,
      totalUnassignedSlots,
      totalBadungMonth,
      totalDenpasarMonth,
      totalSeniorMonth,
      totalRegularMonth,
      totalTraineeMonth,
      jobdeskCoverageRates
    }
  };
}

export const CoverageCompetencyTab: React.FC<CoverageCompetencyTabProps> = (props) => {
  const [minBadungTarget, setMinBadungTarget] = useState<number>(5);
  const [minDenpasarTarget, setMinDenpasarTarget] = useState<number>(1);
  const [onlyIssues, setOnlyIssues] = useState<boolean>(false);

  const { dailyRows, summary } = useMemo(
    () =>
      computeCoverageCompetencyData({
        ...props,
        minBadungTarget,
        minDenpasarTarget
      }),
    [props, minBadungTarget, minDenpasarTarget]
  );

  const displayedRows = useMemo(() => {
    if (!onlyIssues) return dailyRows;
    return dailyRows.filter((d) => d.status === 'risk' || d.status === 'warning');
  }, [dailyRows, onlyIssues]);

  const totalHubSlots = Math.max(1, summary.totalBadungMonth + summary.totalDenpasarMonth);
  const totalTierSlots = Math.max(
    1,
    summary.totalSeniorMonth + summary.totalRegularMonth + summary.totalTraineeMonth
  );

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Hari Coverage Aman</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.safeDaysCount}
            <span className="text-xs font-normal text-slate-500">/{summary.scheduledDaysCount} hr</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Memenuhi target min. personel &amp; jobdesk lengkap
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Hari Understaffed</span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.understaffedDaysCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Di bawah min. Badung ({minBadungTarget}) / Denpasar ({minDenpasarTarget})
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Shift Training-Only</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.traineeRiskShiftCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Shift hanya diisi Training/Internship tanpa pendamping
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Slot Belum Lengkap</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.totalUnassignedSlots}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Akumulasi shift aktif tanpa jobdesk / tanpa agent
          </div>
        </div>
      </div>

      {/* 2-Column Insights: Branch + Level Mix & Jobdesk Coverage */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <MapPin className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Komposisi Cabang &amp; Level Kompetensi ({props.monthName})</span>
          </h3>

          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  <span className="text-amber-600 dark:text-amber-400">Badung</span> vs{' '}
                  <span className="text-sky-600 dark:text-sky-400">Denpasar</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  <span className="text-amber-600 dark:text-amber-400">
                    {summary.totalBadungMonth} ({((summary.totalBadungMonth / totalHubSlots) * 100).toFixed(0)}%)
                  </span>{' '}
                  &bull;{' '}
                  <span className="text-sky-600 dark:text-sky-400">
                    {summary.totalDenpasarMonth} ({((summary.totalDenpasarMonth / totalHubSlots) * 100).toFixed(0)}%)
                  </span>
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden flex">
                <div
                  className="bg-amber-500 dark:bg-[#F9C900] h-full"
                  style={{ width: `${(summary.totalBadungMonth / totalHubSlots) * 100}%` }}
                />
                <div
                  className="bg-sky-500 dark:bg-sky-400 h-full"
                  style={{ width: `${(summary.totalDenpasarMonth / totalHubSlots) * 100}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-1">
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/15 border border-emerald-200/70 dark:border-emerald-500/30">
                <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Senior / Lead</span>
                <div className="text-lg font-black font-mono text-slate-900 dark:text-white mt-0.5">
                  {((summary.totalSeniorMonth / totalTierSlots) * 100).toFixed(0)}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{summary.totalSeniorMonth} shift</div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
                <span className="text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">Junior / Staff</span>
                <div className="text-lg font-black font-mono text-slate-900 dark:text-white mt-0.5">
                  {((summary.totalRegularMonth / totalTierSlots) * 100).toFixed(0)}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{summary.totalRegularMonth} shift</div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-500/30">
                <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">Train / Intern</span>
                <div className="text-lg font-black font-mono text-slate-900 dark:text-white mt-0.5">
                  {((summary.totalTraineeMonth / totalTierSlots) * 100).toFixed(0)}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{summary.totalTraineeMonth} shift</div>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Tingkat Terisi per Kode Jobdesk</span>
          </h3>

          <div className="space-y-2.5 max-h-44 overflow-y-auto pr-1">
            {summary.jobdeskCoverageRates.map((jd) => (
              <div key={jd.code} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-black font-mono ${getJobdeskBadgeStyle(jd.code).badge}`}>
                      {jd.code}
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{jd.name}</span>
                  </div>
                  <span className="font-mono font-bold text-slate-800 dark:text-white shrink-0">
                    {jd.coveredDays}/{jd.totalScheduledDays} hr ({jd.rate.toFixed(0)}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      jd.rate >= 90 ? 'bg-emerald-500' : jd.rate >= 60 ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, jd.rate)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Controls + Daily Coverage Table */}
      <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Kesiapan Operasional &amp; Komposisi Kompetensi Harian ({props.monthName})</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
              Pantau tanggal yang kekurangan personel di Badung/Denpasar, jobdesk kosong, atau shift tanpa pendamping senior.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Min Badung:</span>
              <input
                type="number"
                min={1}
                max={20}
                value={minBadungTarget}
                onChange={(e) => setMinBadungTarget(Math.max(1, Number(e.target.value) || 1))}
                className="w-11 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-white/20 bg-white dark:bg-[#18181A] text-center font-mono font-bold text-slate-900 dark:text-white"
              />
            </label>

            <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Min Denpasar:</span>
              <input
                type="number"
                min={0}
                max={10}
                value={minDenpasarTarget}
                onChange={(e) => setMinDenpasarTarget(Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-white/20 bg-white dark:bg-[#18181A] text-center font-mono font-bold text-slate-900 dark:text-white"
              />
            </label>

            <button
              type="button"
              onClick={() => setOnlyIssues((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                onlyIssues
                  ? 'bg-[#111111] text-[#F9C900] border-[#111111] dark:bg-[#F9C900] dark:text-[#111111] dark:border-[#F9C900]'
                  : 'bg-white dark:bg-white/5 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/15'
              }`}
            >
              {onlyIssues ? 'Hanya Perlu Perhatian' : 'Tampilkan Semua Hari'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] dark:bg-white/5 text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
              <tr>
                <th className="py-3 px-4 min-w-[150px]">Tanggal</th>
                <th className="py-3 px-3 text-center">Badung</th>
                <th className="py-3 px-3 text-center">Denpasar</th>
                <th className="py-3 px-3">Komposisi Level</th>
                <th className="py-3 px-3">Jobdesk Kosong</th>
                <th className="py-3 px-3">Risiko Shift Training-Only</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {displayedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-500 italic">
                    {onlyIssues ? 'Semua tanggal berstatus aman!' : 'Belum ada data jadwal pada bulan ini.'}
                  </td>
                </tr>
              ) : (
                displayedRows.map((d) => (
                  <tr
                    key={d.iso}
                    className={`hover:bg-slate-50/70 dark:hover:bg-white/[0.02] ${
                      d.isToday ? 'bg-amber-50/30 dark:bg-amber-500/5' : ''
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>{formatDateDMY(d.iso)}</span>
                        {d.isToday && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-500 text-white text-[9px] font-black">TODAY</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-gray-400">
                        {d.fullDayName} {d.holidayName ? `• ${d.holidayName}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold">
                      <span
                        className={
                          d.totalWorking > 0 && d.badungCount < minBadungTarget && props.locationFilter !== 'Denpasar'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                        }
                      >
                        {d.badungCount}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold">
                      <span
                        className={
                          d.totalWorking > 0 && d.denpasarCount < minDenpasarTarget && props.locationFilter !== 'Badung'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                        }
                      >
                        {d.denpasarCount}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {d.totalWorking === 0 ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono font-bold">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            Sr {d.seniorCount}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300">
                            Jr {d.regularCount}
                          </span>
                          {d.traineeCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                              Tr/Int {d.traineeCount}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {d.missingJobdesks.length === 0 ? (
                        <span className="text-[11px] text-slate-400">-</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {d.missingJobdesks.map((code) => (
                            <span
                              key={code}
                              className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 font-mono font-bold text-[10px]"
                            >
                              {code}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {d.traineeOnlyShifts.length === 0 ? (
                        <span className="text-[11px] text-slate-400">-</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {d.traineeOnlyShifts.map((sh) => (
                            <span
                              key={sh}
                              className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-bold text-[10px]"
                            >
                              {sh} (No Senior)
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {d.status === 'empty' ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400 text-[10px] font-bold">
                          Kosong
                        </span>
                      ) : d.status === 'risk' ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40 text-[10px] font-bold">
                          Berisiko
                        </span>
                      ) : d.status === 'warning' ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 text-[10px] font-bold">
                          Perhatian
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" /> Aman
                        </span>
                      )}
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
