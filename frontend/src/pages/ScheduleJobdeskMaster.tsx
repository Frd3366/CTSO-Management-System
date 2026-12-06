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

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Combined Page Header & Menu Switcher */}
      <div className="bg-white dark:bg-[#18181A] p-2 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="px-2">
          <h1 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight">
            Schedule & Jobdesk Master
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleTabChange('shift-master')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'shift-master'
                ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Schedule Master</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('jobdesk-master')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'jobdesk-master'
                ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Jobdesk Master</span>
          </button>
        </div>
      </div>

      {/* Active Sub-Page Content */}
      {activeTab === 'shift-master' ? <ShiftMaster /> : <JobdeskMaster />}
    </div>
  );
};
