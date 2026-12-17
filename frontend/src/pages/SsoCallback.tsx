import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import cmsLogo from '../assets/cms-logo.jpeg';

function normalizeNextRoute(rawNext: string | null): string {
  const s = (rawNext || '').trim();
  if (!s || !s.startsWith('/') || s.startsWith('//') || s.includes('\\')) {
    return '/dashboard';
  }
  const stripped = s.startsWith('/cms') ? s.slice(4) || '/' : s;
  if (stripped === '/' || stripped === '/login' || stripped.startsWith('/auth/callback')) {
    return '/dashboard';
  }
  return stripped;
}

export const SsoCallback: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { loginWithSsoCode } = useAuth();
  const startedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const loginErr = searchParams.get('login_error') || searchParams.get('error');
    if (loginErr) {
      setError(loginErr);
      return;
    }

    const code = searchParams.get('code');
    if (!code) {
      setError('Kode login SSO tidak ditemukan pada URL callback.');
      return;
    }

    if (startedRef.current) return;
    startedRef.current = true;

    const target = normalizeNextRoute(searchParams.get('next'));
    loginWithSsoCode(code)
      .then((res) => {
        if (res.success) {
          navigate(target, { replace: true });
        } else {
          setError(res.error || 'Gagal memverifikasi login SSO dengan CTSO WorkSpace.');
        }
      })
      .catch(() => {
        setError('Terjadi kesalahan jaringan saat memproses login SSO.');
      });
  }, [searchParams, loginWithSsoCode, navigate]);

  return (
    <div className="min-h-screen bg-[#F5F5F2] flex flex-col items-center justify-center p-4 font-sans antialiased">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E7E6E0] shadow-lg p-6 text-center space-y-4">
        <img
          src={cmsLogo}
          alt="CMS Logo"
          className="w-14 h-14 mx-auto rounded-2xl object-cover border border-[#E7E6E0]"
        />
        {!error ? (
          <>
            <div className="w-7 h-7 mx-auto rounded-full border-2 border-[#F9C900] border-t-transparent animate-spin" />
            <div>
              <h1 className="text-sm font-bold text-[#111111]">Menghubungkan ke CTSO WorkSpace</h1>
              <p className="text-xs text-[#62615C] mt-1">
                Memverifikasi izin akses dan menyiapkan sesi CMS Anda...
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-start gap-2.5 text-left">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-semibold leading-relaxed">{error}</span>
            </div>
            <Link
              to="/login"
              className="w-full py-2.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] text-xs font-extrabold flex items-center justify-center gap-1.5 border border-[#E5B800] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Kembali ke Halaman Login</span>
            </Link>
          </>
        )}
      </div>
    </div>
  );
};
