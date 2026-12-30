import React from 'react';
import { Users, UserCheck, CalendarOff, MapPin } from 'lucide-react';
import { DashboardKpis, DashboardRosterItem } from './DashboardTypes';
import { EmployeeItem } from '../../types';

interface DashboardKpiRowProps {
  kpis: DashboardKpis;
  selectedDate: string;
  locationFilter: 'All' | 'Badung' | 'Denpasar';
  onChangeLocation: (hub: 'All' | 'Badung' | 'Denpasar') => void;
  onOpenDetail: (title: string, items: DashboardRosterItem[]) => void;
  activeEmployeesList: EmployeeItem[];
  dayAssignments: DashboardRosterItem[];
}

export const DashboardKpiRow: React.FC<DashboardKpiRowProps> = ({
  kpis,
  selectedDate,
  locationFilter,
  onChangeLocation,
  onOpenDetail,
  activeEmployeesList,
  dayAssignments,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
      {/* 1. Total Employees */}
      <button
        type="button"
        onClick={() =>
          onOpenDetail(
            'Registered Active Employees',
            activeEmployeesList.map((e) => {
              const todaySched = dayAssignments.find(
                (s) => s.employeeId === e.id || s.employeeCode === e.employeeNo
              );
              return {
                id: todaySched?.id || `emp_${e.id}`,
                employeeId: e.id,
                employeeName: e.name,
                employeeCode: e.employeeNo,
                date: selectedDate,
                shiftCode: todaySched ? todaySched.shiftCode : 'Not Scheduled',
                jobdeskCode: todaySched?.jobdeskCode || e.defaultJobdesk,
                agent: todaySched?.agent,
                location: todaySched?.location || e.defaultLocation,
                publicationStatus: todaySched ? todaySched.publicationStatus : 'Active',
                role: e.role || e.level,
                teamName: e.teamName,
              };
            })
          )
        }
        className="text-left bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-xs transition-all flex flex-col justify-between min-h-[148px]"
      >
        <div className="flex items-center justify-between w-full">
          <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Total Employees</span>
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-3">
          <div className="text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
            {kpis.totalEmployees}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600 dark:text-gray-300">
            <span>Active Roster</span>
            {kpis.unscheduledCount > 0 && (
              <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                {kpis.unscheduledCount} unscheduled
              </span>
            )}
          </div>
        </div>
      </button>

      {/* 2. Working Today */}
      <button
        type="button"
        onClick={() =>
          onOpenDetail(`Active Employees (${selectedDate})`, kpis.workingAssignments)
        }
        className="text-left bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-xs transition-all flex flex-col justify-between min-h-[148px]"
      >
        <div className="flex items-center justify-between w-full">
          <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Working Today</span>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
            <UserCheck className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-3">
          <div className="text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
            {kpis.workingToday}
          </div>
          <div className="mt-2">
            <span className="text-[11px] text-slate-600 dark:text-gray-300">Online</span>
          </div>
        </div>
      </button>

      {/* 3. OFF Day */}
      <button
        type="button"
        onClick={() =>
          onOpenDetail(`Employees Off & Leave (${selectedDate})`, [
            ...kpis.offAssignments,
            ...kpis.additionalLeaves,
          ])
        }
        className="text-left bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 shadow-xs transition-all flex flex-col justify-between min-h-[148px]"
      >
        <div className="flex items-center justify-between w-full">
          <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">OFF Day</span>
          <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 flex items-center justify-center">
            <CalendarOff className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-3">
          <div className="text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
            {kpis.offDay}
          </div>
          <div className="mt-2">
            <span className="text-[11px] text-slate-600 dark:text-gray-300">Off / Leave / Permit / Sick</span>
          </div>
        </div>
      </button>

      {/* 4. Badung Hub (click toggles Hub filter or views detail) */}
      <button
        type="button"
        onClick={() => onChangeLocation(locationFilter === 'Badung' ? 'All' : 'Badung')}
        title="Click to filter Dashboard by Badung Hub"
        className={`text-left bg-white dark:bg-[#18181A] p-5 rounded-2xl border shadow-xs transition-all flex flex-col justify-between min-h-[148px] ${
          locationFilter === 'Badung'
            ? 'border-[#F9C900] ring-2 ring-[#F9C900]/40'
            : 'border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
        }`}
      >
        <div className="flex items-center justify-between w-full">
          <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Badung Hub</span>
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 flex items-center justify-center">
            <MapPin className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-3">
          <div className="text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
            {kpis.badungShift}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className={kpis.badungShift > 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-gray-400'}>
              {kpis.badungShift > 0 ? 'Active' : 'Not Active'}
            </span>
            <span className="text-[10px] text-slate-400">
              {locationFilter === 'Badung' ? 'Filtered ✓' : 'Click to filter'}
            </span>
          </div>
        </div>
      </button>

      {/* 5. Denpasar Hub */}
      <button
        type="button"
        onClick={() => onChangeLocation(locationFilter === 'Denpasar' ? 'All' : 'Denpasar')}
        title="Click to filter Dashboard by Denpasar Hub"
        className={`text-left bg-white dark:bg-[#18181A] p-5 rounded-2xl border shadow-xs transition-all flex flex-col justify-between min-h-[148px] ${
          locationFilter === 'Denpasar'
            ? 'border-[#F9C900] ring-2 ring-[#F9C900]/40'
            : 'border-slate-200/80 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
        }`}
      >
        <div className="flex items-center justify-between w-full">
          <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Denpasar Hub</span>
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 flex items-center justify-center">
            <MapPin className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div className="mt-3">
          <div className="text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
            {kpis.denpasarShift}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            <span className={kpis.denpasarShift > 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-gray-400'}>
              {kpis.denpasarShift > 0 ? 'Active' : 'Not Active'}
            </span>
            <span className="text-[10px] text-slate-400">
              {locationFilter === 'Denpasar' ? 'Filtered ✓' : 'Click to filter'}
            </span>
          </div>
        </div>
      </button>
    </div>
  );
};
