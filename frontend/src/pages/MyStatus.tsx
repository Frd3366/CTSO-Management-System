import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PersonalStatusView } from '../components/analytics/PersonalStatusView';
import { getStoredHolidays, getStoredImportantDays, syncIndonesianHolidaysForYear } from '../utils/holidayUtils';
import { formatLocalDateIso, getTodayIso, parseLocalDate } from '../utils/dateUtils';
import { getAvatarInitials, getEmployeeAvatarColor } from '../utils/avatarColors';

export const MyStatus: React.FC = () => {
  const { currentUser, employees, schedules, shifts, jobdesks, requests, leaves } = useAuth();
  const [currentDateStr, setCurrentDateStr] = useState<string>(() => getTodayIso());
  const currentAnchorDate = useMemo(() => parseLocalDate(currentDateStr), [currentDateStr]);
  const [holidays, setHolidays] = useState<Record<string, string>>(() =>
    getStoredHolidays(currentAnchorDate.getFullYear())
  );
  const [importantDays, setImportantDays] = useState<Record<string, string>>(() =>
    getStoredImportantDays()
  );

  const currentYear = currentAnchorDate.getFullYear();
  const currentMonth = currentAnchorDate.getMonth();
  const monthName = currentAnchorDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  useEffect(() => {
    setHolidays(getStoredHolidays(currentYear));
    setImportantDays(getStoredImportantDays());
    syncIndonesianHolidaysForYear(currentYear);
    const onUpdated = () => {
      setHolidays(getStoredHolidays(currentYear));
      setImportantDays(getStoredImportantDays());
    };
    window.addEventListener('cms_holidays_updated', onUpdated);
    return () => window.removeEventListener('cms_holidays_updated', onUpdated);
  }, [currentYear]);

  // Strictly match ONLY the logged-in account owner
  const myEmployee = useMemo(() => {
    if (!currentUser) return null;
    const byIdOrNo = employees.find(
      (e) =>
        (currentUser.employeeId && (e.employeeNo === currentUser.employeeId || e.id === currentUser.employeeId)) ||
        (currentUser.email && e.email && e.email.toLowerCase() === currentUser.email.toLowerCase()) ||
        (currentUser.name && e.name.toLowerCase() === currentUser.name.toLowerCase())
    );
    return byIdOrNo || null;
  }, [currentUser, employees]);

  const handleNavigateMonth = (direction: 'prev' | 'next') => {
    const cur = new Date(currentAnchorDate);
    cur.setMonth(cur.getMonth() + (direction === 'next' ? 1 : -1));
    setCurrentDateStr(formatLocalDateIso(cur));
  };

  return (
    <div className="space-y-5 animate-fade-in pb-10">
      {/* Header & Month Navigator */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {(() => {
            const av = getEmployeeAvatarColor(
              [myEmployee?.id, myEmployee?.employeeNo, myEmployee?.email, myEmployee?.name, currentUser?.employeeId, currentUser?.userId, currentUser?.email, currentUser?.name],
              employees
            );
            return (
              <div
                style={{ backgroundColor: av.bg, color: av.text }}
                className="w-10 h-10 rounded-xl text-sm font-black flex items-center justify-center shadow-2xs shrink-0"
              >
                {getAvatarInitials(myEmployee?.name || currentUser?.name, currentUser?.avatarText || 'EM')}
              </div>
            );
          })()}
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-[#0F172A] dark:text-white tracking-tight">
              My Status
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-gray-300 mt-0.5">
              {myEmployee?.name || currentUser?.name || 'My Account'}
              {(myEmployee?.employeeNo || currentUser?.employeeId) && (
                <span className="font-mono text-slate-500 dark:text-gray-400">
                  {' '}• {myEmployee?.employeeNo || currentUser?.employeeId}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-white dark:bg-[#18181A] p-1 rounded-xl border border-slate-200 dark:border-white/10 shadow-2xs self-start md:self-auto">
          <button
            type="button"
            onClick={() => handleNavigateMonth('prev')}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg text-slate-600 dark:text-gray-300 transition-colors cursor-pointer"
            title="Previous Month"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="px-2 text-xs font-bold font-mono text-slate-800 dark:text-white min-w-[138px] text-center flex items-center justify-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-[#FFD416]/25 flex items-center justify-center shrink-0">
              <Calendar className="w-3.5 h-3.5 text-[#202020] dark:text-[#FFD416]" />
            </span>
            <span>{monthName}</span>
          </div>
          <button
            type="button"
            onClick={() => handleNavigateMonth('next')}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg text-slate-600 dark:text-gray-300 transition-colors cursor-pointer"
            title="Next Month"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCurrentDateStr(getTodayIso())}
            className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-gray-200 hover:bg-[#F9C900] hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            This Month
          </button>
        </div>
      </div>

      {/* Personal Status Content (strictly own account) */}
      <PersonalStatusView
        employee={myEmployee}
        fallbackName={currentUser?.name}
        fallbackEmployeeNo={currentUser?.employeeId}
        schedules={schedules}
        shifts={shifts}
        jobdesks={jobdesks}
        requests={requests}
        leaves={leaves}
        holidays={holidays}
        importantDays={importantDays}
        currentYear={currentYear}
        currentMonth={currentMonth}
        monthName={monthName}
        publishedOnly={currentUser?.role === 'Employee'}
      />
    </div>
  );
};
