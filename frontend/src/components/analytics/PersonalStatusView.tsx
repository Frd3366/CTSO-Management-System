import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarOff,
  ArrowLeftRight,
  Clock,
  MapPin,
  StickyNote,
  CheckCircle2,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Bookmark
} from 'lucide-react';
import {
  EmployeeItem,
  JobdeskItem,
  LeaveRecord,
  RosterChangeRequest,
  ScheduleAssignment,
  ShiftMasterItem
} from '../../types';
import {
  getAgentPillStyle,
  getContrastTextColor,
  getHubBadgeStyle,
  getJobdeskBadgeStyle,
  getShiftBadgeStyle,
  isOffShiftCode
} from '../../utils/codeStyles';
import { formatDateDMY, getTodayIso, parseLocalDate } from '../../utils/dateUtils';
import { getStoredImportantDays } from '../../utils/holidayUtils';
import { getShiftOperationalRank, sortShiftsByOperationalOrder } from '../../utils/scheduleRules';

export interface PersonalStatusViewProps {
  employee: EmployeeItem | null;
  fallbackName?: string;
  fallbackEmployeeNo?: string;
  schedules: ScheduleAssignment[];
  shifts: ShiftMasterItem[];
  jobdesks: JobdeskItem[];
  requests: RosterChangeRequest[];
  leaves: LeaveRecord[];
  holidays: Record<string, string>;
  importantDays?: Record<string, string>;
  currentYear: number;
  currentMonth: number; // 0-indexed
  monthName: string;
  publishedOnly?: boolean;
  compact?: boolean;
}

const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const countLeaveDays = (startDate: string, endDate: string): number => {
  if (!startDate || !endDate) return 0;
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : 0;
};

const formatLeaveTypeLabel = (type: string): string => {
  if (type === 'Cuti Tahunan') return 'Leave';
  if (type === 'Izin Sakit') return 'Sick';
  if (type === 'Izin Khusus') return 'Personal Permit';
  return type;
};

const formatRequestTypeLabel = (type: string): string => {
  if (type === 'Shift Exchange') return 'Shift Swap';
  if (type === 'Change Shift') return 'Shift Request';
  return type;
};

const getStatusBadgeClass = (status: string): string => {
  if (status === 'Approved') {
    return 'bg-[#E6F4EC] text-[#11713F] dark:bg-emerald-950/50 dark:text-emerald-300';
  }
  if (status === 'Rejected') {
    return 'bg-[#FCEBEA] text-[#A63F05] dark:bg-rose-950/50 dark:text-rose-300';
  }
  if (status === 'Cancelled') {
    return 'bg-[#EEEDE8] text-[#62615C] dark:bg-white/10 dark:text-gray-300';
  }
  return 'bg-[#FFF8D9] text-[#7A5E00] dark:bg-amber-950/50 dark:text-amber-300';
};

