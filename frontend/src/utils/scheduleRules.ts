import { EmployeeItem } from '../types';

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
