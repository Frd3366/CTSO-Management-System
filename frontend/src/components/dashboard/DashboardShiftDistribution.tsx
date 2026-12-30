import React from 'react';
import { Clock, Eye } from 'lucide-react';
import { DashboardShiftGroup, DashboardRosterItem } from './DashboardTypes';
import { getContrastTextColor } from '../../utils/codeStyles';

interface DashboardShiftDistributionProps {
  shiftGroups: DashboardShiftGroup[];
  totalAssignments: number;
  activeFilterShift: string;
  onToggleFilterShift: (shiftCode: string) => void;
  onOpenModal: (title: string, items: DashboardRosterItem[]) => void;
}

export const DashboardShiftDistribution: React.FC<DashboardShiftDistributionProps> = ({
  shiftGroups,
  totalAssignments,
  activeFilterShift,
  onToggleFilterShift,
  onOpenModal,
}) => {
  const total = totalAssignments || 1;

  return (
    <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
          <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>Shift Distribution</span>
        </h2>
        <span className="text-[11px] text-slate-500 dark:text-gray-400">
          {activeFilterShift !== 'all' ? 'Filtered (click to reset)' : 'Click to filter'}
        </span>
      </div>

      <div className="space-y-3">
        {shiftGroups.map((sg) => {
          const pct = Math.round((sg.count / total) * 100);
          const sh = sg.shift;
          const isSelected = activeFilterShift === sh.code;

          return (
            <div
              key={sh.code}
              role="button"
              tabIndex={0}
              onClick={() => onToggleFilterShift(isSelected ? 'all' : sh.code)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleFilterShift(isSelected ? 'all' : sh.code);
                }
              }}
              className={`w-full text-left p-3.5 rounded-xl border transition-all shadow-2xs cursor-pointer ${
                isSelected
                  ? 'bg-[#FFFBEB] dark:bg-[#F9C900]/10 border-[#F9C900] ring-1 ring-[#F9C900]/40'
                  : 'bg-slate-50 dark:bg-white/5 border-slate-200/80 dark:border-white/10 hover:border-indigo-400 dark:hover:border-indigo-500/40'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-white mb-1.5 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    style={{
                      backgroundColor: sh.color || '#0284C7',
                      color: sh.textColor || getContrastTextColor(sh.color || '#0284C7'),
                    }}
                    className="font-mono text-[10px] font-black px-2 py-0.5 rounded-md shadow-2xs shrink-0"
                  >
                    {sh.code}
                  </span>
                  <span className="text-[11px] font-medium text-slate-600 dark:text-gray-300 truncate">
                    {sg.isOff ? 'Off (Rest)' : `${sh.startTime} - ${sh.endTime}`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono text-[11px] text-[#0F172A] dark:text-white">
                    {sg.count} Employees
                  </span>
                  <button
                    type="button"
                    aria-label={`View ${sh.code} details`}
                    title="View detail list"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenModal(
                        `Shift Personnel: ${sh.name || sh.code} (${sg.isOff ? 'Off/Rest' : 'On Duty'})`,
                        sg.items
                      );
                    }}
                    className="p-1 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-[#F9C900] hover:bg-white dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden mt-2">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${pct}%`, backgroundColor: sh.color || '#F9C900' }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
