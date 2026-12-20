import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient } from '../api/client';
import {
  getGoogleSheetsConfig,
  saveGoogleSheetsConfig,
  executeGoogleSheetsBackup,
  fetchGoogleSheetsRestorePreview,
  executeRestoreFromSnapshot,
  GoogleSheetsBackupConfig,
  RestoreSnapshotData,
  RestoreSectionKey,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  BACKUP_RETENTION_YEARS,
  getRetentionCutoffIso,
  isWithinRetention
} from '../utils/googleSheetsBackup';
import { formatDateDMY } from '../utils/dateUtils';
import { getStoredHolidays, getStoredImportantDays } from '../utils/holidayUtils';
import { getStoredAgents } from '../utils/agentStorage';
import {
  Database,
  FileSpreadsheet,
  Save,
  UploadCloud,
  DownloadCloud,
  Copy,
  Check,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Code2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldAlert
} from 'lucide-react';

const INTERVAL_OPTIONS = [
  { value: 15, label: 'Setiap 15 Menit' },
  { value: 30, label: 'Setiap 30 Menit' },
  { value: 60, label: 'Setiap 1 Jam (Default)' },
  { value: 180, label: 'Setiap 3 Jam' },
  { value: 360, label: 'Setiap 6 Jam' },
  { value: 720, label: 'Setiap 12 Jam' },
  { value: 1440, label: 'Setiap 24 Jam (Harian)' }
];

const RESTORE_SECTIONS: Array<{
  key: RestoreSectionKey;
  label: string;
  tabName: string;
  description: string;
}> = [
  { key: 'employees', label: 'Master Karyawan', tabName: 'Master_Karyawan', description: 'ID, nama, panggilan, gender, agama, level, role, email, lokasi, status.' },
  { key: 'shifts', label: 'Master Shift', tabName: 'Master_Shift', description: 'Kode shift, jam kerja, offset, warna, flag libur.' },
  { key: 'jobdesks', label: 'Master Jobdesk', tabName: 'Master_Jobdesk', description: 'Kode jobdesk, nama fungsi, deskripsi tugas, warna.' },
  { key: 'schedules', label: 'Jadwal Shift & Jobdesk', tabName: 'Jadwal_Shift', description: 'Penugasan harian, shift, jobdesk, agent, hub, catatan.' },
  { key: 'requests', label: 'Shift Requests', tabName: 'Requests_Shift', description: 'Riwayat pengajuan tukar shift, rentang tanggal, hari, alasan.' },
  { key: 'leaves', label: 'Leaves & Cuti', tabName: 'Leaves_Cuti', description: 'Riwayat cuti, sakit, ijin beserta alasan & status.' },
  { key: 'announcements', label: 'Announcements', tabName: 'Pengumuman', description: 'Pengumuman operasional & prioritas.' },
  { key: 'holidays', label: 'Hari Besar & Penting', tabName: 'Hari_Libur_Penting', description: 'Penanda tanggal libur nasional & hari penting.' },
  { key: 'customAgents', label: 'Daftar Agent', tabName: 'Daftar_Agent', description: 'Daftar opsi tag Agent yang sinkron ke semua device.' }
];

