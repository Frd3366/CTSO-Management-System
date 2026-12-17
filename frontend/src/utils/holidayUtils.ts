export interface HolidayRecord {
  [dateIso: string]: string; // e.g. "2026-08-17": "Hari Kemerdekaan RI"
}

const CUSTOM_HOLIDAYS_KEY = 'cms_holidays';
const SERVER_HOLIDAYS_KEY = 'cms_holidays_server';
const IMPORTANT_DAYS_KEY = 'cms_important_days';
const AUTO_HOLIDAYS_CACHE_KEY = 'cms_holidays_auto_cache';
const AUTO_SYNC_META_KEY = 'cms_holidays_auto_sync_meta';
const SYNC_TTL_MS = 30 * 24 * 60 * 60 * 1000; // Re-check at most once every 30 days per year

const inFlightYearFetches = new Set<number>();

/**
 * Generates fixed-date Indonesian National Holidays for any year (offline-safe).
 */
export const getFixedIndonesianHolidays = (year: number): HolidayRecord => ({
  [`${year}-01-01`]: `Tahun Baru ${year} Masehi`,
  [`${year}-05-01`]: 'Hari Buruh Internasional',
  [`${year}-06-01`]: 'Hari Lahir Pancasila',
  [`${year}-08-17`]: 'Hari Kemerdekaan RI',
  [`${year}-12-25`]: 'Hari Raya Natal'
});

/**
 * Daftar Hari Libur Nasional Resmi Indonesia (Tanggal Merah — SKB 3 Menteri)
 * Built-in offline seed untuk tahun 2025, 2026, dan 2027.
 */
const DEFAULT_HOLIDAYS: HolidayRecord = {
  // ===== 2025 =====
  '2025-01-01': 'Tahun Baru 2025 Masehi',
  '2025-01-27': 'Isra Mikraj Nabi Muhammad SAW',
  '2025-01-29': 'Tahun Baru Imlek 2576 Kongzili',
  '2025-03-29': 'Hari Suci Nyepi (Tahun Baru Saka 1947)',
  '2025-03-31': 'Hari Raya Idulfitri 1446 H',
  '2025-04-01': 'Hari Raya Idulfitri 1446 H',
  '2025-04-18': 'Wafat Yesus Kristus',
  '2025-04-20': 'Kebangkitan Yesus Kristus (Paskah)',
  '2025-05-01': 'Hari Buruh Internasional',
  '2025-05-12': 'Hari Raya Waisak 2569 BE',
  '2025-05-29': 'Kenaikan Yesus Kristus',
  '2025-06-01': 'Hari Lahir Pancasila',
  '2025-06-06': 'Hari Raya Iduladha 1446 H',
  '2025-06-27': 'Tahun Baru Islam 1447 H',
  '2025-08-17': 'Hari Kemerdekaan RI',
  '2025-09-05': 'Maulid Nabi Muhammad SAW',
  '2025-12-25': 'Hari Raya Natal',

  // ===== 2026 (SKB 3 Menteri) =====
  '2026-01-01': 'Tahun Baru 2026 Masehi',
  '2026-01-16': 'Isra Mikraj Nabi Muhammad SAW',
  '2026-02-17': 'Tahun Baru Imlek 2577 Kongzili',
  '2026-03-19': 'Hari Suci Nyepi (Tahun Baru Saka 1948)',
  '2026-03-21': 'Hari Raya Idulfitri 1447 H',
  '2026-03-22': 'Hari Raya Idulfitri 1447 H',
  '2026-04-03': 'Wafat Yesus Kristus',
  '2026-04-05': 'Kebangkitan Yesus Kristus (Paskah)',
  '2026-05-01': 'Hari Buruh Internasional',
  '2026-05-14': 'Kenaikan Yesus Kristus',
  '2026-05-27': 'Hari Raya Iduladha 1447 H',
  '2026-05-31': 'Hari Raya Waisak 2570 BE',
  '2026-06-01': 'Hari Lahir Pancasila',
  '2026-06-16': 'Tahun Baru Islam 1448 H',
  '2026-08-17': 'Hari Kemerdekaan RI',
  '2026-08-25': 'Maulid Nabi Muhammad SAW',
  '2026-12-25': 'Hari Raya Natal',

  // ===== 2027 (SKB 3 Menteri) =====
  '2027-01-01': 'Tahun Baru 2027 Masehi',
  '2027-01-05': 'Isra Mikraj Nabi Muhammad SAW 1448 H',
  '2027-02-06': 'Tahun Baru Imlek 2578 Kongzili',
  '2027-03-08': 'Hari Suci Nyepi (Tahun Baru Saka 1949)',
  '2027-03-10': 'Hari Raya Idulfitri 1448 H',
  '2027-03-11': 'Hari Raya Idulfitri 1448 H',
  '2027-03-26': 'Wafat Yesus Kristus',
  '2027-03-28': 'Kebangkitan Yesus Kristus (Paskah)',
  '2027-05-01': 'Hari Buruh Internasional',
  '2027-05-06': 'Kenaikan Yesus Kristus',
  '2027-05-17': 'Hari Raya Iduladha 1448 H',
  '2027-05-20': 'Hari Raya Waisak 2571 BE',
  '2027-06-01': 'Hari Lahir Pancasila',
  '2027-06-06': 'Tahun Baru Islam 1449 H',
  '2027-08-15': 'Maulid Nabi Muhammad SAW 1449 H',
  '2027-08-17': 'Hari Kemerdekaan RI',
  '2027-12-25': 'Hari Raya Natal',
  '2027-12-26': 'Isra Mikraj Nabi Muhammad SAW 1449 H'
};

