import React from 'react';
import { Users, Search, MapPin } from 'lucide-react';
import { EmployeeItem, JobdeskItem, ShiftMasterItem } from '../../types';
import { EmployeeSortMode } from '../../utils/employeeSort';
import { DashboardRosterItem } from './DashboardTypes';
import { getShiftBadgeStyle, getJobdeskBadgeStyle, getAgentPillStyle, getHubBadgeStyle } from '../../utils/codeStyles';
import { getAvatarInitials, getEmployeeAvatarColor } from '../../utils/avatarColors';

interface DashboardDirectoryTableProps {
  selectedDate: string;
  filteredRoster: DashboardRosterItem[];
  employees: EmployeeItem[];
  empMap: Map<string, EmployeeItem>;
  shifts: ShiftMasterItem[];
  jobdesks: JobdeskItem[];
  isOffShift: (shiftCode: string) => boolean;
  getShiftHours: (shiftCode: string) => string;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  filterShift: string;
  onFilterShiftChange: (v: string) => void;
  filterJobdesk: string;
  onFilterJobdeskChange: (v: string) => void;
  filterDutyStatus: 'all' | 'working' | 'off';
  onFilterDutyStatusChange: (v: 'all' | 'working' | 'off') => void;
  sortMode: EmployeeSortMode;
  onSortModeChange: (v: EmployeeSortMode) => void;
}

export const DashboardDirectoryTable: React.FC<DashboardDirectoryTableProps> = ({
  selectedDate,
  filteredRoster,
  employees,
  empMap,
  shifts,
  jobdesks,
  isOffShift,
  getShiftHours,
  searchQuery,
  onSearchChange,
  filterShift,
  onFilterShiftChange,
  filterJobdesk,
  onFilterJobdeskChange,
  filterDutyStatus,
  onFilterDutyStatusChange,
  sortMode,
  onSortModeChange,
}) => {
  return (
    <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col flex-1 min-h-[340px] lg:min-h-0 gap-4">
      <div className="shrink-0 flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-700 dark:text-slate-300" aria-hidden="true" />
            <span>Personnel Employee Directory</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
            Scheduled personnel for {selectedDate} ({filteredRoster.length} records)
          </p>
        </div>
        {(filterShift !== 'all' || filterJobdesk !== 'all' || filterDutyStatus !== 'all' || searchQuery) && (
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              onFilterShiftChange('all');
              onFilterJobdeskChange('all');
              onFilterDutyStatusChange('all');
            }}
            className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Single-Line Compact Filter Bar */}
      <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto pb-0.5 shrink-0">
        <div className="relative flex items-center flex-1 min-w-[130px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none z-10" aria-hidden="true" />
          <input
            type="text"
            aria-label="Search employee name or ID"
            placeholder="Search name, ID..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="pl-8 pr-2 h-8 text-[11px] rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-800 dark:text-white placeholder-slate-400 w-full focus:outline-none focus:ring-1 focus:ring-slate-400"
          />
        </div>

        <select
          aria-label="Filter by shift"
          value={filterShift}
          onChange={(e) => onFilterShiftChange(e.target.value)}
          className="h-8 px-2 text-[11px] rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 font-medium focus:outline-none shrink-0"
        >
          <option value="all">All Shifts</option>
          {shifts.map((sh) => (
            <option key={sh.id} value={sh.code}>
              {sh.code} {sh.isOff ? '(Off)' : ''}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by jobdesk"
          value={filterJobdesk}
          onChange={(e) => onFilterJobdeskChange(e.target.value)}
          className="h-8 px-2 text-[11px] rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 font-medium focus:outline-none shrink-0"
        >
          <option value="all">All Jobdesks</option>
          {jobdesks.map((jd) => (
            <option key={jd.id} value={jd.code}>
              {jd.code} - {jd.name || jd.code}
            </option>
          ))}
          <option value="UNASSIGNED">No Jobdesk</option>
        </select>

        <select
          aria-label="Filter duty status"
          value={filterDutyStatus}
          onChange={(e) => onFilterDutyStatusChange(e.target.value as 'all' | 'working' | 'off')}
          className="h-8 px-2 text-[11px] rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 font-medium focus:outline-none shrink-0"
        >
          <option value="all">All Statuses</option>
          <option value="working">On Duty</option>
          <option value="off">Off Day (Off / Leave)</option>
        </select>

        <select
          aria-label="Sort personnel"
          value={sortMode}
          onChange={(e) => onSortModeChange(e.target.value as EmployeeSortMode)}
          className="h-8 px-2 text-[11px] rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 font-medium focus:outline-none shrink-0"
        >
          <option value="default">Default Order</option>
          <option value="az">Alphabetical (A → Z)</option>
          <option value="za">Alphabetical (Z → A)</option>
        </select>
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 overflow-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-[#F8FAFC] dark:bg-[#202023] text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
            <tr>
              <th className="py-3 px-4">Employee / ID</th>
              <th className="py-3 px-4">Position</th>
              <th className="py-3 px-4">Shift</th>
              <th className="py-3 px-4">Jobdesk</th>
              <th className="py-3 px-4">Agent</th>
              <th className="py-3 px-4">Hub Location</th>
              <th className="py-3 px-4">Working Hours</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {filteredRoster.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-slate-600 dark:text-gray-300 italic">
                  No personnel schedules match this date/category filter.
                </td>
              </tr>
            ) : (
              filteredRoster.map((item) => {
                const emp = empMap.get(item.employeeId) || empMap.get(item.employeeCode);
                const isOff = isOffShift(item.shiftCode);
                const av = getEmployeeAvatarColor([item.employeeId, item.employeeCode, emp?.email, item.employeeName], employees);
                return (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          style={{ backgroundColor: av.bg, color: av.text }}
                          className="w-7 h-7 rounded-full text-[10px] font-black flex items-center justify-center shrink-0"
                        >
                          {getAvatarInitials(item.employeeName, 'EM')}
                        </span>
                        <div>
                          <div className="font-bold text-[#0F172A] dark:text-white">{item.employeeName}</div>
                          <div className="text-[10px] text-slate-500 dark:text-gray-400 font-mono mt-0.5">
                            {item.employeeCode}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-gray-200">
                        {emp?.role || emp?.level || 'CTSO Employee'}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-md text-[10px] font-bold font-mono ${getShiftBadgeStyle(item.shiftCode).badge}`}>
                        {item.shiftCode}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {item.jobdeskCode && !isOff ? (
                        <span className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${getJobdeskBadgeStyle(item.jobdeskCode).badge}`}>
                          {item.jobdeskCode}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {item.agent && !isOff ? (
                        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono shadow-2xs ${getAgentPillStyle(item.agent).bg}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${getAgentPillStyle(item.agent).dot}`} />
                          <span>{item.agent}</span>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isOff ? (
                        <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                      ) : (() => {
                        const loc = item.location || emp?.defaultLocation || '-';
                        const hubStyle = getHubBadgeStyle(loc);
                        return (
                          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${hubStyle.badge}`}>
                            <MapPin className={`w-3.5 h-3.5 shrink-0 ${hubStyle.icon}`} aria-hidden="true" />
                            {loc}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-gray-300 font-mono text-[11px] whitespace-nowrap">
                      {getShiftHours(item.shiftCode)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
