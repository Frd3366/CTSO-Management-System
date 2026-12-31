import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  ArrowLeftRight,
  CalendarOff,
  Bookmark
} from 'lucide-react';
import { EmployeeItem, LeaveRecord, RosterChangeRequest, ScheduleAssignment } from '../../types';
import { useAuth } from '../../context/AuthContext';
import {
  expandDateRangeIso,
  formatDateDMY,
  formatLocalDateIso,
  getTodayIso,
  parseLocalDate
} from '../../utils/dateUtils';
import {
  HolidayRecord,
  getStoredHolidays,
  getStoredImportantDays,
  syncIndonesianHolidaysForYear
} from '../../utils/holidayUtils';
import { getAvatarInitials, getEmployeeAvatarColor } from '../../utils/avatarColors';

interface RequestLeaveCalendarProps {
  requests: RosterChangeRequest[];
  leaves: LeaveRecord[];
  employees: EmployeeItem[];
  onSelectRequest: (req: RosterChangeRequest) => void;
  onSelectLeave: (leave: LeaveRecord) => void;
}

type CalendarEntry =
  | {
      key: string;
      kind: 'shift';
      date: string;
      employeeKey: string;
      employeeName: string;
      category: 'exchange' | 'change_shift' | 'jobdesk';
      badgeLabel: string;
      detail: string;
      item: RosterChangeRequest;
    }
  | {
      key: string;
      kind: 'leave';
      date: string;
      employeeKey: string;
      employeeName: string;
      category: 'cuti' | 'sakit' | 'ijin';
      badgeLabel: string;
      detail: string;
      item: LeaveRecord;
    };

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function formatDateFullEn(isoDate: string): string {
  if (!isoDate) return '';
  return parseLocalDate(isoDate).toLocaleDateString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

function getLeaveCategory(typeStr: string): 'cuti' | 'sakit' | 'ijin' {
  const t = (typeStr || '').toLowerCase();
  if (t.includes('sakit')) return 'sakit';
  if (t.includes('khusus') || t.includes('ijin') || t.includes('izin')) return 'ijin';
  return 'cuti';
}

function getTileTintClass(
  entries: CalendarEntry[],
  flags: { isHoliday: boolean; isImportant: boolean; isSunday: boolean }
): string {
  if (entries.length === 0) {
    if (flags.isHoliday) {
      return 'bg-rose-50 dark:bg-rose-500/20 border-rose-200 dark:border-rose-400/50 hover:border-rose-300 dark:hover:border-rose-300/80';
    }
    if (flags.isImportant) {
      return 'bg-amber-50/80 dark:bg-amber-500/20 border-amber-300/80 dark:border-amber-400/50 hover:border-amber-400 dark:hover:border-amber-300/80';
    }
    if (flags.isSunday) {
      return 'bg-rose-50/40 dark:bg-rose-500/15 border-rose-200/60 dark:border-rose-400/35 hover:border-rose-300 dark:hover:border-rose-300/60';
    }
    return 'bg-slate-50 dark:bg-[#2E313D] border-slate-200/70 dark:border-white/15 hover:border-slate-300 dark:hover:border-white/30';
  }
  const hasSakit = entries.some((e) => e.category === 'sakit');
  const hasCuti = entries.some((e) => e.category === 'cuti');
  const hasIjin = entries.some((e) => e.category === 'ijin');
  const hasExchange = entries.some((e) => e.category === 'exchange');
  if (hasCuti) {
    return 'bg-amber-200/90 dark:bg-[#F9C900] border-amber-300 dark:border-[#E5B800] text-[#111111]';
  }
  if (hasSakit || hasIjin) {
    return 'bg-rose-200/90 dark:bg-rose-300 border-rose-300 dark:border-rose-200 text-[#111111]';
  }
  if (hasExchange) {
    return 'bg-purple-200/90 dark:bg-purple-300 border-purple-300 dark:border-purple-200 text-[#111111]';
  }
  return 'bg-sky-200/90 dark:bg-sky-300 border-sky-300 dark:border-sky-200 text-[#111111]';
}

function buildDayTooltip(
  iso: string,
  avatarNames: string[],
  holidayName?: string,
  importantName?: string,
  isSunday?: boolean
): string {
  const parts = [formatDateDMY(iso)];
  if (holidayName) parts.push(`Holiday: ${holidayName}`);
  if (importantName) parts.push(`Important Day: ${importantName}`);
  if (isSunday) parts.push('Sunday');
  if (avatarNames.length > 0) parts.push(avatarNames.join(', '));
  return parts.join(' • ');
}

function buildMonthCells(year: number, monthIndex: number): Array<string | null> {
  const firstDay = new Date(year, monthIndex, 1);
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(formatLocalDateIso(new Date(year, monthIndex, d)));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export const RequestLeaveCalendar: React.FC<RequestLeaveCalendarProps> = ({
  requests,
  leaves,
  employees,
  onSelectRequest,
  onSelectLeave
}) => {
  const todayIso = getTodayIso();
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  const [typeFilter, setTypeFilter] = useState<'all' | 'shifts' | 'leaves'>('all');
  const [cursorYear, setCursorYear] = useState(() => Number(todayIso.slice(0, 4)));
  const [cursorMonth, setCursorMonth] = useState(() => Number(todayIso.slice(5, 7)) - 1);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [holidays, setHolidays] = useState<HolidayRecord>(() =>
    getStoredHolidays(Number(todayIso.slice(0, 4)))
  );
  const [importantDays, setImportantDays] = useState<HolidayRecord>(() => getStoredImportantDays());

  useEffect(() => {
    const reload = () => {
      setHolidays(getStoredHolidays(cursorYear));
      setImportantDays(getStoredImportantDays());
    };
    reload();
    void syncIndonesianHolidaysForYear(cursorYear);
    window.addEventListener('cms_holidays_updated', reload);
    return () => window.removeEventListener('cms_holidays_updated', reload);
  }, [cursorYear]);

  const { schedules } = useAuth();

  const entriesByDate = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    const addEntry = (entry: CalendarEntry) => {
      if (!entry.date) return;
      const list = map.get(entry.date);
      if (list) list.push(entry);
      else map.set(entry.date, [entry]);
    };

    // Fast lookup of actual schedule records so manual Schedule overrides always win over stale request/leave dates
    const schedLookup = new Map<string, ScheduleAssignment>();
    schedules.forEach((s) => {
      if (!s.date) return;
      if (s.employeeId) schedLookup.set(`${s.date}::id:${s.employeeId.trim().toLowerCase()}`, s);
      if (s.employeeCode) schedLookup.set(`${s.date}::code:${s.employeeCode.trim().toLowerCase()}`, s);
      if (s.employeeName) schedLookup.set(`${s.date}::name:${s.employeeName.trim().toLowerCase()}`, s);
    });
    const findActualSchedule = (date: string, empId?: string, empName?: string): ScheduleAssignment | undefined => {
      const idKey = (empId || '').trim().toLowerCase();
      if (idKey) {
        const byId = schedLookup.get(`${date}::id:${idKey}`) || schedLookup.get(`${date}::code:${idKey}`);
        if (byId) return byId;
      }
      const nameKey = (empName || '').trim().toLowerCase();
      if (nameKey) {
        return schedLookup.get(`${date}::name:${nameKey}`);
      }
      return undefined;
    };

    if (typeFilter === 'all' || typeFilter === 'shifts') {
      requests
        .filter((r) => r.status === 'Approved')
        .forEach((req) => {
          if (req.requestType === 'Shift Exchange') {
            const dates = [req.workDate];
            if (req.swapDate && req.swapDate !== req.workDate) {
              dates.push(req.swapDate);
            }
            dates.forEach((d) => {
              const actualA = findActualSchedule(d, req.requesterEmployeeId, req.requesterName);
              const expectedA =
                d === req.workDate && req.replacementCurrentShift && req.replacementCurrentShift !== '-'
                  ? req.replacementCurrentShift.trim().toLowerCase()
                  : null;
              if (!actualA || !expectedA || actualA.shiftCode.trim().toLowerCase() === expectedA) {
                addEntry({
                  key: `req-${req.id}-${d}-a`,
                  kind: 'shift',
                  date: d,
                  employeeKey: req.requesterEmployeeId || req.requesterName,
                  employeeName: req.requesterName,
                  category: 'exchange',
                  badgeLabel: 'Shift Exchange',
                  detail: req.replacementName
                    ? `Swap shift with ${req.replacementName}`
                    : 'Shift exchange',
                  item: req
                });
              }
              if (req.replacementName) {
                const actualB = findActualSchedule(d, req.replacementEmployeeId, req.replacementName);
                const expectedB =
                  d === req.workDate && req.currentShift && req.currentShift !== '-'
                    ? req.currentShift.trim().toLowerCase()
                    : null;
                if (!actualB || !expectedB || actualB.shiftCode.trim().toLowerCase() === expectedB) {
                  addEntry({
                    key: `req-${req.id}-${d}-b`,
                    kind: 'shift',
                    date: d,
                    employeeKey: req.replacementEmployeeId || req.replacementName,
                    employeeName: req.replacementName,
                    category: 'exchange',
                    badgeLabel: 'Shift Exchange',
                    detail: `Swap shift with ${req.requesterName}`,
                    item: req
                  });
                }
              }
            });
          } else {
            const dates = expandDateRangeIso(req.workDate, req.endDate, 62, req.daysOfWeek);
            const isJobdesk = req.requestType === 'Jobdesk Change';
            dates.forEach((d) => {
              const actual = findActualSchedule(d, req.requesterEmployeeId, req.requesterName);
              if (actual) {
                if (isJobdesk && req.requestedJobdesk) {
                  if ((actual.jobdeskCode || '').trim().toLowerCase() !== req.requestedJobdesk.trim().toLowerCase()) {
                    return;
                  }
                } else if (!isJobdesk && req.requestedShift) {
                  if ((actual.shiftCode || '').trim().toLowerCase() !== req.requestedShift.trim().toLowerCase()) {
                    return;
                  }
                }
              }
              addEntry({
                key: `req-${req.id}-${d}`,
                kind: 'shift',
                date: d,
                employeeKey: req.requesterEmployeeId || req.requesterName,
                employeeName: req.requesterName,
                category: isJobdesk ? 'jobdesk' : 'change_shift',
                badgeLabel: isJobdesk ? 'Jobdesk Change' : 'Request Shift',
                detail: isJobdesk
                  ? `Jobdesk → ${req.requestedJobdesk || '-'}`
                  : `Shift → ${req.requestedShift || '-'}`,
                item: req
              });
            });
          }
        });
    }

    if (typeFilter === 'all' || typeFilter === 'leaves') {
      leaves
        .filter((l) => l.status === 'Approved')
        .forEach((leave) => {
          const cat = getLeaveCategory(leave.type);
          const label = cat === 'sakit' ? 'Sick' : cat === 'ijin' ? 'Permit' : 'Leave';
          const dates = expandDateRangeIso(leave.startDate, leave.endDate, 366);
          dates.forEach((d) => {
            const actual = findActualSchedule(d, leave.employeeId, leave.employeeName);
            if (actual) {
              const codeL = (actual.shiftCode || '').trim().toLowerCase();
              const stillMatchesLeave =
                (cat === 'cuti' && (codeL.includes('cuti') || codeL.includes('leave'))) ||
                (cat === 'sakit' && (codeL.includes('sakit') || codeL.includes('sick'))) ||
                (cat === 'ijin' && (codeL.includes('ijin') || codeL.includes('izin') || codeL.includes('permit')));
              if (!stillMatchesLeave) return;
            }
            addEntry({
              key: `leave-${leave.id}-${d}`,
              kind: 'leave',
              date: d,
              employeeKey: leave.employeeId || leave.employeeName,
              employeeName: leave.employeeName,
              category: cat,
              badgeLabel: label,
              detail: `${leave.type} (${formatDateDMY(leave.startDate)} – ${formatDateDMY(leave.endDate)})`,
              item: leave
            });
          });
        });
    }

    return map;
  }, [requests, leaves, schedules, typeFilter]);

  const getUniqueAvatars = (entries: CalendarEntry[]) => {
    const seen = new Set<string>();
    const out: Array<{ key: string; name: string; bg: string; text: string; initials: string }> = [];
    entries.forEach((e) => {
      const k = (e.employeeKey || e.employeeName).trim().toLowerCase();
      if (!k || seen.has(k)) return;
      seen.add(k);
      const col = getEmployeeAvatarColor(e.employeeKey || e.employeeName, employees);
      out.push({
        key: k,
        name: e.employeeName,
        bg: col.bg,
        text: col.text,
        initials: getAvatarInitials(e.employeeName, 'EM')
      });
    });
    return out;
  };

  const handlePrevMonth = () => {
    if (cursorMonth === 0) {
      setCursorMonth(11);
      setCursorYear((y) => y - 1);
    } else {
      setCursorMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (cursorMonth === 11) {
      setCursorMonth(0);
      setCursorYear((y) => y + 1);
    } else {
      setCursorMonth((m) => m + 1);
    }
  };

  const handleGoToday = () => {
    setCursorYear(Number(todayIso.slice(0, 4)));
    setCursorMonth(Number(todayIso.slice(5, 7)) - 1);
    setSelectedDate(todayIso);
  };

  const monthPrefix = `${cursorYear}-${String(cursorMonth + 1).padStart(2, '0')}`;
  const yearPrefix = `${cursorYear}-`;

  const monthApprovedCount = useMemo(() => {
    const uniqueEmpDays = new Set<string>();
    entriesByDate.forEach((list, date) => {
      if (!date.startsWith(monthPrefix)) return;
      list.forEach((e) => uniqueEmpDays.add(`${date}-${e.employeeKey}-${e.kind}`));
    });
    return uniqueEmpDays.size;
  }, [entriesByDate, monthPrefix]);

  const yearApprovedCount = useMemo(() => {
    const uniqueEmpDays = new Set<string>();
    entriesByDate.forEach((list, date) => {
      if (!date.startsWith(yearPrefix)) return;
      list.forEach((e) => uniqueEmpDays.add(`${date}-${e.employeeKey}-${e.kind}`));
    });
    return uniqueEmpDays.size;
  }, [entriesByDate, yearPrefix]);

  const selectedEntries = entriesByDate.get(selectedDate) || [];
  const selectedHoliday = selectedDate ? holidays[selectedDate] : undefined;
  const selectedImportant = selectedDate ? importantDays[selectedDate] : undefined;
  const selectedIsSunday = Boolean(selectedDate) && parseLocalDate(selectedDate).getDay() === 0;
  const monthCells = useMemo(() => buildMonthCells(cursorYear, cursorMonth), [cursorYear, cursorMonth]);

  const selectedDayNotices =
    selectedHoliday || selectedImportant || selectedIsSunday ? (
      <div className="flex flex-wrap items-center gap-2">
        {selectedHoliday && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-400/50">
            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
            <span>National Holiday: {selectedHoliday}</span>
          </span>
        )}
        {selectedImportant && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-300/80 dark:border-amber-400/50">
            <Bookmark className="w-3 h-3 text-amber-500 shrink-0" />
            <span>Important Day: {selectedImportant}</span>
          </span>
        )}
        {selectedIsSunday && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50/70 dark:bg-rose-500/15 text-rose-600 dark:text-rose-200 border border-rose-200/70 dark:border-rose-400/35">
            Sunday
          </span>
        )}
      </div>
    ) : null;

  return (
    <div className="bg-white dark:bg-[#22242C] rounded-2xl border border-slate-200/90 dark:border-white/15 shadow-xs p-4 sm:p-6 space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {viewMode === 'month' ? (
            <>
              <button
                type="button"
                aria-label="Previous month"
                onClick={handlePrevMonth}
                className="w-9 h-9 rounded-full border border-slate-200 dark:border-white/20 bg-slate-50 dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 flex items-center justify-center text-slate-700 dark:text-slate-100 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={handleNextMonth}
                className="w-9 h-9 rounded-full border border-slate-200 dark:border-white/20 bg-slate-50 dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 flex items-center justify-center text-slate-700 dark:text-slate-100 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <h2 className="text-lg sm:text-xl font-black text-[#111111] dark:text-white px-2">
                {MONTH_NAMES_EN[cursorMonth]} {cursorYear}
              </h2>
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label="Previous year"
                onClick={() => setCursorYear((y) => y - 1)}
                className="w-9 h-9 rounded-full border border-slate-200 dark:border-white/20 bg-slate-50 dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 flex items-center justify-center text-slate-700 dark:text-slate-100 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next year"
                onClick={() => setCursorYear((y) => y + 1)}
                className="w-9 h-9 rounded-full border border-slate-200 dark:border-white/20 bg-slate-50 dark:bg-white/10 hover:bg-slate-100 dark:hover:bg-white/15 flex items-center justify-center text-slate-700 dark:text-slate-100 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <h2 className="text-lg sm:text-xl font-black text-[#111111] dark:text-white px-2">
                {cursorYear} Calendar
              </h2>
            </>
          )}

          <button
            type="button"
            onClick={handleGoToday}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/20 bg-transparent dark:bg-white/10 text-xs font-bold text-slate-600 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/15 cursor-pointer"
          >
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Type filter pills */}
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/10 border border-slate-200 dark:border-white/20 text-[11px] font-bold">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'shifts', label: 'Shift' },
                { id: 'leaves', label: 'Leaves' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                  typeFilter === opt.id
                    ? 'bg-white dark:bg-[#323542] text-[#111111] dark:text-[#F9C900] shadow-2xs'
                    : 'text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Month / Year Toggle */}
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/10 border border-slate-200 dark:border-white/20 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                viewMode === 'month'
                  ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111]'
                  : 'text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Minimize2 className="w-3 h-3" />
              <span>Monthly</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('year')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                viewMode === 'year'
                  ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111]'
                  : 'text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Maximize2 className="w-3 h-3" />
              <span>1 Year</span>
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-slate-500 dark:text-neutral-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-sky-300" />
          Request Shift / Jobdesk
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-purple-300" />
          Shift Exchange
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#F9C900]" />
          Leave
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-rose-300" />
          Sick / Permit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-rose-100 dark:bg-rose-500/20 border border-rose-400 dark:border-rose-400/60" />
          Sunday
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-rose-500" />Holidays</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          Important Day
        </span>
        <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          Approved Only
        </span>
      </div>

      {/* VIEW 1: MONTHLY CALENDAR (Matches Foto 1 aesthetic in Light & Dark) */}
      {viewMode === 'month' && (
        <div className="space-y-4">
          <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-bold text-slate-400 dark:text-neutral-300">
            {WEEKDAY_HEADERS.map((h, idx) => (
              <div key={h} className={idx === 6 ? 'text-rose-500 dark:text-rose-300' : ''}>
                {h}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
            {monthCells.map((iso, idx) => {
              if (!iso) {
                return <div key={`empty-${idx}`} className="aspect-square rounded-2xl" />;
              }
              const dayNum = Number(iso.slice(8, 10));
              const entries = entriesByDate.get(iso) || [];
              const avatars = getUniqueAvatars(entries);
              const isSelected = selectedDate === iso;
              const isToday = iso === todayIso;
              const hasEntries = entries.length > 0;
              const isSunday = parseLocalDate(iso).getDay() === 0;
              const holidayName = holidays[iso];
              const importantName = importantDays[iso];
              const isHoliday = Boolean(holidayName);
              const isImportant = Boolean(importantName);

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDate(iso)}
                  title={buildDayTooltip(
                    iso,
                    avatars.map((a) => a.name),
                    holidayName,
                    importantName,
                    isSunday
                  )}
                  className={`relative aspect-square sm:aspect-[1.08/1] p-1.5 sm:p-2.5 rounded-xl sm:rounded-2xl border flex flex-col justify-between text-left transition-all cursor-pointer ${getTileTintClass(
                    entries,
                    { isHoliday, isImportant, isSunday }
                  )} ${
                    isSelected
                      ? 'ring-2 ring-[#111111] dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-[#22242C]'
                      : isToday
                      ? 'ring-1 ring-[#F9C900]'
                      : ''
                  }`}
                >
                  {/* Marker Dots (Left) & Avatar Stack (Right) */}
                  <div className="flex items-start justify-between gap-1 min-h-[22px] sm:min-h-[28px]">
                    <div className="flex items-center gap-1 pt-0.5 shrink-0">
                      {isHoliday && (
                        <span
                          className="w-2 h-2 rounded-full bg-rose-500 ring-1 ring-white dark:ring-[#22242C]"
                          title={`Holiday: ${holidayName}`}
                        />
                      )}
                      {isImportant && (
                        <span
                          className="w-2 h-2 rounded-full bg-amber-500 ring-1 ring-white dark:ring-[#22242C]"
                          title={`Important Day: ${importantName}`}
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-end -space-x-2">
                      {avatars.slice(0, 3).map((av) => (
                        <span
                          key={av.key}
                          style={{ backgroundColor: av.bg, color: av.text }}
                          className="w-5 h-5 sm:w-7 sm:h-7 rounded-full text-[8px] sm:text-[10px] font-black flex items-center justify-center ring-2 ring-white dark:ring-[#22242C] shadow-2xs shrink-0"
                          title={av.name}
                        >
                          {av.initials}
                        </span>
                      ))}
                      {avatars.length > 3 && (
                        <span className="w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-[#111111] text-white text-[8px] sm:text-[9px] font-black flex items-center justify-center ring-2 ring-white dark:ring-[#22242C] shrink-0">
                          +{avatars.length - 3}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Day Number (Bottom-Left) & Optional Holiday/Important Tag (Desktop Bottom-Right) */}
                  <div className="flex items-end justify-between gap-1 w-full min-w-0">
                    <span
                      className={`text-xs sm:text-sm font-bold leading-none font-mono shrink-0 ${
                        hasEntries
                          ? 'text-[#111111]'
                          : isHoliday || isSunday
                          ? 'text-rose-600 dark:text-rose-300'
                          : isImportant
                          ? 'text-amber-700 dark:text-amber-300'
                          : isToday
                          ? 'text-[#8C6700] dark:text-[#F9C900]'
                          : 'text-slate-500 dark:text-neutral-100'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {(holidayName || importantName) && (
                      <span
                        className={`hidden sm:block text-[9px] font-bold leading-none truncate max-w-[75%] ${
                          holidayName
                            ? hasEntries
                              ? 'text-rose-950'
                              : 'text-rose-600 dark:text-rose-300'
                            : hasEntries
                            ? 'text-amber-950'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {holidayName || importantName}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Footer Summary Bar (mirrors Foto 1 footer) */}
          <div className="pt-4 border-t border-slate-100 dark:border-white/15 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-neutral-300 font-medium">
                {formatDateFullEn(selectedDate)}:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {selectedEntries.length} approved requests
                </strong>
              </span>
              <span className="font-bold font-mono text-[#111111] dark:text-[#F9C900]">
                {monthApprovedCount} Total This Month
              </span>
            </div>

            {selectedDayNotices}

            {selectedEntries.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {selectedEntries.map((entry) => {
                  const av = getEmployeeAvatarColor(
                    entry.employeeKey || entry.employeeName,
                    employees
                  );
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() =>
                        entry.kind === 'shift'
                          ? onSelectRequest(entry.item)
                          : onSelectLeave(entry.item)
                      }
                      className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-[#2B2E3A] hover:border-[#F9C900] text-left transition-colors cursor-pointer"
                    >
                      <span
                        style={{ backgroundColor: av.bg, color: av.text }}
                        className="w-8 h-8 rounded-full text-[10px] font-black flex items-center justify-center shrink-0"
                      >
                        {getAvatarInitials(entry.employeeName, 'EM')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {entry.employeeName}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-neutral-400 flex items-center gap-1 truncate">
                          {entry.kind === 'shift' ? (
                            <ArrowLeftRight className="w-3 h-3 shrink-0" />
                          ) : (
                            <CalendarOff className="w-3 h-3 shrink-0" />
                          )}
                          <span className="font-bold">{entry.badgeLabel}</span>
                          <span>•</span>
                          <span className="truncate">{entry.detail}</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: 1-YEAR CALENDAR (12 Months Grid with Compact Avatar Stacks) */}
      {viewMode === 'year' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-neutral-300">
            <span>Click a month to open monthly details, or click an active date to view the list.</span>
            <span className="font-bold font-mono text-[#111111] dark:text-[#F9C900]">
              {yearApprovedCount} Approved ({cursorYear})
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {MONTH_NAMES_EN.map((monthName, mIdx) => {
              const cells = buildMonthCells(cursorYear, mIdx);
              const mPrefix = `${cursorYear}-${String(mIdx + 1).padStart(2, '0')}`;
              let mActiveDays = 0;
              entriesByDate.forEach((list, date) => {
                if (date.startsWith(mPrefix) && list.length > 0) mActiveDays += 1;
              });

              return (
                <div
                  key={monthName}
                  className="rounded-2xl border border-slate-200/90 dark:border-white/15 bg-slate-50/40 dark:bg-[#282B35] p-3 space-y-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCursorMonth(mIdx);
                      setViewMode('month');
                    }}
                    className="w-full flex items-center justify-between text-left hover:text-[#8C6700] dark:hover:text-[#F9C900] cursor-pointer"
                  >
                    <span className="text-xs font-black text-[#111111] dark:text-white">
                      {monthName}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-400 dark:text-neutral-300">
                      {mActiveDays > 0 ? `${mActiveDays} active days` : '-'}
                    </span>
                  </button>

                  <div className="grid grid-cols-7 gap-1 text-center text-[9px] font-bold text-slate-400 dark:text-neutral-300">
                    {WEEKDAY_HEADERS.map((h, idx) => (
                      <div key={h} className={idx === 6 ? 'text-rose-500 dark:text-rose-300' : ''}>
                        {h[0]}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1">
                    {cells.map((iso, idx) => {
                      if (!iso) return <div key={`e-${idx}`} className="h-9" />;
                      const dayNum = Number(iso.slice(8, 10));
                      const entries = entriesByDate.get(iso) || [];
                      const avatars = getUniqueAvatars(entries);
                      const isSelected = selectedDate === iso;
                      const isToday = iso === todayIso;
                      const isSunday = parseLocalDate(iso).getDay() === 0;
                      const holidayName = holidays[iso];
                      const importantName = importantDays[iso];
                      const isHoliday = Boolean(holidayName);
                      const isImportant = Boolean(importantName);
                      return (
                        <button
                          key={iso}
                          type="button"
                          onClick={() => setSelectedDate(iso)}
                          title={buildDayTooltip(
                            iso,
                            avatars.map((a) => a.name),
                            holidayName,
                            importantName,
                            isSunday
                          )}
                          className={`relative h-9 p-0.5 rounded-lg border flex flex-col items-center justify-between cursor-pointer transition-all ${getTileTintClass(
                            entries,
                            { isHoliday, isImportant, isSunday }
                          )} ${
                            isSelected
                              ? 'ring-2 ring-[#111111] dark:ring-white'
                              : isToday
                              ? 'ring-1 ring-[#F9C900]'
                              : ''
                          }`}
                        >
                          {(isHoliday || isImportant) && (
                            <span className="absolute top-0.5 left-0.5 flex items-center gap-0.5 pointer-events-none">
                              {isHoliday && (
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                              )}
                              {isImportant && (
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              )}
                            </span>
                          )}
                          <div className="flex items-center -space-x-1.5 min-h-[16px]">
                            {avatars.slice(0, 2).map((av) => (
                              <span
                                key={av.key}
                                style={{ backgroundColor: av.bg, color: av.text }}
                                className="w-4 h-4 rounded-full text-[6.5px] font-black flex items-center justify-center ring-1 ring-white dark:ring-[#22242C]"
                              >
                                {av.initials}
                              </span>
                            ))}
                            {avatars.length > 2 && (
                              <span className="w-4 h-4 rounded-full bg-[#111111] text-white text-[6.5px] font-black flex items-center justify-center ring-1 ring-white dark:ring-[#22242C]">
                                +{avatars.length - 2}
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[9px] font-bold leading-none font-mono ${
                              entries.length > 0
                                ? 'text-[#111111]'
                                : isHoliday || isSunday
                                ? 'text-rose-600 dark:text-rose-300'
                                : isImportant
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-500 dark:text-neutral-200'
                            }`}
                          >
                            {dayNum}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Date Detail Drawer in Year View */}
          {(selectedEntries.length > 0 ||
            Boolean(selectedHoliday) ||
            Boolean(selectedImportant) ||
            selectedIsSunday) && (
            <div className="pt-4 border-t border-slate-100 dark:border-white/15 space-y-2.5">
              <div className="text-xs font-bold text-slate-800 dark:text-white">
                Selected Date Details: {formatDateFullEn(selectedDate)} ({selectedEntries.length})
              </div>
              {selectedDayNotices}
              {selectedEntries.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {selectedEntries.map((entry) => {
                  const av = getEmployeeAvatarColor(
                    entry.employeeKey || entry.employeeName,
                    employees
                  );
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() =>
                        entry.kind === 'shift'
                          ? onSelectRequest(entry.item)
                          : onSelectLeave(entry.item)
                      }
                      className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-[#2B2E3A] hover:border-[#F9C900] text-left cursor-pointer"
                    >
                      <span
                        style={{ backgroundColor: av.bg, color: av.text }}
                        className="w-8 h-8 rounded-full text-[10px] font-black flex items-center justify-center shrink-0"
                      >
                        {getAvatarInitials(entry.employeeName, 'EM')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {entry.employeeName}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-neutral-400 truncate">
                          <strong>{entry.badgeLabel}</strong> • {entry.detail}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
