import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient } from '../api/client';
import { getEmployeeAvatarColor, getAvatarInitials } from '../utils/avatarColors';
import {
  User as UserIcon,
  KeyRound,
  Save,
  Camera,
  ShieldCheck,
  Lock,
  History,
  RefreshCw
} from 'lucide-react';

interface LoginHistoryItem {
  id: string;
  timestamp: string | null;
  ipAddress: string;
  method: string;
}

function formatLoginTimestamp(raw?: string | null): string {
  if (!raw) return '-';
  const s = raw.trim();
  const isNaiveIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const d = new Date(isNaiveIso ? `${s}Z` : s);
  if (Number.isNaN(d.getTime())) return s;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}, ${map.hour}:${map.minute}:${map.second} WITA`;
}

export const SettingsProfile: React.FC = () => {
  const { currentUser, employees, changeOwnPassword, updateOwnProfile } = useAuth();
  const { showToast } = useToast();

  const isAdmin =
    currentUser?.role === 'Admin' || (currentUser?.role as string) === 'Administrator';

  const userEmployee = employees.find(
    (e) => e.id === currentUser?.employeeId || e.employeeNo === currentUser?.employeeId || e.name === currentUser?.name
  );
  const userJabatan = userEmployee?.level || (currentUser?.role === 'Admin' ? 'Lead Operations' : currentUser?.role === 'SPV' ? 'Supervisor Operasional' : 'NOC Engineer');

  const [displayName, setDisplayName] = useState(currentUser?.name || '');
  const [email, setEmail] = useState(currentUser?.email || '');

  // Password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const loadLoginHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const res = await apiClient.get<{ success?: boolean; items?: LoginHistoryItem[] } | null>(
        '/auth/me/login-history',
        null
      );
      if (res && Array.isArray(res.items)) {
        setLoginHistory(res.items.slice(0, 10));
      } else if (currentUser?.lastLogin) {
        setLoginHistory([
          {
            id: 'last-local',
            timestamp: currentUser.lastLogin,
            ipAddress: '-',
            method: 'Password'
          }
        ]);
      } else {
        setLoginHistory([]);
      }
    } catch {
      setLoginHistory([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [currentUser?.lastLogin]);

  useEffect(() => {
    loadLoginHistory();
  }, [loadLoginHistory]);

  const profileAvatarColor = getEmployeeAvatarColor(
    [currentUser?.employeeId, currentUser?.userId, currentUser?.email, currentUser?.name],
    employees
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      showToast('Hanya Admin yang dapat mengubah data profil di halaman Employees.', 'error');
      return;
    }
    setIsSavingProfile(true);
    try {
      const res = await updateOwnProfile({ name: displayName, email });
      if (!res.success) {
        showToast(res.error || 'Gagal memperbarui profil.', 'error');
        return;
      }
      showToast(res.message || 'Profil Anda berhasil diperbarui.', 'success');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      showToast('Masukkan password saat ini.', 'error');
      return;
    }
    if (newPassword.length < 8) {
      showToast('Password baru minimal 8 karakter.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Konfirmasi password tidak cocok.', 'error');
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await changeOwnPassword(currentPassword, newPassword);
      if (!res.success) {
        showToast(res.error || 'Gagal mengubah password.', 'error');
        return;
      }
      showToast(
        res.message || 'Password berhasil diubah. Silakan gunakan password baru saat login berikutnya.',
        'success'
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } finally {
      setIsChangingPassword(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs">
        <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
          Account Profile
        </h1>
        <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
          Manage your personal information, profile photo, and password credentials.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        
        {/* User Card */}
        <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col items-center text-center space-y-3">
          <div className="relative">
            <div
              style={{ backgroundColor: profileAvatarColor.bg, color: profileAvatarColor.text }}
              className="w-16 h-16 rounded-2xl font-black text-lg flex items-center justify-center shadow-md ring-1 ring-black/10 dark:ring-white/20"
            >
              {getAvatarInitials(currentUser?.name, currentUser?.avatarText || 'US')}
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => showToast('Choose a profile image to upload.', 'info')}
                className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-[#F9C900] text-[#111111] hover:bg-[#E5B800] shadow-sm border border-[#E5B800]"
                title="Change Profile Photo"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{currentUser?.name}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">{currentUser?.userId}</p>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-white/10 w-full space-y-1 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex justify-between">
              <span className="text-slate-400 dark:text-slate-500">Role:</span>
              <strong className="text-[#111111] dark:text-[#F9C900]">{currentUser?.role}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400 dark:text-slate-500">Level:</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{userJabatan}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400 dark:text-slate-500">Status:</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400">Active</span>
            </div>
          </div>
        </div>

        {/* Edit Profile Form */}
        <div className="md:col-span-2 space-y-6">
          <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs space-y-4">
            <div className="border-b border-slate-100 dark:border-white/10 pb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                <UserIcon className="w-4 h-4 text-[#111111] dark:text-[#F9C900]" />
                <span>Informasi Profil Mandiri</span>
              </h3>
              {!isAdmin && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                  <Lock className="w-3 h-3" />
                  <span>Read-Only (Edit oleh Admin di Employees)</span>
                </span>
              )}
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Nama Tampilan</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  readOnly={!isAdmin}
                  disabled={!isAdmin}
                  className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs ${
                    isAdmin
                      ? 'bg-white dark:bg-black/20 text-slate-900 dark:text-white'
                      : 'bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Email Kontak</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  readOnly={!isAdmin}
                  disabled={!isAdmin}
                  className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs ${
                    isAdmin
                      ? 'bg-white dark:bg-black/20 text-slate-900 dark:text-white'
                      : 'bg-slate-50 dark:bg-white/5 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                  required
                />
              </div>

              {isAdmin ? (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingProfile ? 'Menyimpan...' : 'Simpan Perubahan Profil'}</span>
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  Perubahan nama atau email hanya dapat dilakukan oleh Admin melalui halaman <strong className="text-slate-700 dark:text-slate-200">Employees</strong>.
                </p>
              )}
            </form>
          </div>

          {/* Change Password Form (PRD Section 3.1 Profile menu) */}
          <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs space-y-4">
            <div className="border-b border-slate-100 dark:border-white/10 pb-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#111111] dark:text-[#F9C900]" />
                <span>Ganti Password Akun (Change Password)</span>
              </h3>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label htmlFor="current-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Password Saat Ini
                </label>
                <input
                  id="current-password"
                  name="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-slate-900 dark:text-white"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Password Baru
                  </label>
                  <input
                    id="new-password"
                    name="new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    placeholder="Minimal 8 karakter"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="confirm-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Ulangi Password Baru
                  </label>
                  <input
                    id="confirm-password"
                    name="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang password baru"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white dark:hover:bg-slate-200 hover:bg-slate-800 text-white dark:text-slate-900 text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{isChangingPassword ? 'Menyimpan...' : 'Update Password'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Login Time History (Limit 10) */}
          <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs space-y-3">
            <div className="border-b border-slate-100 dark:border-white/10 pb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                <History className="w-4 h-4 text-[#111111] dark:text-[#F9C900]" />
                <span>Riwayat Login (10 Terakhir)</span>
              </h3>
              <button
                type="button"
                onClick={loadLoginHistory}
                disabled={isLoadingHistory}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/10 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {isLoadingHistory ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 py-4 text-center">
                Memuat riwayat login...
              </p>
            ) : loginHistory.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 py-4 text-center">
                Belum ada riwayat login tercatat.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5">
                {loginHistory.map((item, idx) => (
                  <div
                    key={item.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 text-[10px] font-mono font-bold text-slate-400 dark:text-slate-500 shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                        {formatLoginTimestamp(item.timestamp)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          item.method === 'SSO'
                            ? 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                            : 'bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {item.method}
                      </span>
                      <span className="hidden sm:inline font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        {item.ipAddress}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

      </div>

    </div>
  );
};
