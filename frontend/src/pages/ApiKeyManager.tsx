import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  Plus,
  Copy,
  Check,
  Trash2,
  Power,
  Eye,
  Pencil,
  ShieldAlert,
  Terminal,
  RefreshCw,
} from 'lucide-react';
import { apiClient, API_BASE } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';

interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  accessMode: 'read' | 'read_write';
  scopes: string[];
  isActive: boolean;
  createdBy: string;
  createdAt: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

const LOCAL_STORAGE_KEY = 'ctso_cms_local_api_keys';

const SCOPE_OPTIONS: { id: string; label: string; endpoint: string }[] = [
  { id: 'employees', label: 'Employees', endpoint: '/employees' },
  { id: 'schedules', label: 'Schedules', endpoint: '/schedules' },
  { id: 'shifts', label: 'Shift Master', endpoint: '/shifts' },
  { id: 'jobdesks', label: 'Jobdesk Master', endpoint: '/jobdesks' },
  { id: 'requests', label: 'Requests', endpoint: '/requests' },
  { id: 'leaves', label: 'Leaves', endpoint: '/leaves' },
  { id: 'announcements', label: 'Announcements', endpoint: '/announcements' },
  { id: 'holidays', label: 'Holidays', endpoint: '/holidays' },
  { id: 'logs', label: 'Activity & History Logs', endpoint: '/activity-logs' },
];

const EXPIRY_OPTIONS = [
  { value: '', label: 'Tanpa batas waktu' },
  { value: '30', label: '30 Hari' },
  { value: '90', label: '90 Hari' },
  { value: '365', label: '1 Tahun (365 Hari)' },
];

function parseApiTimestamp(raw?: string | null): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  const isNaiveIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const d = new Date(isNaiveIso ? `${s}Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateTimeShort(raw?: string | null): string {
  if (!raw) return '-';
  const d = parseApiTimestamp(raw);
  if (!d) return raw;
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const sec = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}, ${hh}:${min}:${sec}`;
}

