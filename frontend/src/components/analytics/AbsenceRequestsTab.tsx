import React, { useMemo } from 'react';
import {
  CalendarOff,
  ArrowLeftRight,
  CheckCircle2,
  UserCheck,
  Award,
  Clock,
  Users
} from 'lucide-react';
import {
  EmployeeItem,
  ScheduleAssignment,
  ShiftMasterItem,
  RosterChangeRequest,
  LeaveRecord,
  WorkLocation
} from '../../types';
import { isOffShiftCode } from '../../utils/codeStyles';
import { sortByEmployeeOrder } from '../../utils/employeeSort';
import { parseLocalDate, formatLocalDateIso } from '../../utils/dateUtils';

export interface AbsenceRequestsTabProps {
  employees: EmployeeItem[];
  schedules: ScheduleAssignment[];
  monthSchedules: ScheduleAssignment[];
  shifts: ShiftMasterItem[];
  requests: RosterChangeRequest[];
  leaves: LeaveRecord[];
  currentYear: number;
  currentMonth: number; // 0-indexed
  monthName: string;
  locationFilter: 'All' | WorkLocation;
  searchQuery: string;
}

export function computeAbsenceRequestsData({
  employees,
  schedules,
  monthSchedules,
  shifts,
  requests,
  leaves,
  currentYear,
  currentMonth,
  locationFilter,
  searchQuery
}: Omit<AbsenceRequestsTabProps, 'monthName'>) {
  const startIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-01`;
  const totalDaysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const endIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(totalDaysInMonth).padStart(2, '0')}`;
  const yearStart = `${currentYear}-01-01`;
  const yearEnd = `${currentYear}-12-31`;

  const matchesEmp = (emp: EmployeeItem, idOrCode?: string, name?: string) =>
    Boolean(
      (idOrCode && (idOrCode === emp.id || idOrCode === emp.employeeNo)) ||
        (name && name.trim().toLowerCase() === emp.name.trim().toLowerCase())
    );

  const classifyLeaveKind = (str: string): 'cuti' | 'sakit' | 'ijin' | null => {
    const s = (str || '').toLowerCase();
    if (s.includes('sakit') || s.includes('sick')) return 'sakit';
    if (s.includes('cuti')) return 'cuti';
    if (s.includes('ijin') || s.includes('izin') || s.includes('khusus') || s.includes('personal')) return 'ijin';
    return null;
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

  const rows = filteredEmployees.map((emp) => {
    const empMonthScheds = monthSchedules.filter((s) => matchesEmp(emp, s.employeeId, s.employeeName) || s.employeeCode === emp.employeeNo);
    let workingDays = 0;
    const cutiSet = new Set<string>();
    const sakitSet = new Set<string>();
    const ijinSet = new Set<string>();

    empMonthScheds.forEach((s) => {
      if (!isOffShiftCode(s.shiftCode, shifts)) {
        workingDays++;
      } else {
        const kind = classifyLeaveKind(s.shiftCode);
        if (kind === 'cuti') cutiSet.add(s.date);
        if (kind === 'sakit') sakitSet.add(s.date);
        if (kind === 'ijin') ijinSet.add(s.date);
      }
    });

    // Union with approved leaves overlapping this month (prevents double-counting)
    leaves.forEach((l) => {
      if (l.status !== 'Approved') return;
      if (!matchesEmp(emp, l.employeeId, l.employeeName)) return;
      const kind = classifyLeaveKind(l.type);
      if (!kind) return;
      const cur = parseLocalDate(l.startDate);
      const end = parseLocalDate(l.endDate);
      while (cur <= end) {
        const iso = formatLocalDateIso(cur);
        if (iso >= startIso && iso <= endIso) {
          if (kind === 'cuti') cutiSet.add(iso);
          if (kind === 'sakit') sakitSet.add(iso);
          if (kind === 'ijin') ijinSet.add(iso);
        }
        cur.setDate(cur.getDate() + 1);
      }
    });

    // YTD Cuti Tahunan used across currentYear (from 12-day baseline)
    const ytdCutiSet = new Set<string>();
    schedules.forEach((s) => {
      if (s.date < yearStart || s.date > yearEnd) return;
      if (!(matchesEmp(emp, s.employeeId, s.employeeName) || s.employeeCode === emp.employeeNo)) return;
      if (classifyLeaveKind(s.shiftCode) === 'cuti') {
        ytdCutiSet.add(s.date);
      }
    });
    leaves.forEach((l) => {
      if (l.status !== 'Approved') return;
      if (!matchesEmp(emp, l.employeeId, l.employeeName)) return;
      if (classifyLeaveKind(l.type) !== 'cuti') return;
      const cur = parseLocalDate(l.startDate);
      const end = parseLocalDate(l.endDate);
      while (cur <= end) {
        const iso = formatLocalDateIso(cur);
        if (iso >= yearStart && iso <= yearEnd) {
          ytdCutiSet.add(iso);
        }
        cur.setDate(cur.getDate() + 1);
      }
    });

    const cutiDays = cutiSet.size;
    const sakitDays = sakitSet.size;
    const ijinDays = ijinSet.size;
    const totalLeaveDays = cutiDays + sakitDays + ijinDays;
    const cutiTahunanUsed = ytdCutiSet.size;
    const remainingCutiQuota = Math.max(0, 12 - cutiTahunanUsed);
    const denom = workingDays + totalLeaveDays;
    const attendanceRate = denom > 0 ? (workingDays / denom) * 100 : 100;

    const monthReqs = requests.filter((r) => r.workDate >= startIso && r.workDate <= endIso);
    const requestsSubmitted = monthReqs.filter((r) => matchesEmp(emp, r.requesterEmployeeId, r.requesterName)).length;
    const replacementCount = monthReqs.filter(
      (r) => r.requestType === 'Shift Exchange' && matchesEmp(emp, r.replacementEmployeeId, r.replacementName)
    ).length;

    return {
      employee: emp,
      workingDays,
      cutiDays,
      sakitDays,
      ijinDays,
      totalLeaveDays,
      cutiTahunanUsed,
      remainingCutiQuota,
      attendanceRate,
      requestsSubmitted,
      replacementCount
    };
  });

  // Month request summary filtered by matching employees
  const scopedRequests = requests.filter((r) => {
    if (r.workDate < startIso || r.workDate > endIso) return false;
    if (locationFilter === 'All' && !searchQuery.trim()) return true;
    return filteredEmployees.some(
      (emp) =>
        matchesEmp(emp, r.requesterEmployeeId, r.requesterName) ||
        matchesEmp(emp, r.replacementEmployeeId, r.replacementName)
    );
  });

  const totalRequests = scopedRequests.length;
  const exchangeCount = scopedRequests.filter((r) => r.requestType === 'Shift Exchange').length;
  const requestShiftCount = scopedRequests.filter((r) => r.requestType === 'Change Shift').length;
  const approvedReqCount = scopedRequests.filter((r) => r.status === 'Approved').length;
  const pendingReqCount = scopedRequests.filter(
    (r) => r.status === 'Pending Approval' || r.status === 'Pending Replacement'
  ).length;
  const rejectedReqCount = scopedRequests.filter((r) => r.status === 'Rejected').length;
  const cancelledReqCount = scopedRequests.filter((r) => r.status === 'Cancelled').length;
  const approvalRate = totalRequests > 0 ? (approvedReqCount / totalRequests) * 100 : 0;

  const requesterMap = new Map<string, number>();
  const backupMap = new Map<string, number>();
  const swappedShiftMap = new Map<string, number>();

  scopedRequests.forEach((r) => {
    if (r.requesterName) {
      requesterMap.set(r.requesterName, (requesterMap.get(r.requesterName) || 0) + 1);
    }
    if (r.requestType === 'Shift Exchange' && r.replacementName) {
      backupMap.set(r.replacementName, (backupMap.get(r.replacementName) || 0) + 1);
    }
    const targetShift = r.requestType === 'Shift Exchange' ? r.currentShift : r.currentShift || r.requestedShift;
    if (targetShift) {
      swappedShiftMap.set(targetShift, (swappedShiftMap.get(targetShift) || 0) + 1);
    }
  });

  const pickTop = (m: Map<string, number>) => {
    let bestName = '-';
    let bestCount = 0;
    m.forEach((count, name) => {
      if (count > bestCount) {
        bestCount = count;
        bestName = name;
      }
    });
    return { name: bestName, count: bestCount };
  };

  const totalCutiAll = rows.reduce((acc, r) => acc + r.cutiDays, 0);
  const totalSakitAll = rows.reduce((acc, r) => acc + r.sakitDays, 0);
  const totalIjinAll = rows.reduce((acc, r) => acc + r.ijinDays, 0);
  const totalAbsenceAll = totalCutiAll + totalSakitAll + totalIjinAll;
  const avgAttendanceRate =
    rows.length > 0 ? rows.reduce((acc, r) => acc + r.attendanceRate, 0) / rows.length : 100;

  return {
    rows,
    summary: {
      totalAbsenceAll,
      totalCutiAll,
      totalSakitAll,
      totalIjinAll,
      avgAttendanceRate,
      totalRequests,
      exchangeCount,
      requestShiftCount,
      approvedReqCount,
      pendingReqCount,
      rejectedReqCount,
      cancelledReqCount,
      approvalRate,
      topRequester: pickTop(requesterMap),
      topBackup: pickTop(backupMap),
      mostChangedShift: pickTop(swappedShiftMap)
    }
  };
}

export const AbsenceRequestsTab: React.FC<AbsenceRequestsTabProps> = (props) => {
  const { rows, summary } = useMemo(() => computeAbsenceRequestsData(props), [props]);
  const maxAbs = Math.max(1, summary.totalCutiAll, summary.totalSakitAll, summary.totalIjinAll);

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Total Hari Absensi</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center">
              <CalendarOff className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.totalAbsenceAll}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Cuti {summary.totalCutiAll} &bull; Sakit {summary.totalSakitAll} &bull; Ijin {summary.totalIjinAll} hari
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Rerata Kehadiran Tim</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.avgAttendanceRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Hari masuk aktif vs total cuti/izin {props.monthName}
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Pengajuan Shift Bulan Ini</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40 flex items-center justify-center">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.totalRequests}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Tukar Shift {summary.exchangeCount} &bull; Request Shift {summary.requestShiftCount}
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Rasio Persetujuan Request</span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-500/40 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {summary.approvalRate.toFixed(0)}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Approved {summary.approvedReqCount} &bull; Pending {summary.pendingReqCount} &bull; Rejected {summary.rejectedReqCount}
          </div>
        </div>
      </div>

      {/* 2-Column Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Pola Pengajuan Shift */}
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Pola Tukar Shift & Request Shift</span>
            </h3>
            <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
              {props.monthName}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Pemohon Terbanyak
              </span>
              <div className="font-extrabold text-slate-900 dark:text-white mt-1 truncate">
                {summary.topRequester.name}
              </div>
              <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">
                {summary.topRequester.count} pengajuan
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-500/30">
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                <Award className="w-3 h-3" /> Top Backup
              </span>
              <div className="font-extrabold text-slate-900 dark:text-white mt-1 truncate">
                {summary.topBackup.name}
              </div>
              <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
                {summary.topBackup.count}x menggantikan
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1">
                <Clock className="w-3 h-3" /> Shift Terpadat Req
              </span>
              <div className="font-extrabold text-slate-900 dark:text-white mt-1 truncate">
                {summary.mostChangedShift.name}
              </div>
              <div className="text-[11px] font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                {summary.mostChangedShift.count}x diajukan
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-500/30">
              Approved: {summary.approvedReqCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-500/30">
              Pending: {summary.pendingReqCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-500/30">
              Rejected: {summary.rejectedReqCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300 font-bold border border-slate-200 dark:border-white/15">
              Cancelled: {summary.cancelledReqCount}
            </span>
          </div>
        </div>

        {/* Distribusi Absensi */}
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Distribusi Ketidakhadiran (Cuti / Sakit / Ijin)</span>
            </h3>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Kuota Cuti Tahunan: 12 hari/{props.currentYear}
            </span>
          </div>

          <div className="space-y-3">
            {[
              {
                label: 'Cuti (Leave)',
                count: summary.totalCutiAll,
                bar: 'bg-sky-500 dark:bg-sky-400',
                badge: 'text-sky-700 dark:text-sky-300'
              },
              {
                label: 'Sakit (Sick)',
                count: summary.totalSakitAll,
                bar: 'bg-rose-500 dark:bg-rose-400',
                badge: 'text-rose-700 dark:text-rose-300'
              },
              {
                label: 'Ijin (Personal)',
                count: summary.totalIjinAll,
                bar: 'bg-amber-500 dark:bg-amber-400',
                badge: 'text-amber-700 dark:text-amber-300'
              }
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">{item.label}</span>
                  <span className={`font-mono font-black ${item.badge}`}>{item.count} hari</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${item.bar}`}
                    style={{ width: `${Math.min(100, (item.count / maxAbs) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Rekap Absensi, Estimasi Sisa Kuota Cuti & Aktivitas Request ({rows.length} personel)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
            Kombinasi dari data jadwal bulanan, pengajuan Cuti/Izin disetujui, dan pengajuan tukar/ganti shift periode {props.monthName}.
          </p>
        </div>

        <div className="overflow-x-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] dark:bg-white/5 text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
              <tr>
                <th className="py-3 px-4 min-w-[180px]">Karyawan</th>
                <th className="py-3 px-3 text-center">Masuk</th>
                <th className="py-3 px-3 text-center">Cuti</th>
                <th className="py-3 px-3 text-center">Sakit</th>
                <th className="py-3 px-3 text-center">Ijin</th>
                <th className="py-3 px-3 text-center">Sisa Cuti ({props.currentYear})</th>
                <th className="py-3 px-3 text-center">Kehadiran</th>
                <th className="py-3 px-3 text-center">Ajukan Req</th>
                <th className="py-3 px-3 text-center">Jadi Backup</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-xs text-slate-500 italic">
                    Tidak ada data karyawan sesuai filter.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.employee.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-white">{r.employee.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                        {r.employee.employeeNo} &bull; {r.employee.defaultLocation}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-900 dark:text-white">
                      {r.workingDays} hr
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      <span className={r.cutiDays > 0 ? 'font-bold text-sky-600 dark:text-sky-400' : 'text-slate-400'}>
                        {r.cutiDays}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      <span className={r.sakitDays > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-slate-400'}>
                        {r.sakitDays}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      <span className={r.ijinDays > 0 ? 'font-bold text-amber-600 dark:text-amber-400' : 'text-slate-400'}>
                        {r.ijinDays}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                          r.remainingCutiQuota <= 2
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        }`}
                      >
                        {r.remainingCutiQuota} / 12 hr
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-200">
                      {r.attendanceRate.toFixed(0)}%
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      {r.requestsSubmitted > 0 ? (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 font-bold">
                          {r.requestsSubmitted}x
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      {r.replacementCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 font-bold">
                          {r.replacementCount}x
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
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
