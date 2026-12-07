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

  const tabSwitcher = (
    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 mt-3">
      <button
        type="button"
        onClick={() => handleTabChange('schedule-history')}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
          activeTab === 'schedule-history'
            ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
            : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
        <span>Schedule Log</span>
      </button>

      <button
        type="button"
        onClick={() => handleTabChange('activity-logs')}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
          activeTab === 'activity-logs'
            ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
            : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <History className="w-3.5 h-3.5 shrink-0" />
        <span>Activity Log</span>
      </button>
    </div>
  );

  return activeTab === 'schedule-history' ? (
    <ScheduleHistory headerTabs={tabSwitcher} />
  ) : (
    <ActivityLogList headerTabs={tabSwitcher} />
  );
};
