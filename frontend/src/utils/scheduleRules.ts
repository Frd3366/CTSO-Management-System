import type { EmployeeItem, ScheduleAssignment } from '../types';

type ShiftLike = { code: string; name?: string };

export function isFridayDate(dateStr?: string | null): boolean {
  if (!dateStr) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return false;
  return new Date(year, month - 1, day).getDay() === 5;
}

export function isMiddayOrSiangShift(
  shiftCode?: string | null,
  shifts?: ShiftLike[]
): boolean {
  const code = (shiftCode || '').trim().toLowerCase();
  if (!code) return false;
  if (
    code === 'siang' ||
    code === 'midday' ||
    code === 'mid-day' ||
    code === 'middle' ||
    code.includes('siang') ||
    code.includes('midday') ||
    code.includes('mid-day')
  ) {
    return true;
  }
  if (shifts && shifts.length > 0) {
    const matched = shifts.find((s) => (s.code || '').trim().toLowerCase() === code);
    const name = (matched?.name || '').trim().toLowerCase();
    if (
      name.includes('siang') ||
      name.includes('midday') ||
      name.includes('mid-day') ||
      name.includes('afternoon')
    ) {
      return true;
    }
  }
  return false;
}

export function isMuslimMaleEmployee(
  emp?: Pick<EmployeeItem, 'gender' | 'religion'> | null
): boolean {
  if (!emp) return false;
  const isMale = (emp.gender || 'male').trim().toLowerCase() === 'male';
  const religion = (emp.religion || '').trim().toLowerCase();
  const isMuslim = religion === 'islam' || religion === 'muslim';
  return isMale && isMuslim;
}

export function getShiftOperationalRank(code?: string | null): number {
  const c = (code || '').trim().toLowerCase();
  if (c === 'pagi 7' || c === 'pagi7') return 1;
  if (c === 'pagi 8' || c === 'pagi8') return 2;
  if (c === 'siang' || c === 'midday' || c === 'mid-day') return 3;
  if (c === 'sore') return 4;
  if (c === 'malam') return 5;
  if (c === 'off' || c === 'day off' || c === 'libur') return 6;
  if (c.includes('cuti')) return 7;
  if (c.includes('ijin') || c.includes('izin')) return 8;
  if (c.includes('sakit')) return 9;
  return 100;
}

export function sortShiftsByOperationalOrder<T extends { code: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const rankDiff = getShiftOperationalRank(a.code) - getShiftOperationalRank(b.code);
    if (rankDiff !== 0) return rankDiff;
    return (a.code || '').localeCompare(b.code || '', 'id', { numeric: true, sensitivity: 'base' });
  });
}

export function getFridayMiddayWarning(
  dateStr?: string | null,
  shiftCode?: string | null,
  emp?: Pick<EmployeeItem, 'name' | 'gender' | 'religion'> | null,
  shifts?: ShiftLike[]
): string | null {
  if (!isFridayDate(dateStr)) return null;
  if (!isMiddayOrSiangShift(shiftCode, shifts)) return null;
  if (!isMuslimMaleEmployee(emp)) return null;
  return `Peringatan Hari Jumat: ${emp?.name || 'Karyawan'} (Muslim, Laki-laki) tidak boleh dijadwalkan shift Siang / Midday pada hari Jumat.`;
}

export function isMorningShift(
  shiftCode?: string | null,
  shifts?: ShiftLike[]
): boolean {
  const code = (shiftCode || '').trim().toLowerCase();
  if (!code) return false;
  if (code.includes('pagi') || code.includes('morning')) {
    return true;
  }
  if (shifts && shifts.length > 0) {
    const matched = shifts.find((s) => (s.code || '').trim().toLowerCase() === code);
    const name = (matched?.name || '').trim().toLowerCase();
    if (name.includes('pagi') || name.includes('morning')) {
      return true;
    }
  }
  return false;
}

export function isMorningOrMiddayShift(
  shiftCode?: string | null,
  shifts?: ShiftLike[]
): boolean {
  return isMorningShift(shiftCode, shifts) || isMiddayOrSiangShift(shiftCode, shifts);
}

export interface FridayCt1Conflict {
  date: string;
  entries: Array<{ schedule: ScheduleAssignment; emp: EmployeeItem }>;
}

export function getFridayCt1MuslimMaleConflicts(
  schedules: ScheduleAssignment[],
  employees: EmployeeItem[],
  shifts?: ShiftLike[],
  activeDateSet?: Set<string>
): FridayCt1Conflict[] {
  const byDate = new Map<string, Map<string, { schedule: ScheduleAssignment; emp: EmployeeItem }>>();

  for (const s of schedules) {
    if (activeDateSet && !activeDateSet.has(s.date)) continue;
    if (!isFridayDate(s.date)) continue;
    if ((s.jobdeskCode || '').trim().toUpperCase() !== 'CT1') continue;
    if (!isMorningOrMiddayShift(s.shiftCode, shifts)) continue;

    const emp = employees.find(
      (e) =>
        (s.employeeId && (e.id === s.employeeId || e.employeeNo === s.employeeId)) ||
        (s.employeeCode && e.employeeNo === s.employeeCode)
    );
    if (!emp || !isMuslimMaleEmployee(emp)) continue;

    let dateMap = byDate.get(s.date);
    if (!dateMap) {
      dateMap = new Map();
      byDate.set(s.date, dateMap);
    }
    if (!dateMap.has(emp.id)) {
      dateMap.set(emp.id, { schedule: s, emp });
    }
  }

  return Array.from(byDate.entries())
    .filter(([, map]) => map.size >= 2)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, map]) => ({
      date,
      entries: Array.from(map.values())
    }));
}

