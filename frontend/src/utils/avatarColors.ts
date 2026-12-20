export interface AvatarEmployeeLike {
  id?: string;
  employeeNo?: string;
  name?: string;
}

// 24 distinct, high-contrast background colors paired with crisp white text
export const AVATAR_PALETTE: string[] = [
  '#2563EB', // Blue
  '#DC2626', // Red
  '#059669', // Emerald
  '#7C3AED', // Violet
  '#EA580C', // Orange
  '#0891B2', // Cyan
  '#DB2777', // Pink
  '#4F46E5', // Indigo
  '#65A30D', // Lime
  '#0D9488', // Teal
  '#9333EA', // Purple
  '#B45309', // Amber-dark
  '#1D4ED8', // Royal Blue
  '#BE123C', // Rose
  '#15803D', // Green
  '#6D28D9', // Deep Violet
  '#C2410C', // Burnt Orange
  '#0E7490', // Dark Cyan
  '#A21CAF', // Fuchsia
  '#334155', // Slate
  '#047857', // Dark Emerald
  '#4338CA', // Deep Indigo
  '#9F1239', // Crimson
  '#0369A1', // Deep Sky
];

export function getAvatarInitials(name?: string | null, fallback = 'US'): string {
  const clean = (name || '').trim();
  if (!clean) return fallback;
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function hashString(input: string): number {
  // FNV-1a 32-bit hash for deterministic fallback coloring
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getEmployeeAvatarColor(
  identifier?: string | null,
  employees?: AvatarEmployeeLike[]
): { bg: string; text: string } {
  const key = (identifier || '').trim().toLowerCase();
  if (employees && employees.length > 0 && key) {
    const sorted = [...employees].sort((a, b) => {
      const aKey = (a.employeeNo || a.id || a.name || '').toLowerCase();
      const bKey = (b.employeeNo || b.id || b.name || '').toLowerCase();
      return aKey.localeCompare(bKey);
    });
    const idx = sorted.findIndex(
      (e) =>
        (e.id && e.id.trim().toLowerCase() === key) ||
        (e.employeeNo && e.employeeNo.trim().toLowerCase() === key) ||
        (e.name && e.name.trim().toLowerCase() === key)
    );
    if (idx >= 0) {
      return { bg: AVATAR_PALETTE[idx % AVATAR_PALETTE.length], text: '#FFFFFF' };
    }
  }
  if (!key) {
    return { bg: AVATAR_PALETTE[0], text: '#FFFFFF' };
  }
  return { bg: AVATAR_PALETTE[hashString(key) % AVATAR_PALETTE.length], text: '#FFFFFF' };
}
