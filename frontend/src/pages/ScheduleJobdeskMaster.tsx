import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, Layers } from 'lucide-react';
import { ShiftMaster } from './ShiftMaster';
import { JobdeskMaster } from './JobdeskMaster';

type MasterTab = 'shift-master' | 'jobdesk-master';

export const ScheduleJobdeskMaster: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab: MasterTab =
    searchParams.get('tab') === 'jobdesk-master' ? 'jobdesk-master' : 'shift-master';
  const [activeTab, setActiveTab] = useState<MasterTab>(initialTab);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'jobdesk-master' || paramTab === 'shift-master') {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  const handleTabChange = (tab: MasterTab) => {
    setActiveTab(tab);
    setSearchParams(tab === 'shift-master' ? {} : { tab }, { replace: true });
  };

  const tabSwitcher = (
    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 mt-3">
      <button
        type="button"
        onClick={() => handleTabChange('shift-master')}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
          activeTab === 'shift-master'
            ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
            : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Schedule Master</span>
      </button>

      <button
        type="button"
        onClick={() => handleTabChange('jobdesk-master')}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
          activeTab === 'jobdesk-master'
            ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
            : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <Layers className="w-3.5 h-3.5 shrink-0" />
        <span>Jobdesk Master</span>
      </button>
    </div>
  );

  return activeTab === 'shift-master' ? (
    <ShiftMaster headerTabs={tabSwitcher} />
  ) : (
    <JobdeskMaster headerTabs={tabSwitcher} />
  );
};
