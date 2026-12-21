export interface AvatarEmployeeLike {
  id?: string;
  employeeNo?: string;
  email?: string;
  name?: string;
  avatarColor?: string;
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

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function normalizeHexColor(val?: string | null): string | null {
  const clean = (val || '').trim();
  return HEX_COLOR_RE.test(clean) ? clean.toUpperCase() : null;
}

export function pickUnusedAvatarColor(employees?: AvatarEmployeeLike[]): string {
  const counts = new Map<string, number>();
  AVATAR_PALETTE.forEach((c) => counts.set(c, 0));
  if (employees) {
    employees.forEach((e) => {
      const nc = normalizeHexColor(e.avatarColor);
      if (nc && counts.has(nc)) {
        counts.set(nc, (counts.get(nc) || 0) + 1);
      }
    });
  }
  let best = AVATAR_PALETTE[0];
  let bestCount = counts.get(best) || 0;
  for (let i = 1; i < AVATAR_PALETTE.length; i += 1) {
    const c = AVATAR_PALETTE[i];
    const cnt = counts.get(c) || 0;
    if (cnt < bestCount) {
      best = c;
      bestCount = cnt;
    }
  }
  return best;
}

export function getEmployeeAvatarColor(
  identifier?: string | Array<string | null | undefined> | null,
  employees?: AvatarEmployeeLike[]
): { bg: string; text: string } {
  const rawList = Array.isArray(identifier) ? identifier : [identifier];
  const keys = rawList
    .map((k) => (k || '').trim().toLowerCase())
    .filter(Boolean);

  if (employees && employees.length > 0 && keys.length > 0) {
    const matched = employees.find((e) => {
      const empKeys = [e.id, e.employeeNo, e.email, e.name]
        .map((v) => (v || '').trim().toLowerCase())
        .filter(Boolean);
      return keys.some((k) => empKeys.includes(k));
    });
    if (matched) {
      const saved = normalizeHexColor(matched.avatarColor);
      if (saved) {
        return { bg: saved, text: '#FFFFFF' };
      }
      const stableKey = (matched.employeeNo || matched.id || matched.name || keys[0])
        .trim()
        .toLowerCase();
      return { bg: AVATAR_PALETTE[hashString(stableKey) % AVATAR_PALETTE.length], text: '#FFFFFF' };
    }
  }

  if (keys.length === 0) {
    return { bg: AVATAR_PALETTE[0], text: '#FFFFFF' };
  }
  return { bg: AVATAR_PALETTE[hashString(keys[0]) % AVATAR_PALETTE.length], text: '#FFFFFF' };
}