export const ApiKeyManager: React.FC = () => {
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isOfflineMode, setIsOfflineMode] = useState(false);

  // Create modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formAccessMode, setFormAccessMode] = useState<'read' | 'read_write'>('read');
  const [formAllScopes, setFormAllScopes] = useState(true);
  const [formScopes, setFormScopes] = useState<string[]>(['employees', 'schedules']);
  const [formExpiresDays, setFormExpiresDays] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // One-time revealed key after generation
  const [revealedKey, setRevealedKey] = useState<{ name: string; rawKey: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<ApiKeyItem | null>(null);

  const isAdmin = currentUser?.role === 'Admin';
  const baseApiUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${API_BASE}` : API_BASE;

  const loadLocalKeys = (): ApiKeyItem[] => {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const saveLocalKeys = (items: ApiKeyItem[]) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  };

  const fetchKeys = useCallback(async () => {
    setIsLoading(true);
    try {
      const backendUp = await apiClient.isBackendAvailable();
      if (!backendUp) {
        setIsOfflineMode(true);
        setKeys(loadLocalKeys());
        return;
      }
      setIsOfflineMode(false);
      const res = await apiClient.get<{ success?: boolean; items?: ApiKeyItem[] } | null>(
        '/api-keys',
        null
      );
      if (res && Array.isArray(res.items)) {
        setKeys(res.items);
      } else {
        setKeys([]);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const copyToClipboard = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tag);
      showToast('Berhasil disalin ke clipboard.', 'success');
      window.setTimeout(() => setCopiedId((prev) => (prev === tag ? null : prev)), 2000);
    } catch {
      showToast('Gagal menyalin otomatis. Silakan salin manual.', 'warning');
    }
  };

  const toggleScope = (scopeId: string) => {
    setFormScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((s) => s !== scopeId) : [...prev, scopeId]
    );
  };

  const handleOpenCreate = () => {
    setFormName('');
    setFormAccessMode('read');
    setFormAllScopes(true);
    setFormScopes(['employees', 'schedules']);
    setFormExpiresDays('');
    setIsCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanName = formName.trim();
    if (!cleanName) {
      showToast('Nama integrasi / API Key wajib diisi.', 'error');
      return;
    }
    const scopes = formAllScopes ? ['all'] : formScopes;
    if (scopes.length === 0) {
      showToast('Pilih minimal satu scope modul.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      if (isOfflineMode) {
        const rand = Array.from(crypto.getRandomValues(new Uint8Array(24)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const rawKey = `ctso_live_${rand}`;
        const expiresAt =
          formExpiresDays && Number(formExpiresDays) > 0
            ? new Date(Date.now() + Number(formExpiresDays) * 86400000).toISOString()
            : null;
        const created: ApiKeyItem = {
          id: `key_${Date.now()}`,
          name: cleanName,
          keyPrefix: rawKey.slice(0, 18),
          accessMode: formAccessMode,
          scopes,
          isActive: true,
          createdBy: currentUser?.name || 'Admin',
          createdAt: new Date().toISOString(),
          lastUsedAt: null,
          expiresAt,
        };
        const next = [created, ...keys];
        setKeys(next);
        saveLocalKeys(next);
        setRevealedKey({ name: cleanName, rawKey });
        setIsCreateOpen(false);
        showToast(`API Key "${cleanName}" berhasil dibuat (mode lokal).`, 'success');
        return;
      }

      const res = await apiClient.post<{
        success?: boolean;
        apiKey?: ApiKeyItem;
        rawKey?: string;
        detail?: string;
      }>('/api-keys', {
        name: cleanName,
        accessMode: formAccessMode,
        scopes,
        expiresInDays: formExpiresDays ? Number(formExpiresDays) : null,
      });

      const body = res.data;
      if (res.success && body?.apiKey && body?.rawKey) {
        setKeys((prev) => [body.apiKey!, ...prev]);
        setRevealedKey({ name: body.apiKey.name, rawKey: body.rawKey });
        setIsCreateOpen(false);
        showToast(`API Key "${body.apiKey.name}" berhasil dibuat.`, 'success');
      } else {
        showToast(res.error || body?.detail || 'Gagal membuat API Key.', 'error');
      }
    } catch {
      showToast('Terjadi kesalahan saat membuat API Key.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (item: ApiKeyItem) => {
    if (!isAdmin) return;
    const nextActive = !item.isActive;
    if (isOfflineMode) {
      const next = keys.map((k) => (k.id === item.id ? { ...k, isActive: nextActive } : k));
      setKeys(next);
      saveLocalKeys(next);
      showToast(
        `API Key "${item.name}" ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'info'
      );
      return;
    }

    try {
      const res = await apiClient.put<{ success?: boolean; apiKey?: ApiKeyItem }>(
        `/api-keys/${item.id}`,
        { isActive: nextActive }
      );
      const updated = res.data?.apiKey;
      if (res.success && updated) {
        setKeys((prev) => prev.map((k) => (k.id === item.id ? updated : k)));
        showToast(
          `API Key "${item.name}" ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
          'info'
        );
      } else {
        showToast(res.error || 'Gagal memperbarui status API Key.', 'error');
      }
    } catch {
      showToast('Gagal memperbarui status API Key.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!isAdmin || !deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    if (isOfflineMode) {
      const next = keys.filter((k) => k.id !== target.id);
      setKeys(next);
      saveLocalKeys(next);
      showToast(`API Key "${target.name}" berhasil dihapus.`, 'success');
      return;
    }

    try {
      await apiClient.delete(`/api-keys/${target.id}`);
      setKeys((prev) => prev.filter((k) => k.id !== target.id));
      showToast(`API Key "${target.name}" berhasil dicabut & dihapus.`, 'success');
    } catch {
      showToast('Gagal menghapus API Key.', 'error');
    }
  };

  const sampleCurlRead = `curl -H "X-API-Key: ${revealedKey?.rawKey || 'ctso_live_YOUR_API_KEY'}" \\\n  "${baseApiUrl}/schedules"`;
  const sampleCurlWrite = `curl -X POST "${baseApiUrl}/announcements" \\\n  -H "X-API-Key: ${revealedKey?.rawKey || 'ctso_live_YOUR_API_KEY'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title":"Maintenance","content":"Jadwal pemeliharaan pukul 23:00 WITA","status":"Published"}'`;

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
              API Manager
            </h1>
            {isOfflineMode && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                Local Preview
              </span>
            )}
          </div>
          <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
            Kelola API Key eksternal (Read-Only maupun Read &amp; Write) untuk integrasi bot, dashboard, atau sistem lain.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchKeys}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 transition-colors cursor-pointer"
            title="Refresh daftar API Key"
            aria-label="Refresh daftar API Key"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-extrabold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Generate API Key</span>
            </button>
          )}
        </div>
      </div>

      {/* One-time Raw Key Reveal Banner */}
      {revealedKey && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-2xl p-4 space-y-2.5 animate-fade-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <span className="text-xs font-extrabold">
                API Key &ldquo;{revealedKey.name}&rdquo; Berhasil Dibuat — Simpan Sekarang!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRevealedKey(null)}
              className="text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <p className="text-[11px] text-amber-800 dark:text-amber-300">
            Demi keamanan, kunci asli hanya ditampilkan <strong>satu kali</strong> dan disimpan dalam bentuk hash SHA-256 di server.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#141416] border border-amber-300/80 dark:border-amber-700/50 text-xs font-mono font-bold text-slate-900 dark:text-white break-all select-all">
              {revealedKey.rawKey}
            </code>
            <button
              type="button"
              onClick={() => copyToClipboard(revealedKey.rawKey, 'rawKey')}
              className="px-3.5 py-2 rounded-xl bg-[#111111] hover:bg-[#242426] dark:bg-[#F9C900] dark:hover:bg-[#E5B800] text-white dark:text-[#111111] text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              {copiedId === 'rawKey' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'rawKey' ? 'Tersalin' : 'Salin Key'}</span>
            </button>
          </div>
        </div>
      )}

      {/* API Keys Table */}
      <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-white/[0.04] border-b border-slate-200 dark:border-white/10 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
              <tr>
                <th className="py-3 px-4">Nama Integrasi</th>
                <th className="py-3 px-4">Prefix Key</th>
                <th className="py-3 px-4">Akses</th>
                <th className="py-3 px-4">Scope Modul</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Terakhir Dipakai</th>
                <th className="py-3 px-4">Kedaluwarsa</th>
                {isAdmin && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {!isLoading && keys.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="py-12 px-4 text-center text-slate-500 dark:text-gray-400">
                    <KeyRound className="w-8 h-8 mx-auto mb-2 opacity-25" aria-hidden="true" />
                    <p className="font-semibold">Belum ada API Key yang dibuat.</p>
                    <p className="text-[11px] mt-0.5">
                      Klik tombol <strong>Generate API Key</strong> di atas untuk membuat kunci akses integrasi.
                    </p>
                  </td>
                </tr>
              )}
              {keys.map((k) => {
                const expDate = parseApiTimestamp(k.expiresAt);
                const isExpired = Boolean(expDate && expDate.getTime() < Date.now());
                return (
                  <tr key={k.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#111111] dark:text-white">{k.name}</div>
                      <div className="text-[10px] text-slate-400 dark:text-neutral-500">
                        Dibuat: {formatDateTimeShort(k.createdAt)} {k.createdBy ? `• ${k.createdBy}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700 dark:text-neutral-300">
                      {k.keyPrefix}••••
                    </td>
                    <td className="py-3 px-4">
                      {k.accessMode === 'read_write' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          Read &amp; Write
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-300">
                          <Eye className="w-3 h-3" aria-hidden="true" />
                          Read Only
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {k.scopes.includes('all') ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-neutral-200">
                            Semua Modul
                          </span>
                        ) : (
                          k.scopes.map((sc) => (
                            <span
                              key={sc}
                              className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-neutral-300"
                            >
                              {sc}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      {isExpired ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300">
                          Expired
                        </span>
                      ) : k.isActive ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          Active
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 dark:bg-white/10 text-slate-500 dark:text-neutral-400">
                          Nonaktif
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-neutral-400">
                      {formatDateTimeShort(k.lastUsedAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-neutral-400">
                      {k.expiresAt ? formatDateTimeShort(k.expiresAt) : 'Tanpa batas'}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(k)}
                            title={k.isActive ? 'Nonaktifkan API Key' : 'Aktifkan API Key'}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              k.isActive
                                ? 'border-slate-200 dark:border-white/15 text-emerald-600 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-white/10'
                                : 'border-slate-200 dark:border-white/15 text-slate-400 hover:bg-slate-50 dark:hover:bg-white/10'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(k)}
                            title="Hapus & Cabut API Key"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-white/15 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Usage & Endpoint Reference */}
      <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-[#BF9C00] dark:text-[#F9C900]" aria-hidden="true" />
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#111111] dark:text-white">
            Cara Penggunaan &amp; Endpoint Tersedia
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-neutral-300">
              <span>Contoh Read (GET Jadwal)</span>
              <button
                type="button"
                onClick={() => copyToClipboard(sampleCurlRead, 'curlRead')}
                className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {copiedId === 'curlRead' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>Salin</span>
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
              {sampleCurlRead}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-neutral-300">
              <span>Contoh Write (POST Pengumuman — butuh Read &amp; Write)</span>
              <button
                type="button"
                onClick={() => copyToClipboard(sampleCurlWrite, 'curlWrite')}
                className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {copiedId === 'curlWrite' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>Salin</span>
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
              {sampleCurlWrite}
            </pre>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap gap-2 text-[11px]">
          {SCOPE_OPTIONS.map((sc) => (
            <span
              key={sc.id}
              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-neutral-300 font-mono"
            >
              {API_BASE}
              {sc.endpoint}
            </span>
          ))}
        </div>
      </div>

      {/* Create API Key Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Generate API Key Baru"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="apikey-name" className="block text-xs font-bold text-slate-700 dark:text-neutral-300 mb-1.5">
              Nama Integrasi / Label
            </label>
            <input
              id="apikey-name"
              type="text"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="cth: Integrasi Bot Telegram / Dashboard Grafana"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
              required
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-slate-700 dark:text-neutral-300 mb-1.5">
              Tingkat Akses
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormAccessMode('read')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  formAccessMode === 'read'
                    ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-neutral-400'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Read Only</span>
                </div>
                <p className="text-[10px] opacity-80 mt-0.5">Hanya mengambil data (GET)</p>
              </button>

              <button
                type="button"
                onClick={() => setFormAccessMode('read_write')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  formAccessMode === 'read_write'
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-neutral-400'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Read &amp; Write</span>
                </div>
                <p className="text-[10px] opacity-80 mt-0.5">GET, POST, PUT, DELETE</p>
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-slate-700 dark:text-neutral-300">
                Scope Modul
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formAllScopes}
                  onChange={(e) => setFormAllScopes(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#F9C900] cursor-pointer"
                />
                <span>Semua Modul</span>
              </label>
            </div>

            {!formAllScopes && (
              <div className="grid grid-cols-2 gap-1.5 p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
                {SCOPE_OPTIONS.map((sc) => (
                  <label
                    key={sc.id}
                    className="inline-flex items-center gap-2 text-[11px] text-slate-700 dark:text-neutral-200 cursor-pointer py-0.5"
                  >
                    <input
                      type="checkbox"
                      checked={formScopes.includes(sc.id)}
                      onChange={() => toggleScope(sc.id)}
                      className="w-3.5 h-3.5 accent-[#F9C900] cursor-pointer"
                    />
                    <span>{sc.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="apikey-expiry" className="block text-xs font-bold text-slate-700 dark:text-neutral-300 mb-1.5">
              Masa Berlaku
            </label>
            <select
              id="apikey-expiry"
              value={formExpiresDays}
              onChange={(e) => setFormExpiresDays(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-white dark:bg-[#18181A]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-extrabold transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? 'Membuat...' : 'Generate Key'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus & Cabut API Key"
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-neutral-300 leading-relaxed">
            Yakin ingin menghapus API Key <strong>{deleteTarget?.name}</strong> (
            <code>{deleteTarget?.keyPrefix}••••</code>)? Semua integrasi yang menggunakan kunci ini akan langsung terputus.
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Hapus Permanen
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
