import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Calendar, Clock, Sun, Moon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../api/client';
import { PixelOfficeStage, OfficeAvatarData, OfficeTVStats } from '../components/office3d/PixelOfficeStage';
import { AuthModal } from '../components/common/AuthModal';
import { EmployeeItem, JobdeskItem, ScheduleAssignment, ShiftMasterItem } from '../types';
import cmsLogo from '../assets/cms-logo.jpeg';

function getWitaClockParts(nowMs: number) {
  const wita = new Date(nowMs + 8 * 60 * 60 * 1000);
  const yyyy = wita.getUTCFullYear();
  const mm = String(wita.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(wita.getUTCDate()).padStart(2, '0');
  const hh = String(wita.getUTCHours()).padStart(2, '0');
  const min = String(wita.getUTCMinutes()).padStart(2, '0');
  const sec = String(wita.getUTCSeconds()).padStart(2, '0');

  const yesterdayDate = new Date(nowMs + 8 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000);
  const yYyyy = yesterdayDate.getUTCFullYear();
  const yMm = String(yesterdayDate.getUTCMonth() + 1).padStart(2, '0');
  const yDd = String(yesterdayDate.getUTCDate()).padStart(2, '0');

  const tomorrowDate = new Date(nowMs + 8 * 60 * 60 * 1000 + 24 * 60 * 60 * 1000);
  const tYyyy = tomorrowDate.getUTCFullYear();
  const tMm = String(tomorrowDate.getUTCMonth() + 1).padStart(2, '0');
  const tDd = String(tomorrowDate.getUTCDate()).padStart(2, '0');

  const displayDate = new Date(yyyy, Number(mm) - 1, Number(dd)).toLocaleDateString('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return {
    todayIso: `${yyyy}-${mm}-${dd}`,
    yesterdayIso: `${yYyyy}-${yMm}-${yDd}`,
    tomorrowIso: `${tYyyy}-${tMm}-${tDd}`,
    dateLabel: displayDate,
    timeLabel: `${hh}:${min}:${sec} WITA`,
    nowMinutes: wita.getUTCHours() * 60 + wita.getUTCMinutes(),
  };
}

function isOffOrAbsenceShift(shiftCode?: string, shift?: ShiftMasterItem): boolean {
  if (shift?.isOff) return true;
  const code = (shiftCode || '').trim().toLowerCase();
  if (!code) return true;
  return (
    code === 'off' ||
    code === 'day off' ||
    code === 'libur' ||
    code === 'cuti' ||
    code === 'leave' ||
    code === 'sakit' ||
    code === 'sick' ||
    code === 'ijin' ||
    code === 'izin' ||
    code === 'permit'
  );
}

function getOffCategoryOrder(shiftCode?: string): number {
  const code = (shiftCode || '').trim().toLowerCase();
  if (code === 'off' || code === 'day off' || code === 'libur') return 0;
  if (code.includes('cuti') || code.includes('leave')) return 1;
  if (code.includes('sakit') || code.includes('sick')) return 2;
  if (code.includes('ijin') || code.includes('izin') || code.includes('permit')) return 3;
  return 4;
}

function getOffShiftFallbackColor(shiftCode?: string): string {
  const code = (shiftCode || '').trim().toLowerCase();
  if (code.includes('sakit') || code.includes('sick')) return '#ef4444';
  if (code.includes('cuti') || code.includes('leave')) return '#8b5cf6';
  if (code.includes('ijin') || code.includes('izin') || code.includes('permit')) return '#f59e0b';
  return '#64748b';
}

function parseMinutes(hhmm?: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/**
 * Checks whether a shift assignment is actively on duty at the exact real WITA clock time.
 */
function isAssignmentActiveNow(
  assignmentDate: string,
  shift: ShiftMasterItem | undefined,
  todayIso: string,
  yesterdayIso: string,
  nowMinutes: number
): boolean {
  if (!shift || shift.isOff) return false;
  const startMin = parseMinutes(shift.startTime);
  const endMin = parseMinutes(shift.endTime);
  if (startMin === null || endMin === null) {
    return assignmentDate === todayIso;
  }

  const isOvernight = shift.endDayOffset > 0 || endMin <= startMin;
  if (!isOvernight) {
    return assignmentDate === todayIso && nowMinutes >= startMin && nowMinutes < endMin;
  }

  // Overnight shift (e.g., 23:00 - 07:00): active on start day after startMin, or next day before endMin
  if (assignmentDate === todayIso && nowMinutes >= startMin) return true;
  if (assignmentDate === yesterdayIso && nowMinutes < endMin) return true;
  return false;
}

interface LandingProps {
  openAuthModal?: boolean;
}

export const Landing: React.FC<LandingProps> = ({ openAuthModal = false }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, schedules, employees, shifts, jobdesks } = useAuth();
  const loginErrorParam = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get('login_error');
  }, [location.search]);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(() => openAuthModal || Boolean(loginErrorParam));

  useEffect(() => {
    if (openAuthModal || loginErrorParam) {
      setIsAuthModalOpen(true);
    }
  }, [openAuthModal, loginErrorParam]);

  const handleCloseAuthModal = () => {
    setIsAuthModalOpen(false);
    if (location.pathname === '/login' || loginErrorParam) {
      navigate('/live-workspace', { replace: true });
    }
  };
  const { theme, toggleTheme } = useTheme();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [publicSnapshot, setPublicSnapshot] = useState<{
    schedules: ScheduleAssignment[];
    employees: EmployeeItem[];
    shifts: ShiftMasterItem[];
    jobdesks: JobdeskItem[];
  } | null>(null);

  // Tick real-time WITA clock every second
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Fetch public live-workspace snapshot when not logged in so Landing always shows real DB roster
  useEffect(() => {
    if (isAuthenticated) return;
    let cancelled = false;
    const loadPublicWorkspace = async () => {
      try {
        const data = await apiClient.get<{
          schedules?: ScheduleAssignment[];
          employees?: EmployeeItem[];
          shifts?: ShiftMasterItem[];
          jobdesks?: JobdeskItem[];
        } | null>('/public/live-workspace', null);
        if (!cancelled && data && Array.isArray(data.schedules)) {
          setPublicSnapshot({
            schedules: data.schedules || [],
            employees: data.employees || [],
            shifts: data.shifts || [],
            jobdesks: data.jobdesks || [],
          });
        }
      } catch {
        // Ignore network errors; keep empty real state instead of dummy data
      }
    };
    loadPublicWorkspace();
    const poll = window.setInterval(loadPublicWorkspace, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [isAuthenticated]);

  const effectiveSchedules = isAuthenticated ? schedules : publicSnapshot?.schedules ?? schedules;
  const effectiveEmployees = isAuthenticated ? employees : publicSnapshot?.employees ?? employees;
  const effectiveShifts =
    isAuthenticated || !publicSnapshot?.shifts?.length ? shifts : publicSnapshot.shifts;
  const effectiveJobdesks =
    isAuthenticated || !publicSnapshot?.jobdesks?.length ? jobdesks : publicSnapshot.jobdesks;

  const wita = useMemo(() => getWitaClockParts(nowMs), [nowMs]);

  // Integrate avatars directly with CMS schedules matching the REAL current WITA hour!
  const { mainRoster, studioRoster, waitingRoster, waitingIsTomorrow, offDayRoster, tvStats } = useMemo(() => {
    const shiftByCode = new Map(effectiveShifts.map((s) => [s.code.toUpperCase(), s]));
    const jobdeskColorMap = new Map(effectiveJobdesks.map((j) => [j.code, j.color]));
    const findEmp = (a: { employeeId?: string; employeeCode?: string; employeeName?: string }) =>
      effectiveEmployees.find(
        (e) =>
          (a.employeeId && (e.id === a.employeeId || e.employeeNo === a.employeeId)) ||
          (a.employeeCode && e.employeeNo === a.employeeCode) ||
          (a.employeeName && e.name.trim().toLowerCase() === a.employeeName.trim().toLowerCase())
      );

    const getEmpKey = (a: ScheduleAssignment) => {
      const emp = findEmp(a);
      return (
        emp?.id ||
        a.employeeId ||
        a.employeeCode ||
        (a.employeeName || '').trim().toLowerCase()
      );
    };

    const dedupeAssignments = (list: ScheduleAssignment[]) => {
      const seen = new Set<string>();
      return list.filter((a) => {
        const key = getEmpKey(a);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };

    const toAvatarData = (a: ScheduleAssignment, isLive: boolean, forceLocation?: 'Badung' | 'Denpasar'): OfficeAvatarData => {
      const emp = findEmp(a);
      const shift = shiftByCode.get((a.shiftCode || '').toUpperCase());
      const jdCode = a.jobdeskCode || emp?.defaultJobdesk || 'OPS';
      const fullName = a.employeeName || emp?.name || 'Staff CTSO';
      const nickname = emp?.nickname?.trim() || undefined;
      const isOff = isOffOrAbsenceShift(a.shiftCode, shift);
      const shiftColor = shift?.color || (isOff ? getOffShiftFallbackColor(a.shiftCode) : '#FFD416');
      const loc: 'Badung' | 'Denpasar' =
        forceLocation || ((a.location || emp?.defaultLocation) === 'Denpasar' ? 'Denpasar' : 'Badung');
      return {
        id: a.id,
        name: nickname || fullName,
        nickname,
        fullName,
        gender: emp?.gender,
        role: emp?.level || 'Operations',
        shiftCode: a.shiftCode,
        shiftColor,
        startTime: shift?.startTime,
        jobdeskCode: jdCode,
        jobdeskColor: jobdeskColorMap.get(jdCode),
        location: loc,
        isLive,
      };
    };

    // 1. Exact real-time on-duty assignments at current WITA hour (moves from Waiting -> Main automatically on startTime)
    const activeNowAssignments = effectiveSchedules.filter((a) => {
      const shift = shiftByCode.get((a.shiftCode || '').toUpperCase());
      if (isOffOrAbsenceShift(a.shiftCode, shift)) return false;
      return isAssignmentActiveNow(a.date, shift, wita.todayIso, wita.yesterdayIso, wita.nowMinutes);
    });

    const activeEmpKeys = new Set(activeNowAssignments.map(getEmpKey).filter(Boolean));

    const badung = dedupeAssignments(
      activeNowAssignments.filter((a) => (a.location || findEmp(a)?.defaultLocation) !== 'Denpasar')
    );
    const denpasar = dedupeAssignments(
      activeNowAssignments.filter((a) => (a.location || findEmp(a)?.defaultLocation) === 'Denpasar')
    );

    const mainList: OfficeAvatarData[] = badung.map((a) => toAvatarData(a, true, 'Badung'));
    const studioList: OfficeAvatarData[] = denpasar.slice(0, 4).map((a) => toAvatarData(a, true, 'Denpasar'));

    // 2. Waiting Next Shift: upcoming non-off shifts later today (or tomorrow if none remain today)
    const upcomingToday = effectiveSchedules.filter((a) => {
      if (a.date !== wita.todayIso) return false;
      const shift = shiftByCode.get((a.shiftCode || '').toUpperCase());
      if (isOffOrAbsenceShift(a.shiftCode, shift)) return false;
      if (activeEmpKeys.has(getEmpKey(a))) return false;
      const startMin = parseMinutes(shift?.startTime);
      return startMin !== null && startMin > wita.nowMinutes;
    });

    const isTomorrowWaiting = upcomingToday.length === 0;
    const rawWaiting = isTomorrowWaiting
      ? effectiveSchedules.filter((a) => {
          if (a.date !== wita.tomorrowIso) return false;
          const shift = shiftByCode.get((a.shiftCode || '').toUpperCase());
          if (isOffOrAbsenceShift(a.shiftCode, shift)) return false;
          return !activeEmpKeys.has(getEmpKey(a));
        })
      : upcomingToday;

    const waitingList: OfficeAvatarData[] = dedupeAssignments(rawWaiting)
      .sort((a, b) => {
        const sA = parseMinutes(shiftByCode.get((a.shiftCode || '').toUpperCase())?.startTime) ?? 9999;
        const sB = parseMinutes(shiftByCode.get((b.shiftCode || '').toUpperCase())?.startTime) ?? 9999;
        if (sA !== sB) return sA - sB;
        return (a.employeeName || '').localeCompare(b.employeeName || '');
      })
      .map((a) => toAvatarData(a, false));

    // 3. Off Day today (Libur/OFF, Cuti, Sakit, Ijin)
    const rawOffDay = effectiveSchedules.filter((a) => {
      if (a.date !== wita.todayIso) return false;
      const shift = shiftByCode.get((a.shiftCode || '').toUpperCase());
      if (!isOffOrAbsenceShift(a.shiftCode, shift)) return false;
      return !activeEmpKeys.has(getEmpKey(a));
    });

    const offList: OfficeAvatarData[] = dedupeAssignments(rawOffDay)
      .sort((a, b) => {
        const catDiff = getOffCategoryOrder(a.shiftCode) - getOffCategoryOrder(b.shiftCode);
        if (catDiff !== 0) return catDiff;
        return (a.employeeName || '').localeCompare(b.employeeName || '');
      })
      .map((a) => toAvatarData(a, false));

    const jdCounts = new Map<string, number>();
    [...mainList, ...studioList].forEach((item) => {
      jdCounts.set(item.jobdeskCode, (jdCounts.get(item.jobdeskCode) || 0) + 1);
    });
    const jobdeskBars = Array.from(jdCounts.entries()).map(([code, count]) => ({
      code,
      count,
      color: jobdeskColorMap.get(code),
    }));

    const stats: OfficeTVStats = {
      dateLabel: `${wita.dateLabel} • ${wita.timeLabel.slice(0, 5)}`,
      totalOnDuty: mainList.length + studioList.length,
      badungCount: mainList.length,
      denpasarCount: studioList.length,
      jobdeskBars,
      tickerText: `CTSO MANAGEMENT SYSTEM   •   ${wita.dateLabel.toUpperCase()}   •   ${wita.timeLabel}   •   BADUNG: ${mainList.length}   •   DENPASAR: ${studioList.length}`,
    };

    return {
      mainRoster: mainList,
      studioRoster: studioList,
      waitingRoster: waitingList,
      waitingIsTomorrow: isTomorrowWaiting,
      offDayRoster: offList,
      tvStats: stats,
    };
  }, [effectiveSchedules, effectiveEmployees, effectiveShifts, effectiveJobdesks, wita]);

  if (openAuthModal && isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-[#F4F4F4] dark:bg-[#141414] text-[#202020] dark:text-[#F4F4F4] font-sans antialiased selection:bg-[#FFD416]/40">
      {/* Top CMS Navbar (Logo + Live Date & Clock + Theme Toggle) */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#202020]/95 backdrop-blur-md border-b border-slate-200 dark:border-neutral-800 shadow-topbar">
        <div className="max-w-[1520px] mx-auto px-3.5 sm:px-9 h-14 sm:h-[70px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <img
              src={cmsLogo}
              alt="CTSO Logo"
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl object-cover border border-slate-200 dark:border-neutral-700 shadow-clean shrink-0"
            />
            <div className="min-w-0">
              <span className="block text-xs sm:text-[17px] font-extrabold tracking-tight text-[#202020] dark:text-white leading-tight truncate">
                CTSO MANAGEMENT SYSTEM
              </span>
              <span className="block text-[10px] sm:text-xs font-medium text-[#647084] dark:text-neutral-400 truncate">
                Live Operational Workspace
              </span>
            </div>
          </div>

          {/* Live Hari, Tanggal & Jam WITA + Global Dark/Light Mode Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg sm:rounded-xl bg-[#F4F4F4] dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-[11px] sm:text-[13px] font-semibold text-[#202020] dark:text-neutral-200">
              <Calendar className="hidden sm:block w-4 h-4 text-[#BF9C00] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{wita.dateLabel}</span>
              <span className="hidden sm:inline text-slate-300 dark:text-neutral-600">•</span>
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#BF9C00] shrink-0" aria-hidden="true" />
              <span className="font-mono font-bold tabular-nums">{wita.timeLabel}</span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Beralih ke mode terang' : 'Beralih ke mode gelap'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-2 sm:p-2.5 rounded-lg sm:rounded-xl bg-[#F4F4F4] dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-200 hover:text-[#111111] dark:hover:text-white hover:border-[#FFD416] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFD416]" aria-hidden="true" />
              ) : (
                <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-[1520px] mx-auto px-3.5 sm:px-9 py-4 sm:py-6 pb-8 flex flex-col gap-4 sm:gap-5">
        {/* Hero Header (Left) + Masuk button positioned above top-right of animation frame */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-3 sm:gap-4">
          <div className="space-y-1.5 sm:space-y-2 max-w-3xl">
            <h1 className="text-[22px] sm:text-[34px] lg:text-[40px] font-black tracking-tight text-[#202020] dark:text-white leading-snug sm:leading-tight">
              Operasional Tim &amp;{' '}
              <span className="underline decoration-[#FFD416] decoration-[3px] sm:decoration-4 underline-offset-4">
                Jadwal Shift CTSO Real-Time
              </span>
            </h1>
            <p className="text-xs sm:text-[15px] text-[#647084] dark:text-neutral-400 leading-relaxed">
              Visualisasi operasional Badung dan Denpasar yang tersinkron otomatis dengan jadwal shift CTSO sesuai jam WITA saat ini.
            </p>
          </div>

          <div className="shrink-0 w-full sm:w-auto md:self-end">
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-extrabold text-[#202020] bg-[#FFD416] hover:bg-[#E5BD00] border border-[#E5BD00] shadow-gx transition-colors"
              >
                <span>Dashboard</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-extrabold text-[#202020] bg-[#FFD416] hover:bg-[#E5BD00] border border-[#E5BD00] shadow-gx transition-colors cursor-pointer"
              >
                <span>Masuk</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </section>

        {/* Dual Live 2D Pixel Art Stages: Badung & Denpasar */}
        <main className="flex-1">
          <PixelOfficeStage
            resetCounter={0}
            mainRoster={mainRoster}
            studioRoster={studioRoster}
            waitingRoster={waitingRoster}
            waitingIsTomorrow={waitingIsTomorrow}
            offDayRoster={offDayRoster}
            selectedJobdesk={null}
            tvStats={tvStats}
          />
        </main>
      </div>

      {!isAuthenticated && (
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={handleCloseAuthModal}
          initialError={loginErrorParam}
        />
      )}
    </div>
  );
};
