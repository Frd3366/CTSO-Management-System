import React from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, Calendar, Trash2, X } from 'lucide-react';
import { EmployeeItem } from '../../types';
import { DashboardRosterItem } from './DashboardTypes';
import { getShiftBadgeStyle, getJobdeskBadgeStyle } from '../../utils/codeStyles';

interface DashboardDetailModalProps {
  title: string | null;
  selectedDate: string;
  items: DashboardRosterItem[];
  empMap: Map<string, EmployeeItem>;
  canManage: boolean;
  onClose: () => void;
  onDeleteItem: (item: DashboardRosterItem) => void;
}

export const DashboardDetailModal: React.FC<DashboardDetailModalProps> = ({
  title,
  selectedDate,
  items,
  empMap,
  canManage,
  onClose,
  onDeleteItem,
}) => {
  if (!title) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 !mt-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#18181A] w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between bg-slate-50/70 dark:bg-white/[0.02]">
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <span>{title}</span>
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-gray-300 mt-0.5 flex items-center gap-1.5">
              <Calendar className="w-3 h-3" aria-hidden="true" />
              <span>
                Date: {selectedDate} • Total: {items.length} Employees
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail dialog"
            className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-2">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-600 dark:text-gray-300 italic">
              No employee records for this category on this date.
            </div>
          ) : (
            items.map((item, idx) => {
              const emp = empMap.get(item.employeeId) || empMap.get(item.employeeCode);
              return (
                <div
                  key={item.id || idx}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                      <span>{item.employeeName}</span>
                      <span className="text-[10px] font-mono text-slate-600 dark:text-gray-300">
                        ({item.employeeCode})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-gray-300 mt-0.5">
                      {emp?.role || item.role || 'CTSO Employee'} • Hub: {item.location || emp?.defaultLocation || '-'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${getShiftBadgeStyle(item.shiftCode).badge}`}>
                      {item.shiftCode}
                    </span>
                    {item.jobdeskCode && (
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${getJobdeskBadgeStyle(item.jobdeskCode).badge}`}>
                        {item.jobdeskCode}
                      </span>
                    )}
                    {canManage && item.id && !item.isAutoOff && !item.id.startsWith('emp_') && !item.id.startsWith('leave_') && (
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        title="Delete schedule"
                        aria-label={`Delete schedule for ${item.employeeName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold shadow-xs hover:opacity-90 transition-opacity cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
