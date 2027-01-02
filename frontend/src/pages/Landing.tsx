import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Calendar, Clock, Sun, Moon } from 'lucide-react';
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

  const displayDate = new Date(yyyy, Number(mm) - 1, Number(dd)).toLocaleDateString('en-US', {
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

// Isolated 1-second WITA clock so ticking seconds never re-renders the PixelOfficeStage canvas
const LiveWitaClockBadge: React.FC = () => {
  const [tickMs, setTickMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const w = getWitaClockParts(tickMs);
  return (
    <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100/90 dark:bg-white/[0.06] text-[11px] font-mono">
      <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-neutral-300">
        <Calendar className="w-3.5 h-3.5 text-[#D9A700]" aria-hidden="true" />
        <span className="font-semibold">{w.dateLabel}</span>
      </span>
      <span className="w-px h-3.5 bg-slate-300 dark:bg-white/15" aria-hidden="true" />
      <span className="inline-flex items-center gap-1.5 font-extrabold text-[#111111] dark:text-[#FFD416]">
        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{w.timeLabel}</span>
      </span>
    </div>
  );
};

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
  // Update roster clock once per minute (instead of every second) to keep React & canvas ultra-light
  const [minuteTick, setMinuteTick] = useState(() => Math.floor(Date.now() / 60000));
  const [selectedJobdesk, setSelectedJobdesk] = useState<string | null>(null);
  const [publicSnapshot, setPublicSnapshot] = useState<{
    schedules: ScheduleAssignment[];
    employees: EmployeeItem[];
    shifts: ShiftMasterItem[];
    jobdesks: JobdeskItem[];
  } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setMinuteTick(Math.floor(Date.now() / 60000)), 30000);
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

  const wita = useMemo(() => getWitaClockParts(minuteTick * 60000), [minuteTick]);

  // Compute next shift handover countdown (0% server cost)
  const nextHandoverLabel = useMemo(() => {
    const working = effectiveShifts
      .filter((s) => !s.isOff && s.startTime && s.startTime.includes(':'))
      .map((s) => ({ code: s.code, startTime: s.startTime, mins: parseMinutes(s.startTime) }))
      .filter((x): x is { code: string; startTime: string; mins: number } => x.mins !== null);
    if (working.length === 0) return null;

    let best: { code: string; startTime: string; diff: number } | null = null;
    for (const sh of working) {
      let diff = sh.mins - wita.nowMinutes;
      if (diff <= 0) diff += 1440;
      if (!best || diff < best.diff) {
        best = { code: sh.code, startTime: sh.startTime, diff };
      }
    }
    if (!best) return null;
    const h = Math.floor(best.diff / 60);
    const m = best.diff % 60;
    const dur = h > 0 ? `${h}h ${m}m` : `${m}m`;
    return `Next Handover: ${best.code} (${best.startTime} WITA) in ${dur}`;
  }, [effectiveShifts, wita.nowMinutes]);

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
      const fullName = a.employeeName || emp?.name || 'CTSO Employee';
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
        endTime: shift?.endTime,
        jobdeskCode: jdCode,
        jobdeskColor: jobdeskColorMap.get(jdCode),
        agent: a.agent,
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
      {/* Top CMS Navbar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#202020]/95 backdrop-blur-md shadow-topbar">
        <div className="max-w-[1520px] mx-auto px-3.5 sm:px-9 h-14 sm:h-[70px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <img
              src={cmsLogo}
              alt="CTSO Logo"
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl object-cover shadow-clean shrink-0"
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

          <div className="flex items-center gap-2 shrink-0">
            <LiveWitaClockBadge />

            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={toggleTheme}
              aria-label="Toggle Dark Mode"
              title={theme === 'dark' ? 'Dark Mode: On' : 'Dark Mode: Off'}
              className={`relative inline-flex items-center w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD416] ${
                theme === 'dark' ? 'bg-[#FFD416]' : 'bg-slate-200 hover:bg-slate-300'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex items-center justify-center w-5 h-5 rounded-full shadow-xs transition-transform duration-200 ${
                  theme === 'dark'
                    ? 'translate-x-5 bg-[#111111] text-[#FFD416]'
                    : 'translate-x-0 bg-white text-amber-500'
                }`}
              >
                {theme === 'dark' ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
              </span>
            </button>

            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="min-w-[108px] inline-flex items-center justify-center px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-extrabold text-[#202020] bg-[#FFD416] hover:bg-[#E5BD00] border-0 outline-none shadow-gx transition-colors"
              >
                <span>Dashboard</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="min-w-[108px] inline-flex items-center justify-center px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-extrabold text-[#202020] bg-[#FFD416] hover:bg-[#E5BD00] border-0 outline-none shadow-gx transition-colors cursor-pointer"
              >
                <span>Login</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-[1520px] mx-auto px-3.5 sm:px-9 py-4 sm:py-6 pb-8 flex flex-col gap-4 sm:gap-5">
        {/* Hero Header + Handover Countdown + Jobdesk Filter Pills */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 sm:gap-4">
          <div className="space-y-1.5 sm:space-y-2 max-w-3xl">
            <h1 className="text-[22px] sm:text-[34px] lg:text-[40px] font-black tracking-tight text-[#202020] dark:text-white leading-snug sm:leading-tight">
              Real-Time CTSO Team Operations &amp;{' '}
              <span className="underline decoration-[#FFD416] decoration-[3px] sm:decoration-4 underline-offset-4">
                Shift Schedule
              </span>
            </h1>
            <p className="text-xs sm:text-[15px] text-[#647084] dark:text-neutral-400 leading-relaxed">
              Live operational visualization for Badung and Denpasar, automatically synced with the CTSO shift schedule in current WITA time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {nextHandoverLabel && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-[11px] font-mono font-bold">
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>{nextHandoverLabel}</span>
              </span>
            )}

            {effectiveJobdesks.length > 0 && (
              <div
                className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#202020] text-[11px] font-bold shadow-2xs"
                role="group"
                aria-label="Filter jobdesk highlight"
              >
                <button
                  type="button"
                  onClick={() => setSelectedJobdesk(null)}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    selectedJobdesk === null
                      ? 'bg-[#111111] text-[#FFD416] dark:bg-[#FFD416] dark:text-[#111111]'
                      : 'text-slate-600 dark:text-neutral-300 hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  All
                </button>
                {effectiveJobdesks.map((jd) => (
                  <button
                    key={jd.code}
                    type="button"
                    onClick={() => setSelectedJobdesk(selectedJobdesk === jd.code ? null : jd.code)}
                    className={`px-2.5 py-1 rounded-lg font-mono transition-colors cursor-pointer ${
                      selectedJobdesk === jd.code
                        ? 'bg-[#111111] text-[#FFD416] dark:bg-[#FFD416] dark:text-[#111111]'
                        : 'text-slate-600 dark:text-neutral-300 hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    {jd.code}
                  </button>
                ))}
              </div>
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
            selectedJobdesk={selectedJobdesk}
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
