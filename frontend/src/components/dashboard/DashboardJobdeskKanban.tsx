import React from 'react';
import { Layers, ArrowRight } from 'lucide-react';
import { EmployeeItem } from '../../types';
import { DashboardKanbanColumn, DashboardRosterItem } from './DashboardTypes';
import { getContrastTextColor, getJobdeskBadgeStyle } from '../../utils/codeStyles';
import { getAvatarInitials, getEmployeeAvatarColor } from '../../utils/avatarColors';

interface DashboardJobdeskKanbanProps {
  columns: DashboardKanbanColumn[];
  totalWorking: number;
  employees: EmployeeItem[];
  empMap: Map<string, EmployeeItem>;
  onOpenJobdeskPage: () => void;
  onSelectCard: (item: DashboardRosterItem) => void;
}

export const DashboardJobdeskKanban: React.FC<DashboardJobdeskKanbanProps> = ({
  columns,
  totalWorking,
  employees,
  empMap,
  onOpenJobdeskPage,
  onSelectCard,
}) => {
  return (
    <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span>Jobdesk Allocation Today</span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-gray-300 mt-0.5">
            Active on-duty personnel allocation per jobdesk master catalog ({totalWorking} employees on duty).
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenJobdeskPage}
          className="text-xs font-bold text-indigo-700 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
        >
          <span>Open Jobdesk</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {columns.map((col) => (
          <div
            key={col.code}
            className="rounded-xl border border-slate-200/80 dark:border-white/10 overflow-hidden flex flex-col bg-slate-50/50 dark:bg-white/[0.02]"
          >
            <div className="px-3.5 py-2.5 border-b border-slate-200/70 dark:border-white/10 bg-white dark:bg-[#18181A] flex items-center justify-between gap-2">
              <span
                style={{
                  backgroundColor: col.color,
                  color: col.textColor || getContrastTextColor(col.color),
                }}
                className="text-[11px] font-black font-mono px-2.5 py-0.5 rounded-lg"
              >
                {col.code}
              </span>
              <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-gray-400">
                {col.items.length} Employees
              </span>
            </div>

            <div className="p-2 space-y-1.5">
              {col.items.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400 italic">
                  No personnel assigned to {col.code}.
                </div>
              ) : (
                col.items.map((item) => {
                  const emp = empMap.get(item.employeeId) || empMap.get(item.employeeCode);
                  const av = getEmployeeAvatarColor(
                    [item.employeeId, item.employeeCode, emp?.email, item.employeeName],
                    employees
                  );
                  const loc = item.location || emp?.defaultLocation || '-';

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectCard(item)}
                      className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-xl transition-opacity hover:opacity-95 cursor-pointer shadow-2xs ${
                        col.code === 'No Jobdesk'
                          ? 'bg-slate-200/80 dark:bg-white/10 text-slate-800 dark:text-slate-100'
                          : getJobdeskBadgeStyle(col.code).card
                      }`}
                    >
                      <span
                        style={{ backgroundColor: av.bg, color: av.text }}
                        className="w-7 h-7 rounded-full text-[9.5px] font-black flex items-center justify-center shrink-0 ring-1 ring-white/40"
                      >
                        {getAvatarInitials(item.employeeName, 'EM')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate leading-tight">
                          {item.employeeName}
                        </div>
                        <div className="text-[10px] font-normal opacity-85 truncate mt-0.5">
                          {item.shiftCode} &bull; {loc}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