// Legacy inaccurate seed entries that should be cleaned up if previously persisted verbatim
const OBSOLETE_LEGACY_ENTRIES: HolidayRecord = {
  '2026-11-10': 'Hari Pahlawan',
  '2026-03-20': 'Hari Raya Idul Fitri'
};

const getAutoCachedHolidays = (): HolidayRecord => {
  try {
    const raw = localStorage.getItem(AUTO_HOLIDAYS_CACHE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
};

const buildBaseHolidays = (extraYears: number[] = []): HolidayRecord => {
  const nowYear = new Date().getFullYear();
  const years = new Set<number>([nowYear - 1, nowYear, nowYear + 1, nowYear + 2, ...extraYears]);
  const fixed: HolidayRecord = {};
  years.forEach((y) => {
    if (y >= 2020 && y <= 2100) {
      Object.assign(fixed, getFixedIndonesianHolidays(y));
    }
  });
  return {
    ...fixed,
    ...DEFAULT_HOLIDAYS,
    ...getAutoCachedHolidays()
  };
};

export const getStoredImportantDays = (): HolidayRecord => {
  try {
    const raw = localStorage.getItem(IMPORTANT_DAYS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fallback
  }
  return {};
};

export const saveStoredImportantDays = (days: HolidayRecord) => {
  try {
    localStorage.setItem(IMPORTANT_DAYS_KEY, JSON.stringify(days));
    window.dispatchEvent(new Event('cms_holidays_updated'));
  } catch {
    // fallback
  }
};

export const getStoredHolidays = (focusYear?: number): HolidayRecord => {
  const base = buildBaseHolidays(focusYear ? [focusYear] : []);
  const merged: HolidayRecord = { ...base };
  try {
    const serverRaw = localStorage.getItem(SERVER_HOLIDAYS_KEY);
    if (serverRaw) {
      Object.assign(merged, JSON.parse(serverRaw));
    }
    const raw = localStorage.getItem(CUSTOM_HOLIDAYS_KEY);
    if (raw) {
      const parsed: HolidayRecord = JSON.parse(raw);
      Object.entries(parsed).forEach(([dateIso, name]) => {
        if (OBSOLETE_LEGACY_ENTRIES[dateIso] === name) return;
        merged[dateIso] = name;
      });
    }
  } catch {
    // fallback
  }
  const important = getStoredImportantDays();
  Object.keys(important).forEach((dateIso) => {
    delete merged[dateIso];
  });
  return merged;
};

export const saveStoredHolidays = (holidays: HolidayRecord) => {
  try {
    localStorage.setItem(CUSTOM_HOLIDAYS_KEY, JSON.stringify(holidays));
    localStorage.setItem(SERVER_HOLIDAYS_KEY, JSON.stringify(holidays));
    window.dispatchEvent(new Event('cms_holidays_updated'));
  } catch {
    // fallback
  }
};

export const syncServerSpecialDays = (
  serverHolidays: HolidayRecord = {},
  serverImportantDays: HolidayRecord = {}
) => {
  try {
    localStorage.setItem(SERVER_HOLIDAYS_KEY, JSON.stringify(serverHolidays));
    localStorage.setItem(CUSTOM_HOLIDAYS_KEY, JSON.stringify(serverHolidays));
    localStorage.setItem(IMPORTANT_DAYS_KEY, JSON.stringify(serverImportantDays));
    window.dispatchEvent(new Event('cms_holidays_updated'));
  } catch {
    // fallback
  }
};

const normalizeDateIso = (raw: string): string | null => {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec((raw || '').trim());
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
};

/**
 * Automatically fetches official Indonesian National Holidays for a given year
 * (cached for 30 days in localStorage so it adds zero overhead on repeat visits).
 * Works silently in background; falls back gracefully to built-in + fixed dates if offline.
 */
export const syncIndonesianHolidaysForYear = async (year: number): Promise<void> => {
  if (typeof window === 'undefined' || year < 2024 || year > 2100) return;
  if (inFlightYearFetches.has(year)) return;

  try {
    const metaRaw = localStorage.getItem(AUTO_SYNC_META_KEY);
    const meta: Record<string, number> = metaRaw ? JSON.parse(metaRaw) : {};
    const lastSync = meta[String(year)] || 0;
    if (Date.now() - lastSync < SYNC_TTL_MS) {
      return; // Already synced recently
    }
  } catch {
    // proceed
  }

  inFlightYearFetches.add(year);
  try {
    let fetched: HolidayRecord = {};

    // Primary: Indonesian SKB 3 Menteri API (api-harilibur)
    try {
      const res = await fetch(`https://api-harilibur.vercel.app/api?year=${year}`, {
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const items = await res.json();
        if (Array.isArray(items)) {
          items.forEach((item: any) => {
            if (item?.is_national_holiday) {
              const iso = normalizeDateIso(item.holiday_date);
              const name = String(item.holiday_name || '').trim();
              if (iso && iso.startsWith(`${year}-`) && name) {
                fetched[iso] = name;
              }
            }
          });
        }
      }
    } catch {
      // Fallback below
    }

    // Secondary fallback: Nager.Date Public Holidays API (Indonesia = ID)
    if (Object.keys(fetched).length === 0) {
      try {
        const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/ID`, {
          signal: AbortSignal.timeout(4000)
        });
        if (res.ok) {
          const items = await res.json();
          if (Array.isArray(items)) {
            items.forEach((item: any) => {
              const iso = normalizeDateIso(item?.date);
              const name = String(item?.localName || item?.name || '').trim();
              if (iso && iso.startsWith(`${year}-`) && name) {
                fetched[iso] = name;
              }
            });
          }
        }
      } catch {
        // Offline — fixed + built-in seed remains active
      }
    }

    if (Object.keys(fetched).length > 0) {
      const existingCache = getAutoCachedHolidays();
      const mergedCache: HolidayRecord = { ...existingCache, ...fetched };
      localStorage.setItem(AUTO_HOLIDAYS_CACHE_KEY, JSON.stringify(mergedCache));

      const metaRaw = localStorage.getItem(AUTO_SYNC_META_KEY);
      const meta: Record<string, number> = metaRaw ? JSON.parse(metaRaw) : {};
      meta[String(year)] = Date.now();
      localStorage.setItem(AUTO_SYNC_META_KEY, JSON.stringify(meta));

      window.dispatchEvent(new Event('cms_holidays_updated'));
    }
  } catch {
    // Ignore storage/network errors gracefully
  } finally {
    inFlightYearFetches.delete(year);
  }
};
