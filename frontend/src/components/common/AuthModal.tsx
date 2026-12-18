import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  ArrowRight,
  UserPlus,
  LogIn,
  User as UserIcon,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  X,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../api/client';
import { Modal } from './Modal';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialError?: string | null;
}

const RELIGION_OPTIONS = [
  'Islam',
  'Kristen Protestan',
  'Katolik',
  'Hindu',
  'Buddha',
  'Konghucu',
  'Lainnya',
];

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, initialError }) => {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [ssoConfig, setSsoConfig] = useState<{ enabled: boolean; app: string; authorizeUrl: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(initialError || null);

  // Register form state
  const [regEmployeeNo, setRegEmployeeNo] = useState('');
  const [regName, setRegName] = useState('');
  const [regNickname, setRegNickname] = useState('');
  const [regGender, setRegGender] = useState<'male' | 'female'>('male');
  const [regReligion, setRegReligion] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [registerSuccess, setRegisterSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (initialError) {
      setLoginError(initialError);
      setActiveTab('login');
    }
  }, [initialError]);

  useEffect(() => {
    if (!isOpen || ssoConfig !== null) return;
    let active = true;
    apiClient
      .get<{ enabled: boolean; app: string; authorizeUrl: string } | null>('/auth/sso/config', null)
      .then((cfg) => {
        if (active && cfg) setSsoConfig(cfg);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, ssoConfig]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!username.trim() || !password) {
      setLoginError('Silakan masukkan email/username dan kata sandi.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await login(username, password);
      if (result.success) {
        onClose();
        navigate('/dashboard', { replace: true });
      } else {
        setLoginError(result.error || 'Username / Email atau Kata Sandi salah. Silakan periksa kembali.');
      }
    } catch {
      setLoginError('Terjadi kesalahan saat memproses login.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);

    if (
      !regEmployeeNo.trim() ||
      !regName.trim() ||
      !regNickname.trim() ||
      !regReligion.trim() ||
      !regEmail.trim() ||
      !regPassword
    ) {
      setRegisterError('Mohon lengkapi seluruh kolom pendaftaran.');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setRegisterError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    if (regPassword.length < 8) {
      setRegisterError('Kata sandi minimal 8 karakter.');
      return;
    }

    setIsRegistering(true);
    try {
      const result = await register(regName, regEmail, regPassword, 'Employee', regEmployeeNo.trim(), {
        nickname: regNickname.trim(),
        gender: regGender,
        religion: regReligion,
      });
      if (result.success) {
        setUsername(regEmail.trim().toLowerCase());
        setPassword('');
        setRegEmployeeNo('');
        setRegName('');
        setRegNickname('');
        setRegGender('male');
        setRegReligion('');
        setRegEmail('');
        setRegPassword('');
        setRegConfirmPassword('');
        setLoginError(null);
        setRegisterSuccess(
          'Pendaftaran berhasil! Akun Anda (Level: Training, Role: Employee) sedang menunggu persetujuan (ACC) dari Admin sebelum dapat login.'
        );
        setActiveTab('login');
      } else {
        setRegisterError(result.error || 'Pendaftaran gagal.');
      }
    } catch {
      setRegisterError('Terjadi kesalahan saat mendaftarkan akun.');
    } finally {
      setIsRegistering(false);
    }
  };

  const inputBase =
    'w-full py-2 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-[#1E1E22] focus:border-[#F9C900] focus:ring-1 focus:ring-[#F9C900]';
  const labelBase = 'block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={activeTab === 'login' ? 'Masuk ke CTSO Management System' : 'Daftar Akun Baru'}
      maxWidth={activeTab === 'register' ? 'max-w-md' : 'max-w-sm'}
    >
      <div className="space-y-4">
        {/* Tab Switcher */}
        <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-white/[0.05] rounded-xl text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setActiveTab('login');
              setLoginError(null);
            }}
            className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'login'
                ? 'bg-white dark:bg-[#242428] text-slate-900 dark:text-white shadow-2xs font-bold'
                : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Masuk</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('register');
              setRegisterError(null);
            }}
            className={`py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'register'
                ? 'bg-white dark:bg-[#242428] text-slate-900 dark:text-white shadow-2xs font-bold'
                : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Daftar Akun</span>
          </button>
        </div>

        {activeTab === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {ssoConfig?.enabled && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    const sep = ssoConfig.authorizeUrl.includes('?') ? '&' : '?';
                    window.location.href = `${ssoConfig.authorizeUrl}${sep}next=${encodeURIComponent('/cms/dashboard')}`;
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#111111] hover:bg-[#1F1F1D] dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-[#111111] text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm border border-[#111111] dark:border-white/20 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#F9C900] dark:text-[#BF9C00]" aria-hidden="true" />
                  <span>Login with CTSO WorkSpace</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#F9C900] dark:text-[#BF9C00]" aria-hidden="true" />
                </button>
                <div className="relative flex items-center">
                  <div className="flex-grow border-t border-slate-200 dark:border-white/10" />
                  <span className="shrink mx-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                    atau akun lokal
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-white/10" />
                </div>
              </div>
            )}

            {registerSuccess && (
              <div
                role="status"
                className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/50 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5 animate-fade-in"
              >
                <CheckCircle2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 font-semibold leading-relaxed">{registerSuccess}</div>
                <button
                  type="button"
                  aria-label="Tutup pesan info"
                  onClick={() => setRegisterSuccess(null)}
                  className="p-0.5 text-amber-600 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200 rounded-md"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {loginError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700/50 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5 animate-fade-in"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 font-semibold leading-relaxed">{loginError}</div>
                <button
                  type="button"
                  aria-label="Tutup pesan error"
                  onClick={() => setLoginError(null)}
                  className="p-0.5 text-rose-500 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-200 rounded-md"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
                Email atau Employee ID
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  placeholder="Masukkan email atau Employee ID Anda"
                  className={`w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-[#1E1E22] ${
                    loginError
                      ? 'border-rose-400 focus:border-rose-500'
                      : 'border-slate-200 dark:border-white/10 focus:border-[#F9C900]'
                  }`}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 dark:text-neutral-300 mb-1.5">
                Kata Sandi
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (loginError) setLoginError(null);
                  }}
                  placeholder="••••••••"
                  className={`w-full pl-9 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-[#1E1E22] ${
                    loginError
                      ? 'border-rose-400 focus:border-rose-500'
                      : 'border-slate-200 dark:border-white/10 focus:border-[#F9C900]'
                  }`}
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-neutral-200 p-1 rounded-md"
                  title={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors shadow-2xs border border-[#E5B800] disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? (
                <span>Memproses...</span>
              ) : (
                <>
                  <span>Masuk</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </>
              )}
            </button>

            <div className="text-center text-[11px] text-slate-500 dark:text-neutral-400 pt-1">
              Belum punya akun?{' '}
              <button
                type="button"
                onClick={() => setActiveTab('register')}
                className="text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
              >
                Daftar sekarang
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
            {registerError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700/50 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5 animate-fade-in"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 font-semibold leading-relaxed">{registerError}</div>
                <button
                  type="button"
                  aria-label="Tutup pesan error"
                  onClick={() => setRegisterError(null)}
                  className="p-0.5 text-rose-500 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-200 rounded-md"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-emp-no" className={labelBase}>
                  ID Employee
                </label>
                <input
                  id="reg-emp-no"
                  type="text"
                  value={regEmployeeNo}
                  onChange={(e) => {
                    setRegEmployeeNo(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  placeholder="cth: 11907154"
                  className={`${inputBase} px-3 font-mono`}
                  required
                />
              </div>
              <div>
                <label htmlFor="reg-nickname" className={labelBase}>
                  Nama Panggilan
                </label>
                <input
                  id="reg-nickname"
                  type="text"
                  value={regNickname}
                  onChange={(e) => {
                    setRegNickname(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  placeholder="cth: Putu"
                  className={`${inputBase} px-3`}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-name" className={labelBase}>
                Nama Lengkap
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="reg-name"
                  type="text"
                  value={regName}
                  onChange={(e) => {
                    setRegName(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  placeholder="Nama Lengkap"
                  className={`${inputBase} pl-9 pr-3`}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-gender" className={labelBase}>
                  Gender
                </label>
                <select
                  id="reg-gender"
                  value={regGender}
                  onChange={(e) => setRegGender(e.target.value as 'male' | 'female')}
                  className={`${inputBase} px-3`}
                  required
                >
                  <option value="male">Laki-laki</option>
                  <option value="female">Perempuan</option>
                </select>
              </div>
              <div>
                <label htmlFor="reg-religion" className={labelBase}>
                  Agama
                </label>
                <select
                  id="reg-religion"
                  value={regReligion}
                  onChange={(e) => {
                    setRegReligion(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  className={`${inputBase} px-3`}
                  required
                >
                  <option value="">-- Pilih Agama --</option>
                  {RELIGION_OPTIONS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="reg-email" className={labelBase}>
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="reg-email"
                  type="email"
                  value={regEmail}
                  onChange={(e) => {
                    setRegEmail(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  placeholder="email@perusahaan.com"
                  className={`${inputBase} pl-9 pr-3`}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-password" className={labelBase}>
                Kata Sandi
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="reg-password"
                  type={showRegPassword ? 'text' : 'password'}
                  value={regPassword}
                  onChange={(e) => {
                    setRegPassword(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  placeholder="Minimal 8 karakter"
                  minLength={8}
                  className={`${inputBase} pl-9 pr-10`}
                  required
                />
                <button
                  type="button"
                  aria-label={showRegPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  onClick={() => setShowRegPassword(!showRegPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-neutral-200 p-1 rounded-md"
                  title={showRegPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                >
                  {showRegPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reg-confirm-password" className={labelBase}>
                Konfirmasi Kata Sandi
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="reg-confirm-password"
                  type={showRegConfirmPassword ? 'text' : 'password'}
                  value={regConfirmPassword}
                  onChange={(e) => {
                    setRegConfirmPassword(e.target.value);
                    if (registerError) setRegisterError(null);
                  }}
                  placeholder="Ulangi kata sandi"
                  className={`${inputBase} pl-9 pr-10`}
                  required
                />
                <button
                  type="button"
                  aria-label={showRegConfirmPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  onClick={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-neutral-200 p-1 rounded-md"
                  title={showRegConfirmPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                >
                  {showRegConfirmPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isRegistering}
              className="w-full mt-2 py-2.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors shadow-2xs border border-[#E5B800] disabled:opacity-50 cursor-pointer"
            >
              {isRegistering ? <span>Mendaftarkan...</span> : <span>Daftar Akun</span>}
            </button>

            <div className="text-center text-[11px] text-slate-500 dark:text-neutral-400 pt-1">
              Sudah punya akun?{' '}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('login');
                  setRegisterError(null);
                }}
                className="text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
              >
                Masuk di sini
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
