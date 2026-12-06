import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, History } from 'lucide-react';
import { ScheduleHistory } from './ScheduleHistory';
import { ActivityLogList } from './ActivityLogList';

type LoggingTab = 'schedule-history' | 'activity-logs';

export const Logging: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab: LoggingTab =
    searchParams.get('tab') === 'activity-logs' ? 'activity-logs' : 'schedule-history';
  const [activeTab, setActiveTab] = useState<LoggingTab>(initialTab);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'activity-logs' || paramTab === 'schedule-history') {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  const handleTabChange = (tab: LoggingTab) => {
    setActiveTab(tab);
    setSearchParams(tab === 'schedule-history' ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Combined Page Header & Menu Switcher */}
      <div className="bg-white dark:bg-[#18181A] p-2 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="px-2">
          <h1 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight">
            Logging
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleTabChange('schedule-history')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'schedule-history'
                ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Schedule History</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('activity-logs')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'activity-logs'
                ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>Activity Logs</span>
          </button>
        </div>
      </div>

      {/* Active Sub-Page Content */}
      {activeTab === 'schedule-history' ? <ScheduleHistory /> : <ActivityLogList />}
    </div>
  );
};