export const PersonalStatusView: React.FC<PersonalStatusViewProps> = ({
  employee,
  fallbackName,
  fallbackEmployeeNo,
  schedules,
  shifts,
  jobdesks,
  requests,
  leaves,
  holidays,
  importantDays,
  currentYear,
  currentMonth,
  monthName,
  publishedOnly = false,
  compact = false
}) => {
  const todayIso = getTodayIso();
  const todayDate = parseLocalDate(todayIso);
  const todayLabel = `${DAY_NAMES_FULL[todayDate.getDay()]}, ${formatDateDMY(todayIso)}`;
  const [showFullMonthPage, setShowFullMonthPage] = useState(false);
  const [fullMonthFilter, setFullMonthFilter] = useState<'all' | 'working'>('all');
  const [localImportantDays, setLocalImportantDays] = useState<Record<string, string>>(() => getStoredImportantDays());

  useEffect(() => {
    const onUpdated = () => setLocalImportantDays(getStoredImportantDays());
    window.addEventListener('cms_holidays_updated', onUpdated);
    return () => window.removeEventListener('cms_holidays_updated', onUpdated);
  }, []);

  const resolvedImportantDays = importantDays ?? localImportantDays;

  const employeeIdentifiers = useMemo(() => {
    const ids = new Set<string>();
    if (employee?.id) ids.add(employee.id);
    if (employee?.employeeNo) ids.add(employee.employeeNo);
    if (fallbackEmployeeNo) ids.add(fallbackEmployeeNo);
    return ids;
  }, [employee, fallbackEmployeeNo]);

  const employeeNameLower = (employee?.name || fallbackName || '').trim().toLowerCase();

  const matchesEmployee = (empId?: string, empCode?: string, empName?: string): boolean => {
    if (empId && employeeIdentifiers.has(empId)) return true;
    if (empCode && employeeIdentifiers.has(empCode)) return true;
    if (employeeNameLower && empName && empName.trim().toLowerCase() === employeeNameLower) return true;
    return false;
  };

  const visibleSchedules = useMemo(() => {
    return schedules.filter((s) => {
      if (publishedOnly && s.publicationStatus !== 'Published') return false;
      return matchesEmployee(s.employeeId, s.employeeCode, s.employeeName);
    });
  }, [schedules, publishedOnly, employeeIdentifiers, employeeNameLower]);

  // 1. Today's assignment
  const todayAssignment = useMemo(() => {
    return visibleSchedules.find((s) => s.date === todayIso) || null;
  }, [visibleSchedules, todayIso]);

  const todayShiftObj = useMemo(() => {
    if (!todayAssignment) return null;
    return shifts.find((sh) => sh.code === todayAssignment.shiftCode) || null;
  }, [todayAssignment, shifts]);

  const todayJobdeskObj = useMemo(() => {
    if (!todayAssignment?.jobdeskCode) return null;
    return jobdesks.find((jd) => jd.code === todayAssignment.jobdeskCode) || null;
  }, [todayAssignment, jobdesks]);

  const isTodayOff = todayAssignment ? isOffShiftCode(todayAssignment.shiftCode, shifts) : false;

  // 2 & 3. Monthly working & off data
  const monthRange = useMemo(() => {
    const startIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-01`;
    const totalDays = new Date(currentYear, currentMonth + 1, 0).getDate();
    const endIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(totalDays).padStart(2, '0')}`;
    return { startIso, endIso, totalDays };
  }, [currentYear, currentMonth]);

  const monthlyStats = useMemo(() => {
    const monthItems = visibleSchedules
      .filter((s) => s.date >= monthRange.startIso && s.date <= monthRange.endIso)
      .sort((a, b) => a.date.localeCompare(b.date));

    const workingDays: ScheduleAssignment[] = [];
    const offDays: ScheduleAssignment[] = [];
    const holidayWorkDays: Array<ScheduleAssignment & { reason: string }> = [];
    const shiftCounts: Record<string, number> = {};
    const jobdeskCounts: Record<string, number> = {};
    const agentCounts: Record<string, number> = {};

    const approvedLeaveByDate = new Map<string, { code: string; label: string; source: 'leave' | 'request' }>();

    const toShortLeaveCode = (rawType?: string): string => {
      const t = (rawType || '').trim().toLowerCase();
      if (t.includes('sakit')) return 'Sakit';
      if (t.includes('cuti')) return 'Cuti';
      if (t.includes('ijin') || t.includes('izin')) return 'Ijin';
      if (t === 'off' || t.includes('libur')) return 'OFF';
      return (rawType || 'Libur').trim();
    };

    // 1. Expand Approved Leaves (Cuti, Izin Sakit, Izin Khusus, etc.) into dates within this month
    leaves
      .filter((l) => l.status === 'Approved' && matchesEmployee(l.employeeId, l.employeeId, l.employeeName))
      .forEach((l) => {
        if (!l.startDate || !l.endDate) return;
        const start = parseLocalDate(l.startDate);
        const end = parseLocalDate(l.endDate);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) return;
        const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
        const endDate = new Date(end.getFullYear(), end.getMonth(), end.getDate());
        while (cur <= endDate) {
          const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
          if (iso >= monthRange.startIso && iso <= monthRange.endIso) {
            approvedLeaveByDate.set(iso, {
              code: toShortLeaveCode(l.type),
              label: `${l.type} (Approved)`,
              source: 'leave'
            });
          }
          cur.setDate(cur.getDate() + 1);
        }
      });

    // 2. Include Approved Requests that are non-working (Leave / OFF / Cuti / Ijin / Sakit)
    requests
      .filter(
        (r) =>
          r.status === 'Approved' &&
          matchesEmployee(r.requesterEmployeeId, r.requesterEmployeeId, r.requesterName)
      )
      .forEach((r) => {
        if (!r.workDate || r.workDate < monthRange.startIso || r.workDate > monthRange.endIso) return;
        const isNonWorkingReq =
          String(r.requestType || '').toLowerCase().includes('leave') ||
          isOffShiftCode(r.requestedShift || '', shifts);
        if (isNonWorkingReq && !approvedLeaveByDate.has(r.workDate)) {
          approvedLeaveByDate.set(r.workDate, {
            code: toShortLeaveCode(r.requestedShift || r.requestType),
            label: `${r.requestedShift || r.requestType} (Approved)`,
            source: 'request'
          });
        }
      });

    const isLeaveCategoryCode = (raw?: string): boolean => {
      const c = (raw || '').trim().toLowerCase();
      if (!c) return false;
      if (
        c === 'c' ||
        c === 'i' ||
        c === 's' ||
        c.includes('cuti') ||
        c.includes('ijin') ||
        c.includes('izin') ||
        c.includes('sakit') ||
        c.includes('leave') ||
        c.includes('sick')
      ) {
        return true;
      }
      const matchedShift = shifts.find((sh) => sh.code.trim().toLowerCase() === c);
      const shName = (matchedShift?.name || '').trim().toLowerCase();
      return (
        shName.includes('cuti') ||
        shName.includes('ijin') ||
        shName.includes('izin') ||
        shName.includes('sakit') ||
        shName.includes('leave') ||
        shName.includes('sick')
      );
    };

    const offDateMap = new Map<string, { date: string; shiftCode: string; label: string; isApprovedLeave: boolean }>();

    monthItems.forEach((item) => {
      const off = isOffShiftCode(item.shiftCode, shifts);
      const approvedLeave = approvedLeaveByDate.get(item.date);
      if (off || approvedLeave) {
        offDays.push(item);
        const code = approvedLeave ? approvedLeave.code : item.shiftCode;
        const isLeave = isLeaveCategoryCode(code) || isLeaveCategoryCode(item.shiftCode);
        const label = approvedLeave
          ? approvedLeave.label
          : isLeave
          ? `${item.shiftCode} (Approved)`
          : `Off (${item.shiftCode})`;
        offDateMap.set(item.date, {
          date: item.date,
          shiftCode: code,
          label,
          isApprovedLeave: isLeave
        });
      } else {
        workingDays.push(item);
        shiftCounts[item.shiftCode] = (shiftCounts[item.shiftCode] || 0) + 1;
        if (item.jobdeskCode) {
          jobdeskCounts[item.jobdeskCode] = (jobdeskCounts[item.jobdeskCode] || 0) + 1;
        }
        if (item.agent) {
          agentCounts[item.agent] = (agentCounts[item.agent] || 0) + 1;
        }
        const holidayName = holidays[item.date];
        const isSunday = parseLocalDate(item.date).getDay() === 0;
        if (holidayName || isSunday) {
          holidayWorkDays.push({
            ...item,
            reason: holidayName || 'Sunday'
          });
        }
      }
    });

    // Add approved leave/off dates that don't yet have a schedule row in this month
    approvedLeaveByDate.forEach((info, iso) => {
      if (!offDateMap.has(iso)) {
        const isLeave = isLeaveCategoryCode(info.code);
        offDateMap.set(iso, {
          date: iso,
          shiftCode: info.code,
          label: info.label,
          isApprovedLeave: isLeave
        });
      }
    });

    // Auto-detect implicit OFF on Sundays & Public Holidays when no working shift or explicit OFF is scheduled
    const workingDateSet = new Set(workingDays.map((w) => w.date));
    for (let dayNum = 1; dayNum <= monthRange.totalDays; dayNum++) {
      const iso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const dObj = parseLocalDate(iso);
      const isSunday = dObj.getDay() === 0;
      const holidayName = holidays[iso];
      if ((isSunday || holidayName) && !workingDateSet.has(iso) && !offDateMap.has(iso)) {
        offDateMap.set(iso, {
          date: iso,
          shiftCode: 'OFF',
          label: holidayName ? `National Holiday: ${holidayName}` : 'Sunday (Auto OFF)',
          isApprovedLeave: false
        });
      }
    }

    const shiftEntries = Object.entries(shiftCounts).sort(([a], [b]) => {
      const rankDiff = getShiftOperationalRank(a) - getShiftOperationalRank(b);
      if (rankDiff !== 0) return rankDiff;
      return a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' });
    });
    const jobdeskEntries = Object.entries(jobdeskCounts).sort(([a], [b]) =>
      a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    );
    const agentEntries = Object.entries(agentCounts).sort(([a], [b]) =>
      a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    );

    return {
      workingDays,
      offDays,
      offDateMap,
      holidayWorkDays,
      shiftEntries,
      jobdeskEntries,
      agentEntries
    };
  }, [visibleSchedules, monthRange, shifts, holidays, leaves, requests, employeeIdentifiers, employeeNameLower]);

  // 4. Personal Leaves (Cuti, Sakit, Ijin Personal)
  const personalLeaves = useMemo(() => {
    const mine = leaves
      .filter((l) => matchesEmployee(l.employeeId, l.employeeId, l.employeeName))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));

    const inMonth = mine.filter(
      (l) => l.endDate >= monthRange.startIso && l.startDate <= monthRange.endIso
    );

    const sumApprovedDays = (type: string, list: LeaveRecord[]) =>
      list
        .filter((l) => l.type === type && l.status === 'Approved')
        .reduce((acc, l) => {
          const clampedStart = l.startDate < monthRange.startIso ? monthRange.startIso : l.startDate;
          const clampedEnd = l.endDate > monthRange.endIso ? monthRange.endIso : l.endDate;
          return acc + countLeaveDays(clampedStart, clampedEnd);
        }, 0);

    const countByType = (type: string, list: LeaveRecord[]) =>
      list.filter((l) => l.type === type).length;

    return {
      all: mine,
      inMonth,
      cutiDaysMonth: sumApprovedDays('Cuti Tahunan', inMonth),
      sakitDaysMonth: sumApprovedDays('Izin Sakit', inMonth),
      ijinDaysMonth: sumApprovedDays('Izin Khusus', inMonth),
      cutiCountMonth: countByType('Cuti Tahunan', inMonth),
      sakitCountMonth: countByType('Izin Sakit', inMonth),
      ijinCountMonth: countByType('Izin Khusus', inMonth)
    };
  }, [leaves, employeeIdentifiers, employeeNameLower, monthRange]);

  // 5. Personal Shift Requests (Tukar Shift & Request Shift) — scoped to selected month
  const personalRequests = useMemo(() => {
    const mine = requests
      .filter(
        (r) =>
          r.requestType !== 'Jobdesk Change' &&
          (matchesEmployee(r.requesterEmployeeId, r.requesterEmployeeId, r.requesterName) ||
            matchesEmployee(r.replacementEmployeeId, r.replacementEmployeeId, r.replacementName))
      )
      .sort((a, b) => (b.workDate || '').localeCompare(a.workDate || ''));

    const inMonth = mine.filter((r) => {
      const start = r.workDate || '';
      const end = r.endDate || start;
      const inPrimaryRange = Boolean(start) && end >= monthRange.startIso && start <= monthRange.endIso;
      const inSwapDate =
        Boolean(r.swapDate) && r.swapDate! >= monthRange.startIso && r.swapDate! <= monthRange.endIso;
      return inPrimaryRange || inSwapDate;
    });

    const exchangeCount = inMonth.filter((r) => r.requestType === 'Shift Exchange').length;
    const changeShiftCount = inMonth.filter((r) => r.requestType === 'Change Shift').length;

    return {
      all: mine,
      inMonth,
      exchangeCount,
      changeShiftCount
    };
  }, [requests, employeeIdentifiers, employeeNameLower, monthRange]);

  const cardPad = compact ? 'p-4' : 'p-5';

  // Full 1-month daily rows (1..totalDays) for dedicated full-month table view
  const fullMonthRows = useMemo(() => {
    const byDate = new Map<string, ScheduleAssignment>();
    visibleSchedules
      .filter((s) => s.date >= monthRange.startIso && s.date <= monthRange.endIso)
      .forEach((s) => byDate.set(s.date, s));

    const rows: Array<{
      iso: string;
      dayNum: number;
      dayShort: string;
      isSunday: boolean;
      holidayName?: string;
      importantName?: string;
      assignment?: ScheduleAssignment;
      effectiveShiftCode?: string;
      isOff: boolean;
    }> = [];

    for (let dayNum = 1; dayNum <= monthRange.totalDays; dayNum++) {
      const iso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const dObj = parseLocalDate(iso);
      const isSunday = dObj.getDay() === 0;
      const holidayName = holidays[iso];
      const importantName = !holidayName ? resolvedImportantDays[iso] : undefined;
      const assignment = byDate.get(iso);
      const offInfo = monthlyStats.offDateMap.get(iso);
      const isOff = assignment
        ? isOffShiftCode(assignment.shiftCode, shifts)
        : Boolean(offInfo || isSunday || holidayName);
      const effectiveShiftCode = assignment?.shiftCode || (isOff ? (offInfo?.shiftCode || 'OFF') : undefined);
      rows.push({
        iso,
        dayNum,
        dayShort: DAY_NAMES_SHORT[dObj.getDay()],
        isSunday,
        holidayName,
        importantName,
        assignment,
        effectiveShiftCode,
        isOff
      });
    }
    return rows;
  }, [visibleSchedules, monthRange, currentYear, currentMonth, shifts, holidays, resolvedImportantDays, monthlyStats.offDateMap]);

  if (showFullMonthPage) {
    const displayedRows =
      fullMonthFilter === 'working'
        ? fullMonthRows.filter((r) => r.assignment && !r.isOff)
        : fullMonthRows;

    return (
      <div className="space-y-4 animate-fade-in">
        <div className={`bg-white dark:bg-[#18181A] ${cardPad} rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowFullMonthPage(false)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 hover:bg-[#F9C900] hover:border-[#E5B800] hover:text-[#0F172A] text-slate-700 dark:text-gray-200 text-xs font-bold transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <div>
                <h2 className="text-sm font-black text-[#0F172A] dark:text-white">
                  Attendance Dates — {monthName}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-gray-400">
                  {employee?.name || fallbackName || 'Employee'} • Full {monthRange.totalDays} Days ({monthlyStats.workingDays.length} working days)
                </p>
              </div>
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#222226] border border-slate-200/80 dark:border-white/10 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setFullMonthFilter('all')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  fullMonthFilter === 'all'
                    ? 'bg-white dark:bg-[#18181A] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-gray-400 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                Full 1 Month ({monthRange.totalDays})
              </button>
              <button
                type="button"
                onClick={() => setFullMonthFilter('working')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  fullMonthFilter === 'working'
                    ? 'bg-[#F9C900] text-[#0F172A] shadow-xs'
                    : 'text-slate-500 dark:text-gray-400 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                Working Days ({monthlyStats.workingDays.length})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] dark:bg-[#202023] text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
                <tr>
                  <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Shift</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Jobdesk</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Agent</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Branch / Hub</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {displayedRows.map((row) => {
                  const item = row.assignment;
                  const isTodayRow = row.iso === todayIso;
                  return (
                    <tr
                      key={row.iso}
                      className={`transition-colors ${
                        isTodayRow
                          ? 'bg-[#F9C900]/10 dark:bg-[#F9C900]/10'
                          : row.holidayName || row.isSunday
                          ? 'bg-rose-50/30 dark:bg-rose-950/15'
                          : row.importantName
                          ? 'bg-amber-50/35 dark:bg-amber-500/[0.06]'
                          : 'hover:bg-slate-50 dark:hover:bg-white/5'
                      }`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                          <span>
                            {formatDateDMY(row.iso)} ({row.dayShort})
                          </span>
                          {isTodayRow && (
                            <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black bg-[#F9C900] text-[#0F172A]">TODAY</span>
                          )}
                        </div>
                        {row.holidayName && (
                          <span className="mt-0.5 inline-block px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-600 text-white">
                            {row.holidayName}
                          </span>
                        )}
                        {row.importantName && (
                          <span className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-[#111111]">
                            <Bookmark className="w-2.5 h-2.5 shrink-0" />
                            <span>{row.importantName}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {row.effectiveShiftCode ? (
                          <span
                            className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-md text-[10px] font-bold font-mono ${
                              getShiftBadgeStyle(row.effectiveShiftCode).badge
                            }`}
                          >
                            {row.effectiveShiftCode}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {item?.jobdeskCode && !row.isOff ? (
                          <span
                            className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${
                              getJobdeskBadgeStyle(item.jobdeskCode).badge
                            }`}
                          >
                            {item.jobdeskCode}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {item?.agent && !row.isOff ? (
                          <span
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono shadow-2xs ${
                              getAgentPillStyle(item.agent).bg
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${getAgentPillStyle(item.agent).dot}`} />
                            <span>{item.agent}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {item && !row.isOff && (item.location || employee?.defaultLocation) ? (() => {
                          const loc = item.location || employee?.defaultLocation;
                          const hubStyle = getHubBadgeStyle(loc);
                          return (
                            <span className={`inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-semibold ${hubStyle.badge}`}>
                              <MapPin className={`w-3 h-3 shrink-0 ${hubStyle.icon}`} />
                              <span>{loc}</span>
                            </span>
                          );
                        })() : (
                          <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. STATUS HARI INI */}
      <div className={`bg-white dark:bg-[#18181A] ${cardPad} rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-2.5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-[#F9C900] text-[#0F172A] text-[10px] font-black uppercase tracking-wider">Today</span>
              <h2 className="text-sm font-black text-[#0F172A] dark:text-white">
                Today's Assignment Status
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-gray-400 mt-2 font-mono leading-none">
              {todayLabel}
              {holidays[todayIso]
                ? ` • ${holidays[todayIso]}`
                : resolvedImportantDays[todayIso]
                ? ` • Important Day: ${resolvedImportantDays[todayIso]}`
                : ''}
            </p>
          </div>

          {todayAssignment?.location && !isTodayOff && (() => {
            const hubStyle = getHubBadgeStyle(todayAssignment.location);
            return (
              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${hubStyle.badge}`}>
                <MapPin className={`w-3.5 h-3.5 ${hubStyle.icon}`} />
                <span>{todayAssignment.location}</span>
              </span>
            );
          })()}
        </div>

        {!todayAssignment ? (
          <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-dashed border-slate-200 dark:border-white/10 text-center text-xs text-slate-500 dark:text-gray-400">
            No schedule recorded for today ({formatDateDMY(todayIso)}).
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Today's Shift */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                Today's Shift
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                {todayShiftObj ? (
                  <span
                    style={{
                      backgroundColor: todayShiftObj.color || '#0284C7',
                      color: getContrastTextColor(todayShiftObj.color || '#0284C7')
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-mono font-black shadow-2xs"
                  >
                    {todayAssignment.shiftCode}
                  </span>
                ) : (
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-mono font-black ${getShiftBadgeStyle(todayAssignment.shiftCode).badge}`}>
                    {todayAssignment.shiftCode}
                  </span>
                )}
                <span className="text-xs font-bold text-slate-700 dark:text-gray-200">
                  {todayShiftObj?.name || (isTodayOff ? 'Day Off' : todayAssignment.shiftCode)}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-gray-400 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>
                  {isTodayOff
                    ? 'Day Off / Not On Duty'
                    : todayShiftObj
                    ? `${todayShiftObj.startTime} - ${todayShiftObj.endTime}${todayShiftObj.endDayOffset > 0 ? ' (+1)' : ''}`
                    : '-'}
                </span>
              </div>
            </div>

            {/* Jobdesk */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                Jobdesk
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                {isTodayOff ? (
                  <span className="text-xs font-semibold text-slate-400 italic">Off / OFF</span>
                ) : todayAssignment.jobdeskCode ? (
                  <>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-black shadow-2xs ${
                        getJobdeskBadgeStyle(todayAssignment.jobdeskCode).badge
                      }`}
                    >
                      {todayAssignment.jobdeskCode}
                    </span>
                    <span className="text-xs font-bold text-slate-700 dark:text-gray-200 truncate">
                      {todayJobdeskObj?.name || todayAssignment.jobdeskCode}
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-slate-400 italic">Not assigned</span>
                )}
              </div>
            </div>

            {/* Agent */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                Agent
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                {isTodayOff ? (
                  <span className="text-xs font-semibold text-slate-400 italic">Off / OFF</span>
                ) : todayAssignment.agent ? (
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-mono font-black shadow-2xs ${
                      getAgentPillStyle(todayAssignment.agent).bg
                    }`}
                  >
                    {todayAssignment.agent}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400 italic">Not assigned</span>
                )}
              </div>
            </div>
          </div>
        )}

        {todayAssignment?.note && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/40 text-xs text-amber-900 dark:text-amber-200">
            <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <strong>Note:</strong> {todayAssignment.note}
            </span>
          </div>
        )}
      </div>

      {/* 2 & 3. DATA MASUK & LIBUR SEBULAN */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Data Masuk Sebulan */}
        <div className={`bg-white dark:bg-[#18181A] ${cardPad} rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3.5 flex flex-col`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-black text-[#0F172A] dark:text-white flex items-center gap-1.5">
                <Briefcase className="w-4 h-4 text-[#E5B800] shrink-0" />
                <span>Attendance Data</span>
              </h3>
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                {monthName}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-0.5">
                Summary of active duty days, shifts, jobdesks, and agents
              </p>
            </div>
            <div className="text-center shrink-0 min-w-[72px]">
              <div className="text-2xl font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {monthlyStats.workingDays.length}
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1 whitespace-nowrap">
                Working Days
              </div>
            </div>
          </div>

          {/* Breakdown Shift, Jobdesk, Agent (Match Analytics > Shifting Harian Design) */}
          {(() => {
            const workingShiftsMaster = sortShiftsByOperationalOrder(
              shifts.filter((s) => !s.isOff && !isOffShiftCode(s.code, shifts))
            );
            const shiftCountMap = new Map<string, number>(monthlyStats.shiftEntries);
            const shiftTotalForBar = workingShiftsMaster.reduce(
              (sum, sh) => sum + (shiftCountMap.get(sh.code) || 0),
              0
            );

            return (
              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-white/10">
                {/* Stacked Shift-Only Color Bar */}
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden flex">
                  {shiftTotalForBar > 0 &&
                    workingShiftsMaster.map((sh) => {
                      const count = shiftCountMap.get(sh.code) || 0;
                      if (count <= 0) return null;
                      const pct = (count / shiftTotalForBar) * 100;
                      return (
                        <div
                          key={`my-bar-${sh.code}`}
                          style={{
                            width: `${pct}%`,
                            backgroundColor: sh.color || '#0284C7'
                          }}
                          title={`Shift ${sh.code}: ${count} days`}
                        />
                      );
                    })}
                </div>

                {/* Ordered Shift Boxes (Pagi 7 -> Pagi 8 -> Siang -> Sore -> Malam) */}
                <div className="grid grid-cols-5 gap-1">
                  {workingShiftsMaster.map((sh) => {
                    const count = shiftCountMap.get(sh.code) || 0;
                    return (
                      <div
                        key={`my-pill-${sh.code}`}
                        className={`px-1.5 py-1.5 rounded-lg text-center border transition-colors ${
                          count > 0
                            ? 'bg-slate-50 dark:bg-white/[0.05] border-slate-200/90 dark:border-white/15'
                            : 'bg-transparent border-slate-100 dark:border-white/5 opacity-45'
                        }`}
                        title={`${sh.code} (${sh.name}): ${count} days`}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: sh.color || '#0284C7' }}
                          />
                          <span className="text-[9px] font-bold font-mono text-slate-600 dark:text-gray-300 truncate">
                            {sh.code}
                          </span>
                        </div>
                        <div className="text-xs font-black font-mono text-[#0F172A] dark:text-white mt-0.5 leading-none">
                          {count}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 2-Row Breakdown: Jobdesk & Agent (Original Brand Colors) */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-white/5">
                  <div className="flex items-start gap-2">
                    <span className="w-14 shrink-0 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-gray-500">
                      Jobdesk
                    </span>
                    <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                      {monthlyStats.jobdeskEntries.length === 0 ? (
                        <span className="text-xs text-slate-400 italic">-</span>
                      ) : (
                        monthlyStats.jobdeskEntries.map(([code, count]) => (
                          <span
                            key={code}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shadow-2xs ${
                              getJobdeskBadgeStyle(code).badge
                            }`}
                          >
                            <span>{code}</span>
                            <span className="opacity-85">×{count}</span>
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <span className="w-14 shrink-0 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-gray-500">
                      Agent
                    </span>
                    <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                      {monthlyStats.agentEntries.length === 0 ? (
                        <span className="text-xs text-slate-400 italic">-</span>
                      ) : (
                        monthlyStats.agentEntries.map(([ag, count]) => (
                          <span
                            key={ag}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shadow-2xs ${
                              getAgentPillStyle(ag).bg
                            }`}
                          >
                            <span>{ag}</span>
                            <span className="opacity-85">×{count}</span>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Tabel Tanggal Masuk (Gaya Dashboard Personnel Employee Directory) */}
          <div className="pt-2 border-t border-slate-100 dark:border-white/10 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                Attendance Dates ({monthlyStats.workingDays.length})
              </div>
              <button
                type="button"
                onClick={() => setShowFullMonthPage(true)}
                className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#8C6700] dark:text-[#F9C900] hover:underline cursor-pointer"
              >
                <span>View Full Month</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
            <div className="max-h-64 overflow-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#F8FAFC] dark:bg-[#202023] text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Shift</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Jobdesk</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Agent</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Branch / Hub</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {monthlyStats.workingDays.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-slate-400 italic">
                        No working schedule for {monthName}.
                      </td>
                    </tr>
                  ) : (
                    monthlyStats.workingDays.map((item) => {
                      const dObj = parseLocalDate(item.date);
                      const isHoliday = Boolean(holidays[item.date]);
                      const importantName = !isHoliday ? resolvedImportantDays[item.date] : undefined;
                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-mono font-bold text-[#0F172A] dark:text-white">
                              {formatDateDMY(item.date)} ({DAY_NAMES_SHORT[dObj.getDay()]})
                            </div>
                            {isHoliday && (
                              <span className="mt-0.5 inline-block px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-600 text-white">
                                {holidays[item.date]}
                              </span>
                            )}
                            {importantName && (
                              <span className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-[#111111]">
                                <Bookmark className="w-2.5 h-2.5 shrink-0" />
                                <span>{importantName}</span>
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-md text-[10px] font-bold font-mono ${
                                getShiftBadgeStyle(item.shiftCode).badge
                              }`}
                            >
                              {item.shiftCode}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {item.jobdeskCode ? (
                              <span
                                className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${
                                  getJobdeskBadgeStyle(item.jobdeskCode).badge
                                }`}
                              >
                                {item.jobdeskCode}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {item.agent ? (
                              <span
                                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono shadow-2xs ${
                                  getAgentPillStyle(item.agent).bg
                                }`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${getAgentPillStyle(item.agent).dot}`} />
                                <span>{item.agent}</span>
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {item.location || employee?.defaultLocation ? (() => {
                              const loc = item.location || employee?.defaultLocation;
                              const hubStyle = getHubBadgeStyle(loc);
                              return (
                                <span className={`inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] font-semibold ${hubStyle.badge}`}>
                                  <MapPin className={`w-3 h-3 shrink-0 ${hubStyle.icon}`} />
                                  <span>{loc}</span>
                                </span>
                              );
                            })() : (
                              <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Data Libur Sebulan (Calendar View) */}
        <div className={`bg-white dark:bg-[#18181A] ${cardPad} rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3.5 flex flex-col`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-black text-[#0F172A] dark:text-white flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#E5B800] shrink-0" />
                <span>Off &amp; Holiday Data</span>
              </h3>
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mt-0.5">
                {monthName}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-0.5">
                Calendar of OFF days, approved leaves/permits/sick days, &amp; holiday duty
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 shrink-0 text-center">
              <div className="min-w-[68px]">
                <div className="text-2xl font-black font-mono text-[#0F172A] dark:text-white leading-none">
                  {monthlyStats.offDateMap.size}
                </div>
                <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1 whitespace-nowrap">
                  Holidays
                </div>
              </div>
              <div className="min-w-[68px]">
                <div className="text-2xl font-black font-mono text-[#0F172A] dark:text-white leading-none">
                  {monthlyStats.holidayWorkDays.length}
                </div>
                <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1 whitespace-nowrap">
                  Holiday Work
                </div>
              </div>
            </div>
          </div>

          {(() => {
            const offByDate = monthlyStats.offDateMap;
            const holidayWorkByDate = new Map<string, ScheduleAssignment & { reason: string }>();
            monthlyStats.holidayWorkDays.forEach((item) => holidayWorkByDate.set(item.date, item));

            // Monday-first calendar grid (Sen .. Min)
            const firstDayOfMonth = new Date(currentYear, currentMonth, 1);
            const startOffset = (firstDayOfMonth.getDay() + 6) % 7; // Mon=0 .. Sun=6
            const cells: Array<{ dayNum: number; iso: string; isSunday: boolean } | null> = [];
            for (let i = 0; i < startOffset; i++) cells.push(null);
            for (let dayNum = 1; dayNum <= monthRange.totalDays; dayNum++) {
              const iso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const isSunday = new Date(currentYear, currentMonth, dayNum).getDay() === 0;
              cells.push({ dayNum, iso, isSunday });
            }
            while (cells.length % 7 !== 0) cells.push(null);

            const weekHeaders = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

            return (
              <div className="pt-2 border-t border-slate-100 dark:border-white/10 flex-1 flex flex-col justify-between gap-3">
                <div className="w-full border border-slate-200/80 dark:border-white/10 rounded-xl p-2.5 bg-slate-50/40 dark:bg-white/[0.02]">
                  {/* Weekday Header */}
                  <div className="grid grid-cols-7 gap-1 mb-1.5">
                    {weekHeaders.map((day, idx) => (
                      <div
                        key={day}
                        className={`text-center text-[10px] font-extrabold uppercase tracking-wider py-1 ${
                          idx === 6
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-gray-400'
                        }`}
                      >
                        {day}
                      </div>
                    ))}
                  </div>

                  {/* Calendar Days Grid */}
                  <div className="grid grid-cols-7 gap-1">
                    {cells.map((cell, idx) => {
                      if (!cell) {
                        return (
                          <div
                            key={`empty-${idx}`}
                            className="h-11 rounded-lg bg-transparent"
                            aria-hidden="true"
                          />
                        );
                      }

                      const offItem = offByDate.get(cell.iso);
                      const holidayWorkItem = holidayWorkByDate.get(cell.iso);
                      const holidayName = holidays[cell.iso];
                      const importantName = !holidayName ? resolvedImportantDays[cell.iso] : undefined;
                      const isTodayCell = cell.iso === todayIso;
                      const isRedDay = cell.isSunday || Boolean(holidayName);

                      const tooltipParts: string[] = [formatDateDMY(cell.iso)];
                      if (holidayName) tooltipParts.push(holidayName);
                      if (importantName) tooltipParts.push(`Important Day: ${importantName}`);
                      if (offItem) tooltipParts.push(offItem.label);
                      if (holidayWorkItem) tooltipParts.push(`Holiday Duty (${holidayWorkItem.shiftCode})`);

                      return (
                        <div
                          key={cell.iso}
                          title={tooltipParts.join(' • ')}
                          className={`relative h-11 rounded-lg border px-1 py-1 flex flex-col items-center justify-between transition-colors ${
                            offItem?.isApprovedLeave
                              ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-700/60'
                              : offItem
                              ? 'bg-slate-200/80 dark:bg-white/15 border-slate-300 dark:border-white/25'
                              : holidayWorkItem
                              ? 'bg-[#F9C900]/20 dark:bg-[#F9C900]/15 border-[#E5B800]/70'
                              : isRedDay
                              ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/40'
                              : importantName
                              ? 'bg-amber-50/80 dark:bg-amber-500/10 border-amber-300/90 dark:border-amber-500/40'
                              : 'bg-white dark:bg-[#18181A] border-slate-200/70 dark:border-white/10'
                          } ${isTodayCell ? 'ring-2 ring-[#F9C900] ring-offset-1 dark:ring-offset-[#18181A]' : ''}`}
                        >
                          {importantName && (offItem || holidayWorkItem || isRedDay) && (
                            <span
                              className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-amber-500"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className={`text-[11px] font-mono font-extrabold leading-none ${
                              isRedDay
                                ? 'text-rose-600 dark:text-rose-400'
                                : importantName && !offItem && !holidayWorkItem
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-slate-800 dark:text-gray-100'
                            }`}
                          >
                            {cell.dayNum}
                          </span>

                          {offItem ? (
                            <span
                              className={`px-1 py-0.2 rounded text-[8.5px] font-mono font-black leading-none max-w-full truncate ${
                                offItem.isApprovedLeave
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#111111] text-white dark:bg-white dark:text-[#111111]'
                              }`}
                            >
                              {offItem.shiftCode}
                            </span>
                          ) : holidayWorkItem ? (
                            <span className="px-1 py-0.2 rounded text-[8.5px] font-mono font-black leading-none bg-[#F9C900] text-[#0F172A] max-w-full truncate">
                              {holidayWorkItem.shiftCode}
                            </span>
                          ) : holidayName ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                          ) : importantName ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                          ) : (
                            <span className="h-2" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] font-semibold text-slate-500 dark:text-gray-400 px-0.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-white/25 border border-slate-400/60" />
                    <span>Off / OFF</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 border border-emerald-600" />
                    <span>Leave / Permit / Sick (Approved)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#F9C900]/40 border border-[#E5B800]" />
                    <span>Holiday Duty</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-100 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700" />
                    <span>Sunday / National Holiday</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-100 dark:bg-amber-500/20 border border-amber-400 dark:border-amber-500/60" />
                    <span>Important Day</span>
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* 4 & 5. CUTI/SAKIT/IJIN PERSONAL & TUKAR SHIFT / REQUEST SHIFT */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 4. Cuti, Sakit & Ijin Personal */}
        <div className={`bg-white dark:bg-[#18181A] ${cardPad} rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3.5`}>
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white flex items-center gap-1.5">
              <CalendarOff className="w-4 h-4 text-[#E5B800]" />
              <span>Personal Leave, Sick &amp; Permit</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Approved days in {monthName} &amp; request history
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-lg font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {personalLeaves.cutiDaysMonth}
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">
                Leave ({personalLeaves.cutiCountMonth}x)
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-lg font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {personalLeaves.sakitDaysMonth}
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">
                Sick ({personalLeaves.sakitCountMonth}x)
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-lg font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {personalLeaves.ijinDaysMonth}
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">
                Permit ({personalLeaves.ijinCountMonth}x)
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-white/10">
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 pr-1">
              {personalLeaves.inMonth.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-400 italic">
                  No personal leave, sick, or permit history in {monthName}.
                </div>
              ) : (
                personalLeaves.inMonth.map((lv) => (
                  <div key={lv.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-gray-200 text-[10px] font-bold">
                          {formatLeaveTypeLabel(lv.type)}
                        </span>
                        <span className="font-mono font-bold text-slate-800 dark:text-white">
                          {formatDateDMY(lv.startDate)}
                          {lv.endDate !== lv.startDate ? ` → ${formatDateDMY(lv.endDate)}` : ''}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          ({countLeaveDays(lv.startDate, lv.endDate)} d)
                        </span>
                      </div>
                      {lv.reason && (
                        <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-0.5 truncate">
                          {lv.reason}
                        </p>
                      )}
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${getStatusBadgeClass(lv.status)}`}>
                      {lv.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* 5. Tukar Shift & Request Shift */}
        <div className={`bg-white dark:bg-[#18181A] ${cardPad} rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3.5`}>
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white flex items-center gap-1.5">
              <ArrowLeftRight className="w-4 h-4 text-[#E5B800]" />
              <span>Shift Swap &amp; Shift Requests</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Shift swaps and shift requests in {monthName}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-lg font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {personalRequests.exchangeCount}
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">
                Shift Swap
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
              <div className="text-lg font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {personalRequests.changeShiftCount}
              </div>
              <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">
                Shift Request
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-white/10">
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5 pr-1">
              {personalRequests.inMonth.length === 0 ? (
                <div className="py-5 text-center text-xs text-slate-400 italic">
                  No shift swap or shift request history in {monthName}.
                </div>
              ) : (
                personalRequests.inMonth.map((req) => {
                  const isRequester = matchesEmployee(
                    req.requesterEmployeeId,
                    req.requesterEmployeeId,
                    req.requesterName
                  );
                  return (
                    <div key={req.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-gray-200 text-[10px] font-bold">
                            {formatRequestTypeLabel(req.requestType)}
                          </span>
                          <span className="font-mono font-bold text-slate-800 dark:text-white">
                            {req.swapDate && req.swapDate !== req.workDate
                              ? `${formatDateDMY(req.workDate)} ⇄ ${formatDateDMY(req.swapDate)}`
                              : formatDateDMY(req.workDate)}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-gray-400">
                            ({isRequester ? 'Requester' : 'Replacement'})
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-gray-300 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          {(() => {
                            const reqSched = schedules.find(
                              (s) =>
                                s.date === req.workDate &&
                                (s.employeeId === req.requesterEmployeeId ||
                                  s.employeeCode === req.requesterEmployeeId ||
                                  (s.employeeName || '').trim().toLowerCase() === (req.requesterName || '').trim().toLowerCase())
                            );
                            const repSched = schedules.find(
                              (s) =>
                                s.date === req.workDate &&
                                ((req.replacementEmployeeId &&
                                  (s.employeeId === req.replacementEmployeeId ||
                                    s.employeeCode === req.replacementEmployeeId)) ||
                                  (req.replacementName &&
                                    (s.employeeName || '').trim().toLowerCase() ===
                                      req.replacementName.trim().toLowerCase()))
                            );
                            const currShift = (req.currentShift && req.currentShift !== '-' ? req.currentShift : reqSched?.shiftCode) || '-';
                            const repShift = (req.replacementCurrentShift && req.replacementCurrentShift !== '-' ? req.replacementCurrentShift : repSched?.shiftCode) || '-';

                            return req.requestType === 'Shift Exchange' ? (
                              <span>
                                {req.requesterName} ({currShift}) ⇄ {req.replacementName || '-'} ({repShift})
                              </span>
                            ) : (
                              <span>
                                {currShift} → <strong>{req.requestedShift || '-'}</strong>
                              </span>
                            );
                          })()}
                        </div>
                        {req.reason && (
                          <p className="text-[11px] text-slate-400 mt-0.5 truncate">{req.reason}</p>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 inline-flex items-center gap-1 ${getStatusBadgeClass(req.status)}`}>
                        {req.status === 'Approved' && <CheckCircle2 className="w-3 h-3" />}
                        <span>{req.status}</span>
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