type ShiftTimeLike = {
  code: string;
  startTime?: string;
  endTime?: string;
  endDayOffset?: number;
  isOff?: boolean;
};

export interface ClopeningConflict {
  employeeId: string;
  employeeName: string;
  prevDate: string;
  prevShift: string;
  nextDate: string;
  nextShift: string;
  restHours: number;
}

export interface ConsecutiveStreakWarning {
  employeeId: string;
  employeeName: string;
  streakDays: number;
  startDate: string;
  endDate: string;
}

const parseHHMM = (t?: string): number | null => {
  if (!t || !t.includes(':')) return null;
  const [h, m] = t.trim().split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

const isOffLikeCode = (code: string, shift?: ShiftTimeLike): boolean => {
  if (shift?.isOff) return true;
  const c = (code || '').trim().toLowerCase();
  return (
    !c ||
    c === 'off' ||
    c === 'day off' ||
    c === 'libur' ||
    c.includes('cuti') ||
    c.includes('ijin') ||
    c.includes('izin') ||
    c.includes('sakit')
  );
};

const isoDayDiff = (a: string, b: string): number => {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const da = Date.UTC(ay, am - 1, ad);
  const db = Date.UTC(by, bm - 1, bd);
  return Math.round((db - da) / 86400000);
};

export function detectClopeningConflicts(
  schedules: ScheduleAssignment[],
  shifts: ShiftTimeLike[],
  activeDateSet?: Set<string>,
  minRestHours = 9
): ClopeningConflict[] {
  const shiftMap = new Map<string, ShiftTimeLike>();
  shifts.forEach((s) => shiftMap.set((s.code || '').trim().toLowerCase(), s));

  const byEmp = new Map<string, ScheduleAssignment[]>();
  schedules.forEach((s) => {
    const key = s.employeeId || s.employeeCode || s.employeeName;
    if (!key) return;
    if (!byEmp.has(key)) byEmp.set(key, []);
    byEmp.get(key)!.push(s);
  });

  const out: ClopeningConflict[] = [];
  byEmp.forEach((list) => {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 0; i < sorted.length - 1; i++) {
      const prev = sorted[i];
      const next = sorted[i + 1];
      if (isoDayDiff(prev.date, next.date) !== 1) continue;
      if (activeDateSet && !activeDateSet.has(next.date) && !activeDateSet.has(prev.date)) continue;

      const prevSh = shiftMap.get((prev.shiftCode || '').trim().toLowerCase());
      const nextSh = shiftMap.get((next.shiftCode || '').trim().toLowerCase());
      if (isOffLikeCode(prev.shiftCode, prevSh) || isOffLikeCode(next.shiftCode, nextSh)) continue;

      const prevStart = parseHHMM(prevSh?.startTime);
      const prevEnd = parseHHMM(prevSh?.endTime);
      const nextStart = parseHHMM(nextSh?.startTime);
      if (prevStart === null || prevEnd === null || nextStart === null) continue;

      const crossesMidnight = Boolean(prevSh?.endDayOffset && prevSh.endDayOffset > 0) || prevEnd <= prevStart;
      const prevEndAbs = crossesMidnight ? prevEnd + 1440 : prevEnd;
      const nextStartAbs = nextStart + 1440;
      const restMins = nextStartAbs - prevEndAbs;
      const restHours = Math.round((restMins / 60) * 10) / 10;

      if (restHours < minRestHours) {
        out.push({
          employeeId: next.employeeId,
          employeeName: next.employeeName,
          prevDate: prev.date,
          prevShift: prev.shiftCode,
          nextDate: next.date,
          nextShift: next.shiftCode,
          restHours: Math.max(0, restHours),
        });
      }
    }
  });

  return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.employeeName.localeCompare(b.employeeName));
}

export function detectConsecutiveWorkStreaks(
  schedules: ScheduleAssignment[],
  shifts: ShiftTimeLike[],
  minStreak = 6
): ConsecutiveStreakWarning[] {
  const shiftMap = new Map<string, ShiftTimeLike>();
  shifts.forEach((s) => shiftMap.set((s.code || '').trim().toLowerCase(), s));

  const byEmp = new Map<string, ScheduleAssignment[]>();
  schedules.forEach((s) => {
    const sh = shiftMap.get((s.shiftCode || '').trim().toLowerCase());
    if (isOffLikeCode(s.shiftCode, sh)) return;
    const key = s.employeeId || s.employeeCode || s.employeeName;
    if (!key) return;
    if (!byEmp.has(key)) byEmp.set(key, []);
    byEmp.get(key)!.push(s);
  });

  const out: ConsecutiveStreakWarning[] = [];
  byEmp.forEach((list) => {
    // Deduplicate by date
    const byDate = new Map<string, ScheduleAssignment>();
    list.forEach((s) => byDate.set(s.date, s));
    const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length < minStreak) return;

    let bestLen = 1;
    let bestStart = sorted[0].date;
    let bestEnd = sorted[0].date;
    let curLen = 1;
    let curStart = sorted[0].date;

    for (let i = 1; i < sorted.length; i++) {
      if (isoDayDiff(sorted[i - 1].date, sorted[i].date) === 1) {
        curLen += 1;
      } else {
        curLen = 1;
        curStart = sorted[i].date;
      }
      if (curLen >= bestLen) {
        bestLen = curLen;
        bestStart = curStart;
        bestEnd = sorted[i].date;
      }
    }

    if (bestLen >= minStreak) {
      out.push({
        employeeId: sorted[0].employeeId,
        employeeName: sorted[0].employeeName,
        streakDays: bestLen,
        startDate: bestStart,
        endDate: bestEnd,
      });
    }
  });

  return out.sort((a, b) => b.streakDays - a.streakDays || a.employeeName.localeCompare(b.employeeName));
}
