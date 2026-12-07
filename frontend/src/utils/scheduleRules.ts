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