export const BackupRestore: React.FC = () => {
  const {
    currentUser,
    schedules,
    employees,
    shifts,
    jobdesks,
    requests,
    leaves,
    announcements,
    refreshFromServer
  } = useAuth();
  const { showToast } = useToast();

  const isAdmin = currentUser?.role === 'Admin' || (currentUser?.role as string) === 'Administrator';

  const [config, setConfig] = useState<GoogleSheetsBackupConfig>(getGoogleSheetsConfig);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [showScript, setShowScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Restore state
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [restorePreview, setRestorePreview] = useState<RestoreSnapshotData | null>(null);
  const [selectedSections, setSelectedSections] = useState<RestoreSectionKey[]>(
    RESTORE_SECTIONS.map((s) => s.key)
  );
  const [isRestoring, setIsRestoring] = useState(false);

  // Sync config from backend on mount
  useEffect(() => {
    apiClient
      .get<GoogleSheetsBackupConfig | null>('/gsheets/config', null)
      .then((data) => {
        if (data && typeof data === 'object' && ('sheetUrl' in data || 'scriptUrl' in data)) {
          setConfig((prev) => {
            const merged = { ...prev, ...data };
            saveGoogleSheetsConfig(merged);
            return merged;
          });
        }
      })
      .catch(() => {});

    const onUpdated = () => setConfig(getGoogleSheetsConfig());
    window.addEventListener('cms_gsheets_config_updated', onUpdated);
    return () => window.removeEventListener('cms_gsheets_config_updated', onUpdated);
  }, []);

  const retentionCutoffIso = useMemo(() => getRetentionCutoffIso(BACKUP_RETENTION_YEARS), []);

  const currentSnapshotStats = useMemo(() => {
    const holidays = getStoredHolidays();
    const importantDays = getStoredImportantDays();
    const customAgents = getStoredAgents();
    const counts: Record<RestoreSectionKey, number> = {
      employees: employees.length,
      shifts: shifts.length,
      jobdesks: jobdesks.length,
      schedules: schedules.filter((s) => isWithinRetention(s.date, retentionCutoffIso)).length,
      requests: requests.filter(
        (r) =>
          isWithinRetention(r.endDate || r.workDate, retentionCutoffIso) ||
          (Boolean(r.swapDate) && isWithinRetention(r.swapDate, retentionCutoffIso))
      ).length,
      leaves: leaves.filter((l) => isWithinRetention(l.endDate || l.startDate, retentionCutoffIso)).length,
      announcements: announcements.filter((a) =>
        isWithinRetention(a.publishDate || a.createdAt, retentionCutoffIso)
      ).length,
      holidays:
        Object.keys(holidays).filter((d) => isWithinRetention(d, retentionCutoffIso)).length +
        Object.keys(importantDays).filter((d) => isWithinRetention(d, retentionCutoffIso)).length,
      customAgents: customAgents.length
    };
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return { counts, total, holidays, importantDays, customAgents };
  }, [employees, shifts, jobdesks, schedules, requests, leaves, announcements, retentionCutoffIso]);

  const handleSaveConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSavingConfig(true);
    try {
      saveGoogleSheetsConfig(config);
      const isUp = await apiClient.isBackendAvailable();
      if (isUp) {
        await apiClient.post('/gsheets/config', config);
      }
      showToast('Konfigurasi Auto-Backup Google Sheets berhasil disimpan.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan konfigurasi ke server.', 'error');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleBackupNow = async () => {
    if (!config.sheetUrl.trim()) {
      showToast('Masukkan link Google Sheets terlebih dahulu.', 'warning');
      return;
    }
    setIsBackingUp(true);
    try {
      saveGoogleSheetsConfig(config);
      const res = await executeGoogleSheetsBackup(
        {
          schedules,
          employees,
          shifts,
          jobdesks,
          requests,
          leaves,
          announcements,
          holidays: currentSnapshotStats.holidays,
          importantDays: currentSnapshotStats.importantDays,
          customAgents: currentSnapshotStats.customAgents
        },
        config
      );
      setConfig(getGoogleSheetsConfig());
      showToast(res.message, res.success ? 'success' : 'error');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      showToast('Kode Google Apps Script (Backup & Restore) disalin.', 'success');
      window.setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      showToast('Gagal menyalin otomatis. Silakan salin manual dari kotak kode.', 'warning');
    }
  };

  const handleFetchRestorePreview = async () => {
    if (!isAdmin) {
      showToast('Hanya Administrator yang dapat menjalankan Restore database.', 'error');
      return;
    }
    setIsLoadingPreview(true);
    setRestorePreview(null);
    try {
      const res = await fetchGoogleSheetsRestorePreview(config);
      if (!res.success || !res.data) {
        showToast(res.error || 'Gagal mengambil data dari Google Sheets.', 'error');
        return;
      }
      setRestorePreview(res.data);
      const nonEmpty = RESTORE_SECTIONS.filter(
        (sec) => (res.data?.[sec.key]?.length || 0) > 0
      ).map((sec) => sec.key);
      setSelectedSections(nonEmpty);
      showToast('Preview data Google Sheets berhasil dimuat. Pilih data lalu klik Restore.', 'info');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const toggleSection = (key: RestoreSectionKey) => {
    setSelectedSections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview || selectedSections.length === 0) {
      showToast('Pilih minimal 1 kategori data untuk di-restore.', 'warning');
      return;
    }
    if (
      !window.confirm(
        `Restore ${selectedSections.length} kategori data terpilih dari Google Sheets ke database CMS? Data dengan ID/kode yang sama akan diperbarui.`
      )
    ) {
      return;
    }
    setIsRestoring(true);
    try {
      const res = await executeRestoreFromSnapshot(restorePreview, selectedSections);
      if (!res.success) {
        showToast(res.error || 'Restore gagal.', 'error');
        return;
      }
      await refreshFromServer();
      const summary = Object.entries(res.counts || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      showToast(`Restore selesai! (${summary || '0 baris'})`, 'success');
      setRestorePreview(null);
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F9C900]/20 text-[#8C6700] dark:text-[#F9C900] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
              Backup &amp; Restore
            </h1>
            <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
              Kelola jadwal Auto-Backup otomatis dan pemulihan (Restore) 9 tab data penting CMS dari/ke Google Sheets.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {config.sheetUrl && config.sheetUrl.includes('docs.google.com/spreadsheets') && (
            <a
              href={config.sheetUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-xs font-bold text-slate-700 dark:text-gray-200 inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Buka Sheet</span>
            </a>
          )}
          <button
            type="button"
            onClick={handleBackupNow}
            disabled={isBackingUp}
            className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" aria-hidden="true" />
            <span>{isBackingUp ? 'Membackup...' : 'Backup Sekarang'}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
            Status Auto-Backup
          </span>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                config.enabled ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
            <span className="text-base font-black text-[#111111] dark:text-white">
              {config.enabled ? 'Aktif' : 'Nonaktif'}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
            Interval Backup
          </span>
          <div className="mt-2 flex items-center gap-1.5 text-base font-black font-mono text-[#111111] dark:text-white">
            <Clock className="w-4 h-4 text-[#F9C900]" aria-hidden="true" />
            <span>{config.intervalMinutes} menit</span>
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
            Backup Terakhir
          </span>
          <div className="mt-2 text-xs font-mono font-bold text-[#111111] dark:text-white truncate">
            {config.lastBackupAt || '-'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
            Total Data Tercakup
          </span>
          <div className="mt-2 text-base font-black font-mono text-[#111111] dark:text-white">
            {currentSnapshotStats.total.toLocaleString('id-ID')} baris
          </div>
        </div>
      </div>

      {/* Retention Policy Notice */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/30 text-xs text-amber-900 dark:text-amber-200">
        <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <p>
          <strong>Retensi Otomatis Maks. {BACKUP_RETENTION_YEARS} Tahun (Mulai {formatDateDMY(retentionCutoffIso)}):</strong>{' '}
          data historis (Jadwal, Requests, Leaves, Announcements, Hari Libur &amp; Logs) yang lebih dari {BACKUP_RETENTION_YEARS} tahun otomatis dihapus dari Database dan tidak ikut di-backup/di-restore di Google Sheets. Master Data (Karyawan, Shift, Jobdesk, Daftar Agent, Akun) tetap tersimpan permanen.
        </p>
      </div>

      {/* Config & Backup Card */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-white/10 pb-3">
          <h2 className="text-sm font-black text-[#111111] dark:text-white flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Konfigurasi Google Sheets Backup</span>
          </h2>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#F9C900] cursor-pointer"
            />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Aktifkan Auto-Backup Otomatis
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Link Google Sheets (Tujuan Backup / Sumber Restore)
            </label>
            <input
              type="url"
              value={config.sheetUrl}
              onChange={(e) => setConfig((prev) => ({ ...prev, sheetUrl: e.target.value }))}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-black/25 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              URL Web App Google Apps Script
            </label>
            <input
              type="url"
              value={config.scriptUrl}
              onChange={(e) => setConfig((prev) => ({ ...prev, scriptUrl: e.target.value }))}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-black/25 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
          <div className="space-y-1">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Interval Auto-Backup
            </label>
            <select
              value={config.intervalMinutes}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, intervalMinutes: Number(e.target.value) || 60 }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#18181A] text-xs text-slate-800 dark:text-white"
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-1 lg:col-span-2 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowScript((v) => !v)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Script Apps Script</span>
              {showScript ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              type="submit"
              disabled={isSavingConfig}
              className="px-4 py-2 rounded-xl bg-[#111111] dark:bg-white text-[#F9C900] dark:text-[#111111] hover:opacity-90 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSavingConfig ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
            </button>
          </div>
        </div>

        {/* Last Status Banner */}
        {config.lastMessage && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2 ${
              config.lastStatus === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {config.lastStatus === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{config.lastMessage}</span>
          </div>
        )}

        {/* Collapsible Google Apps Script Template */}
        {showScript && (
          <div className="rounded-xl border border-slate-200 dark:border-white/15 bg-slate-950 text-slate-100 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#F9C900]">
                Kode Google Apps Script (Mendukung Backup &amp; Restore 9 Tab)
              </div>
              <button
                type="button"
                onClick={handleCopyScript}
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedScript ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedScript ? 'Disalin!' : 'Salin Script'}</span>
              </button>
            </div>
            <pre className="text-[11px] font-mono leading-relaxed overflow-x-auto max-h-72 text-slate-200">
              {GOOGLE_APPS_SCRIPT_TEMPLATE}
            </pre>
            <p className="text-[11px] text-slate-400">
              Buka Google Sheet → <strong>Extensions → Apps Script</strong> → tempel kode di atas → <strong>Deploy → New deployment / Manage deployments → Web app</strong> (Execute as: Me, Who has access: Anyone).
            </p>
          </div>
        )}
      </form>

      {/* Dataset Overview Table */}
      <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-2">
          <h2 className="text-sm font-black text-[#111111] dark:text-white">
            Daftar Data Penting yang Di-Backup (9 Tab Sheet)
          </h2>
          <span className="text-[11px] font-mono text-slate-500 dark:text-neutral-400">
            Total: {currentSnapshotStats.total} baris
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-white/5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              <tr>
                <th className="py-2.5 px-4">Kategori Data</th>
                <th className="py-2.5 px-4">Nama Tab Sheet</th>
                <th className="py-2.5 px-4">Cakupan Kolom</th>
                <th className="py-2.5 px-4 text-right">Jumlah Saat Ini</th>
                {restorePreview && <th className="py-2.5 px-4 text-right">Di Sheet (Restore)</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {RESTORE_SECTIONS.map((sec) => (
                <tr key={sec.key} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">{sec.label}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 dark:text-neutral-300">
                    {sec.tabName}
                  </td>
                  <td className="py-2.5 px-4 text-slate-500 dark:text-neutral-400">{sec.description}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                    {currentSnapshotStats.counts[sec.key]}
                  </td>
                  {restorePreview && (
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {restorePreview[sec.key]?.length || 0}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Section (Admin Only) */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-white/10 pb-3">
          <div>
            <h2 className="text-sm font-black text-[#111111] dark:text-white flex items-center gap-2">
              <DownloadCloud className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Restore Data dari Google Sheets</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
              Tarik snapshot dari Google Sheet yang terhubung, tinjau jumlah baris, lalu pilih kategori yang ingin di-restore ke PostgreSQL.
            </p>
          </div>

          {isAdmin ? (
            <button
              type="button"
              onClick={handleFetchRestorePreview}
              disabled={isLoadingPreview}
              className="px-4 py-2 rounded-xl border border-sky-300 dark:border-sky-700/60 bg-sky-50 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-sky-950/50 text-sky-800 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPreview ? 'animate-spin' : ''}`} />
              <span>{isLoadingPreview ? 'Mengambil Data...' : 'Ambil Data dari Sheet'}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/10 text-[11px] font-bold text-slate-500 dark:text-neutral-400">
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              Khusus Administrator
            </span>
          )}
        </div>

        {isAdmin && restorePreview && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                Proses Restore melakukan <strong>upsert</strong> (memperbarui data yang ID/kodenya cocok dan menambahkan yang hilang) dalam satu transaksi database. Tidak menghapus akun login user.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {RESTORE_SECTIONS.map((sec) => {
                const rowCount = restorePreview[sec.key]?.length || 0;
                const checked = selectedSections.includes(sec.key);
                return (
                  <label
                    key={sec.key}
                    className={`flex items-center justify-between gap-2 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#F9C900] bg-[#F9C900]/10 dark:bg-[#F9C900]/10'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSection(sec.key)}
                        className="w-4 h-4 rounded accent-[#F9C900] cursor-pointer shrink-0"
                      />
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {sec.label}
                      </span>
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white dark:bg-white/10 font-mono text-[10px] font-bold text-slate-700 dark:text-slate-200 shrink-0">
                      {rowCount} baris
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => setRestorePreview(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/10 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isRestoring || selectedSections.length === 0}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <DownloadCloud className="w-4 h-4" aria-hidden="true" />
                <span>{isRestoring ? 'Memproses Restore...' : `Restore ${selectedSections.length} Kategori`}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
