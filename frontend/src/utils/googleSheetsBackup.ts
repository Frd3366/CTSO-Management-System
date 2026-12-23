// Google Sheets Backup & Restore Helper for CTSO Management System
// Supports custom Google Sheet URL (changeable anytime), configurable auto-backup interval,
// full snapshot backup (9 tabs), and restore back to PostgreSQL via backend API.
import { API_BASE } from '../api/client';

export interface GoogleSheetsBackupConfig {
  enabled: boolean;
  sheetUrl: string;
  scriptUrl: string;
  intervalMinutes: number; // default 60 (1 hour)
  lastBackupAt?: string;
  lastBackupTimestamp?: number;
  lastStatus?: 'idle' | 'success' | 'error';
  lastMessage?: string;
}

const STORAGE_KEY = 'ctso_cms_gsheets_backup_config';
export const BACKUP_RETENTION_YEARS = 2;

export const getRetentionCutoffIso = (years: number = BACKUP_RETENTION_YEARS): string => {
  const now = new Date();
  const targetYear = now.getFullYear() - years;
  const month = now.getMonth();
  const maxDay = new Date(targetYear, month + 1, 0).getDate();
  const day = Math.min(now.getDate(), maxDay);
  return `${targetYear}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

export const isWithinRetention = (
  dateStr: string | null | undefined,
  cutoffIso: string = getRetentionCutoffIso()
): boolean => {
  if (!dateStr) return true;
  const m = String(dateStr).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (m && m[1] < cutoffIso) return false;
  return true;
};

export const getGoogleSheetsConfig = (): GoogleSheetsBackupConfig => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        enabled: !!parsed.enabled,
        sheetUrl: parsed.sheetUrl || '',
        scriptUrl: parsed.scriptUrl || '',
        intervalMinutes: Number(parsed.intervalMinutes) || 60,
        lastBackupAt: parsed.lastBackupAt || '-',
        lastBackupTimestamp: parsed.lastBackupTimestamp || 0,
        lastStatus: parsed.lastStatus || 'idle',
        lastMessage: parsed.lastMessage || ''
      };
    }
  } catch (e) {
    console.warn('Failed to read Google Sheets config from storage', e);
  }
  return {
    enabled: false,
    sheetUrl: '',
    scriptUrl: '',
    intervalMinutes: 60,
    lastBackupAt: '-',
    lastBackupTimestamp: 0,
    lastStatus: 'idle',
    lastMessage: ''
  };
};

export const saveGoogleSheetsConfig = (config: GoogleSheetsBackupConfig) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new Event('cms_gsheets_config_updated'));
  } catch (e) {
    console.warn('Failed to save Google Sheets config to storage', e);
  }
};

export const extractSpreadsheetId = (urlOrId: string): string => {
  if (!urlOrId) return '';
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  return trimmed;
};

export interface BackupDataSnapshot {
  schedules: any[];
  employees: any[];
  shifts: any[];
  jobdesks: any[];
  requests: any[];
  leaves: any[];
  announcements?: any[];
  holidays?: Record<string, string>;
  importantDays?: Record<string, string>;
  customAgents?: string[];
}

export interface RestoreSnapshotData {
  employees: any[];
  shifts: any[];
  jobdesks: any[];
  schedules: any[];
  requests: any[];
  leaves: any[];
  announcements: any[];
  holidays: Array<{ date: string; name: string; kind: 'holiday' | 'important' }>;
  customAgents: string[];
}

export type RestoreSectionKey =
  | 'employees'
  | 'shifts'
  | 'jobdesks'
  | 'schedules'
  | 'requests'
  | 'leaves'
  | 'announcements'
  | 'holidays'
  | 'customAgents';

export const formatBackupPayload = (snapshot: BackupDataSnapshot, sheetUrl: string) => {
  const cutoffIso = getRetentionCutoffIso(BACKUP_RETENTION_YEARS);
  const nowWita =
    new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Asia/Makassar'
    })
      .format(new Date())
      .replace(/\./g, ':') + ' WITA';

  const holidayRows: Array<[string, string, string]> = [];
  Object.entries(snapshot.holidays || {}).forEach(([date, name]) => {
    if (date && name && isWithinRetention(date, cutoffIso)) holidayRows.push([date, name, 'holiday']);
  });
  Object.entries(snapshot.importantDays || {}).forEach(([date, name]) => {
    if (date && name && isWithinRetention(date, cutoffIso)) holidayRows.push([date, name, 'important']);
  });
  holidayRows.sort((a, b) => a[0].localeCompare(b[0]));

  return {
    action: 'backup',
    retentionYears: BACKUP_RETENTION_YEARS,
    retentionCutoffDate: cutoffIso,
    sheetUrl: sheetUrl.trim(),
    spreadsheetId: extractSpreadsheetId(sheetUrl),
    timestamp: nowWita,
    schedules: (snapshot.schedules || [])
      .filter((s) => isWithinRetention(s.date, cutoffIso))
      .map((s) => [
      s.id || '',
      s.date || '',
      s.employeeId || '',
      s.employeeCode || '',
      s.employeeName || '',
      s.shiftCode || '',
      s.jobdeskCode || '',
      s.agent || '',
      s.location || '',
      s.publicationStatus || 'Published',
      s.note || '',
      s.updatedAt || nowWita
    ]),
    employees: (snapshot.employees || []).map((e) => [
      e.id || '',
      e.employeeNo || '',
      e.name || '',
      e.nickname || '',
      e.gender || 'male',
      e.religion || '',
      e.level || 'Junior',
      e.role || 'Employee',
      e.email || '',
      e.defaultLocation || 'Badung',
      e.status || 'active',
      e.joinDate || '',
      e.avatarColor || ''
    ]),
    shifts: (snapshot.shifts || []).map((sh) => [
      sh.id || '',
      sh.code || '',
      sh.name || '',
      sh.startTime || '',
      sh.endTime || '',
      Number(sh.endDayOffset || 0),
      sh.color || '#F9C900',
      sh.isOff ? 'TRUE' : 'FALSE',
      sh.status || 'active',
      sh.note || ''
    ]),
    jobdesks: (snapshot.jobdesks || []).map((jd) => [
      jd.id || '',
      jd.code || '',
      jd.name || '',
      jd.description || '',
      jd.color || '#38BDF8',
      jd.status || 'active'
    ]),
    requests: (snapshot.requests || [])
      .filter(
        (r) =>
          isWithinRetention(r.endDate || r.workDate, cutoffIso) ||
          (Boolean(r.swapDate) && isWithinRetention(r.swapDate, cutoffIso))
      )
      .map((r) => [
      r.id || '',
      r.requestType || '',
      r.requesterEmployeeId || '',
      r.requesterName || '',
      r.replacementEmployeeId || '',
      r.replacementName || '',
      r.workDate || '',
      r.endDate || '',
      Array.isArray(r.daysOfWeek) ? r.daysOfWeek.join(',') : '',
      r.swapDate || '',
      r.currentShift || '',
      r.requestedShift || '',
      r.requestedJobdesk || '',
      r.status || '',
      r.reason || '',
      r.rejectionReason || '',
      r.needReviewReason || '',
      r.createdAt || ''
    ]),
    leaves: (snapshot.leaves || [])
      .filter((l) => isWithinRetention(l.endDate || l.startDate, cutoffIso))
      .map((l) => [
      l.id || '',
      l.employeeId || '',
      l.employeeName || '',
      l.type || '',
      l.startDate || '',
      l.endDate || '',
      l.status || '',
      l.reason || '',
      l.rejectionReason || '',
      l.needReviewReason || '',
      l.createdAt || ''
    ]),
    announcements: (snapshot.announcements || [])
      .filter((a) => isWithinRetention(a.publishDate || a.createdAt, cutoffIso))
      .map((a) => [
      a.id || '',
      a.title || '',
      a.content || '',
      a.priority || 'Normal',
      a.status || 'Published',
      a.authorName || 'Administrator',
      a.publishDate || ''
    ]),
    holidays: holidayRows,
    customAgents: (snapshot.customAgents || []).map((name) => [name])
  };
};

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('ctso_cms_token');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

export const executeGoogleSheetsBackup = async (
  snapshot: BackupDataSnapshot,
  customConfig?: GoogleSheetsBackupConfig
): Promise<{ success: boolean; message: string; timestamp: string }> => {
  const config = customConfig || getGoogleSheetsConfig();

  if (!config.sheetUrl.trim()) {
    return {
      success: false,
      message: 'Link Google Sheets belum diisi.',
      timestamp: config.lastBackupAt || '-'
    };
  }

  const payload = formatBackupPayload(snapshot, config.sheetUrl);

  const targetEndpoint =
    config.scriptUrl.trim() ||
    (config.sheetUrl.includes('script.google.com') ? config.sheetUrl.trim() : '');

  if (!targetEndpoint) {
    return {
      success: false,
      message: 'Masukkan URL Web App Google Apps Script untuk menghubungkan penulisan otomatis ke Sheet.',
      timestamp: config.lastBackupAt || '-'
    };
  }

  // Attempt 1: Via Backend API (with JWT Authorization header)
  try {
    const res = await fetch(`${API_BASE}/gsheets/backup`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        scriptUrl: targetEndpoint,
        payload
      })
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success) {
        const msg = json.warning || 'Backup berhasil dikirim via server (9 tab).';
        const updated: GoogleSheetsBackupConfig = {
          ...config,
          lastBackupAt: payload.timestamp,
          lastBackupTimestamp: Date.now(),
          lastStatus: 'success',
          lastMessage: msg
        };
        saveGoogleSheetsConfig(updated);
        return {
          success: true,
          message: json.warning || 'Data berhasil di-backup ke Google Sheets (9 tab)!',
          timestamp: payload.timestamp
        };
      }
      return {
        success: false,
        message: json.error || 'Backup gagal diproses oleh Google Apps Script.',
        timestamp: config.lastBackupAt || '-'
      };
    }
  } catch {
    // Fallback to direct browser fetch
  }

  // Attempt 2: Direct Browser Fetch to Google Apps Script Web App
  try {
    await fetch(targetEndpoint, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const updated: GoogleSheetsBackupConfig = {
      ...config,
      lastBackupAt: payload.timestamp,
      lastBackupTimestamp: Date.now(),
      lastStatus: 'success',
      lastMessage: 'Backup berhasil dikirim ke Google Sheets.'
    };
    saveGoogleSheetsConfig(updated);

    return {
      success: true,
      message: 'Data berhasil di-backup ke Google Sheets!',
      timestamp: payload.timestamp
    };
  } catch (err: any) {
    const updated: GoogleSheetsBackupConfig = {
      ...config,
      lastStatus: 'error',
      lastMessage: err?.message || 'Gagal menghubungi Google Sheets.'
    };
    saveGoogleSheetsConfig(updated);
    return {
      success: false,
      message: err?.message || 'Gagal mengirim backup ke Google Sheets.',
      timestamp: config.lastBackupAt || '-'
    };
  }
};

function parseBool(v: any): boolean {
  if (typeof v === 'boolean') return v;
  const s = String(v || '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'ya';
}

function normalizeRestoreTabs(raw: Record<string, any>): RestoreSnapshotData {
  const rowsOf = (key: string): any[][] => (Array.isArray(raw?.[key]) ? raw[key] : []);
  const str = (v: any) => (v === null || v === undefined ? '' : String(v).trim());

  const schedules = rowsOf('schedules')
    .filter((r) => str(r[1]) && (str(r[2]) || str(r[3]) || str(r[4])))
    .map((r) => ({
      id: str(r[0]) || undefined,
      date: str(r[1]),
      employeeId: str(r[2]),
      employeeCode: str(r[3]),
      employeeName: str(r[4]),
      shiftCode: str(r[5]) || 'OFF',
      jobdeskCode: str(r[6]) || null,
      agent: str(r[7]) || null,
      location: str(r[8]) || null,
      publicationStatus: str(r[9]) || 'Published',
      note: str(r[10]) || null
    }));

  const employees = rowsOf('employees')
    .filter((r) => str(r[1]) || str(r[2]))
    .map((r) => ({
      id: str(r[0]) || undefined,
      employeeNo: str(r[1]),
      name: str(r[2]),
      nickname: str(r[3]) || null,
      gender: str(r[4]) || 'male',
      religion: str(r[5]) || null,
      level: str(r[6]) || 'Junior',
      role: str(r[7]) || 'Employee',
      email: str(r[8]) || '',
      defaultLocation: str(r[9]) || 'Badung',
      status: str(r[10]) || 'active',
      joinDate: str(r[11]) || null,
      avatarColor: str(r[12]) || undefined
    }));

  const shifts = rowsOf('shifts')
    .filter((r) => str(r[1]))
    .map((r) => ({
      id: str(r[0]) || undefined,
      code: str(r[1]),
      name: str(r[2]) || str(r[1]),
      startTime: str(r[3]) || '08:00',
      endTime: str(r[4]) || '16:00',
      endDayOffset: Number(r[5]) || 0,
      color: str(r[6]) || '#F9C900',
      isOff: parseBool(r[7]),
      status: str(r[8]) || 'active',
      note: str(r[9]) || ''
    }));

  const jobdesks = rowsOf('jobdesks')
    .filter((r) => str(r[1]))
    .map((r) => ({
      id: str(r[0]) || undefined,
      code: str(r[1]),
      name: str(r[2]) || str(r[1]),
      description: str(r[3]) || '',
      color: str(r[4]) || '#38BDF8',
      status: str(r[5]) || 'active'
    }));

  const requests = rowsOf('requests')
    .filter((r) => str(r[0]) && str(r[1]) && str(r[6]))
    .map((r) => ({
      id: str(r[0]),
      requestType: str(r[1]),
      requesterEmployeeId: str(r[2]),
      requesterName: str(r[3]),
      replacementEmployeeId: str(r[4]) || null,
      replacementName: str(r[5]) || null,
      workDate: str(r[6]),
      endDate: str(r[7]) || null,
      daysOfWeek: str(r[8]) || null,
      swapDate: str(r[9]) || null,
      currentShift: str(r[10]) || null,
      requestedShift: str(r[11]) || null,
      requestedJobdesk: str(r[12]) || null,
      status: str(r[13]) || 'Pending Approval',
      reason: str(r[14]) || '',
      rejectionReason: str(r[15]) || null,
      needReviewReason: str(r[16]) || null,
      createdAt: str(r[17]) || null
    }));

  const leaves = rowsOf('leaves')
    .filter((r) => str(r[0]) && str(r[2]) && str(r[4]))
    .map((r) => ({
      id: str(r[0]),
      employeeId: str(r[1]),
      employeeName: str(r[2]),
      type: str(r[3]) || 'Cuti Tahunan',
      startDate: str(r[4]),
      endDate: str(r[5]) || str(r[4]),
      status: str(r[6]) || 'Pending',
      reason: str(r[7]) || '',
      rejectionReason: str(r[8]) || null,
      needReviewReason: str(r[9]) || null,
      createdAt: str(r[10]) || null
    }));

  const announcements = rowsOf('announcements')
    .filter((r) => str(r[1]))
    .map((r) => ({
      id: str(r[0]) || undefined,
      title: str(r[1]),
      content: str(r[2]) || '',
      priority: str(r[3]) || 'Normal',
      status: str(r[4]) || 'Published',
      authorName: str(r[5]) || 'Administrator',
      publishDate: str(r[6]) || ''
    }));

  const holidays = rowsOf('holidays')
    .filter((r) => str(r[0]) && str(r[1]))
    .map((r) => ({
      date: str(r[0]),
      name: str(r[1]),
      kind: str(r[2]).toLowerCase() === 'important' ? ('important' as const) : ('holiday' as const)
    }));

  const customAgents = rowsOf('customAgents')
    .map((r) => str(r[0]))
    .filter(Boolean);

  return {
    employees,
    shifts,
    jobdesks,
    schedules,
    requests,
    leaves,
    announcements,
    holidays,
    customAgents
  };
}

export const fetchGoogleSheetsRestorePreview = async (
  customConfig?: GoogleSheetsBackupConfig
): Promise<{ success: boolean; data?: RestoreSnapshotData; error?: string }> => {
  const config = customConfig || getGoogleSheetsConfig();
  const targetEndpoint =
    config.scriptUrl.trim() ||
    (config.sheetUrl.includes('script.google.com') ? config.sheetUrl.trim() : '');

  if (!targetEndpoint) {
    return { success: false, error: 'URL Web App Google Apps Script belum diisi.' };
  }

  try {
    const res = await fetch(`${API_BASE}/gsheets/restore`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        scriptUrl: targetEndpoint,
        sheetUrl: config.sheetUrl.trim(),
        spreadsheetId: extractSpreadsheetId(config.sheetUrl)
      })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      return {
        success: false,
        error: json.detail || json.error || 'Gagal mengambil data dari Google Sheets.'
      };
    }
    return {
      success: true,
      data: normalizeRestoreTabs(json.data || {})
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Gagal menghubungi server saat mengambil data restore.'
    };
  }
};

export const executeRestoreFromSnapshot = async (
  snapshot: RestoreSnapshotData,
  sections: RestoreSectionKey[]
): Promise<{ success: boolean; counts?: Record<string, number>; error?: string }> => {
  try {
    const res = await fetch(`${API_BASE}/backup/restore`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ snapshot, sections })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      return {
        success: false,
        error: json.detail || json.error || 'Gagal melakukan restore ke database.'
      };
    }
    return { success: true, counts: json.counts || {} };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Gagal menghubungi server saat proses restore.'
    };
  }
};

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var ss = data.sheetUrl && data.sheetUrl.indexOf("docs.google.com/spreadsheets") !== -1
      ? SpreadsheetApp.openByUrl(data.sheetUrl)
      : SpreadsheetApp.getActiveSpreadsheet();

    function readTab(sheetName) {
      var sheet = ss.getSheetByName(sheetName);
      if (!sheet) return [];
      var values = sheet.getDataRange().getDisplayValues();
      return values.length > 1 ? values.slice(1) : [];
    }

    if (data.action === "restore") {
      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        schedules: readTab("Jadwal_Shift"),
        employees: readTab("Master_Karyawan"),
        shifts: readTab("Master_Shift"),
        jobdesks: readTab("Master_Jobdesk"),
        requests: readTab("Requests_Shift"),
        leaves: readTab("Leaves_Cuti"),
        announcements: readTab("Pengumuman"),
        holidays: readTab("Hari_Libur_Penting"),
        customAgents: readTab("Daftar_Agent")
      })).setMimeType(ContentService.MimeType.JSON);
    }

    function getCutoffIso() {
      if (data.retentionCutoffDate && /^\d{4}-\d{2}-\d{2}/.test(String(data.retentionCutoffDate))) {
        return String(data.retentionCutoffDate).slice(0, 10);
      }
      var d = new Date();
      var ty = d.getFullYear() - 2;
      var m = d.getMonth();
      var maxDay = new Date(ty, m + 1, 0).getDate();
      var day = Math.min(d.getDate(), maxDay);
      return ty + "-" + String(m + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    }

    var cutoffIso = getCutoffIso();
    function keepByDate(val) {
      var s = String(val || "").trim();
      var m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
      return !(m && m[1] < cutoffIso);
    }

    function filterRows(rows, primaryIdx, fallbackIdx, altIdx) {
      if (!rows || !rows.length) return [];
      return rows.filter(function(r) {
        var primary = r[primaryIdx];
        if ((!primary || !String(primary).trim()) && fallbackIdx !== undefined) {
          primary = r[fallbackIdx];
        }
        if (keepByDate(primary)) return true;
        if (altIdx !== undefined && String(r[altIdx] || "").trim() && keepByDate(r[altIdx])) {
          return true;
        }
        return false;
      });
    }

    function syncTab(sheetName, headers, rows) {
      var sheet = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
      sheet.clearContents();
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold").setBackground("#F9C900");
      if (rows && rows.length > 0) {
        var normalized = rows.map(function(r) {
          var out = [];
          for (var i = 0; i < headers.length; i++) {
            out.push(r && i < r.length && r[i] !== undefined && r[i] !== null ? r[i] : "");
          }
          return out;
        });
        sheet.getRange(2, 1, normalized.length, headers.length).setValues(normalized);
      }
    }

    syncTab("Jadwal_Shift", ["ID", "Tanggal", "ID Emp Internal", "ID Karyawan", "Nama Karyawan", "Kode Shift", "Jobdesk", "Agent", "Lokasi Hub", "Status", "Catatan", "Waktu Update"], filterRows(data.schedules, 1));
    syncTab("Master_Karyawan", ["ID", "ID Karyawan", "Nama", "Nama Panggilan", "Gender", "Agama", "Level", "Role", "Email", "Lokasi Default", "Status", "Tgl Gabung", "Warna Profil"], data.employees);
    syncTab("Master_Shift", ["ID", "Kode Shift", "Nama Shift", "Jam Mulai", "Jam Selesai", "Offset Hari", "Warna", "Is Off", "Status", "Catatan"], data.shifts);
    syncTab("Master_Jobdesk", ["ID", "Kode Jobdesk", "Nama Fungsi", "Deskripsi", "Warna", "Status"], data.jobdesks);
    syncTab("Requests_Shift", ["ID Request", "Jenis", "ID Pemohon", "Pemohon", "ID Pengganti", "Rekan Pengganti", "Start Date", "End Date", "Days Of Week", "Swap Date", "Shift Asal", "Shift Tujuan", "Jobdesk Tujuan", "Status", "Alasan", "Alasan Reject", "Alasan Need Review", "Waktu Dibuat"], filterRows(data.requests, 7, 6, 9));
    syncTab("Leaves_Cuti", ["ID Cuti", "ID Karyawan", "Nama Karyawan", "Kategori", "Tgl Mulai", "Tgl Selesai", "Status", "Alasan", "Alasan Reject", "Alasan Need Review", "Waktu Dibuat"], filterRows(data.leaves, 5, 4));
    syncTab("Pengumuman", ["ID", "Judul", "Isi", "Prioritas", "Status", "Penulis", "Tanggal"], filterRows(data.announcements, 6));
    syncTab("Hari_Libur_Penting", ["Tanggal", "Keterangan", "Jenis"], filterRows(data.holidays, 0));
    syncTab("Daftar_Agent", ["Nama Agent"], data.customAgents);

    return ContentService.createTextOutput(JSON.stringify({ ok: true, updatedAt: data.timestamp }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;
