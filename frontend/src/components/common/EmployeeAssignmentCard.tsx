import React from 'react';
import { MapPin } from 'lucide-react';
import {
  AvatarEmployeeLike,
  getAvatarInitials,
  getEmployeeAvatarColor
} from '../../utils/avatarColors';

export interface EmployeeAssignmentCardProps {
  employeeId?: string;
  employeeCode?: string;
  employeeEmail?: string;
  employeeName: string;
  shiftCode?: string;
  dateLabel?: string;
  jobdeskCode?: string | null;
  location?: string | null;
  employees: AvatarEmployeeLike[];
  cardClassName?: string;
  isDraft?: boolean;
  dashed?: boolean;
  noteBadge?: { cleanText: string; dotClass: string } | null;
  title?: string;
  onClick?: () => void;
  draggable?: boolean;
  isDragging?: boolean;
  onDragStart?: React.DragEventHandler<HTMLButtonElement>;
  onDragEnd?: React.DragEventHandler<HTMLButtonElement>;
}

export const EmployeeAssignmentCard: React.FC<EmployeeAssignmentCardProps> = ({
  employeeId,
  employeeCode,
  employeeEmail,
  employeeName,
  shiftCode,
  dateLabel,
  jobdeskCode,
  location,
  employees,
  cardClassName,
  isDraft = false,
  dashed = false,
  noteBadge,
  title,
  onClick,
  draggable = false,
  isDragging = false,
  onDragStart,
  onDragEnd
}) => {
  const av = getEmployeeAvatarColor(
    [employeeId, employeeCode, employeeEmail, employeeName],
    employees
  );
  const metaParts = [employeeCode, shiftCode, dateLabel].filter(
    (v): v is string => Boolean(v && v.trim())
  );
  const cleanJobdesk = (jobdeskCode || '').trim();
  const cleanLocation = (location || '').trim();
  const showLine3 = Boolean(cleanJobdesk || cleanLocation);
  const hasColoredCard = Boolean(cardClassName);

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`relative w-full min-h-[72px] text-left flex items-center gap-3 p-3 rounded-xl transition-all ${
        draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      } ${isDragging ? 'opacity-50 scale-[0.98]' : ''} ${
        hasColoredCard
          ? `border-0 hover:opacity-95 shadow-2xs ${cardClassName}`
          : dashed
          ? 'border border-dashed border-slate-300 dark:border-white/15 bg-slate-50/60 dark:bg-white/[0.03] hover:bg-slate-100/80 dark:hover:bg-white/[0.07] hover:border-[#F9C900] dark:hover:border-[#F9C900]/60'
          : 'border border-slate-200/85 dark:border-white/10 bg-white dark:bg-[#22242C] shadow-[0_2px_10px_-3px_rgba(15,23,42,0.08)] hover:border-slate-300 dark:hover:border-white/25 hover:shadow-sm'
      } ${
        isDraft
          ? 'ring-2 ring-amber-400/80 ring-offset-1 dark:ring-offset-[#18181A]'
          : ''
      }`}
    >
      {noteBadge && (
        <span
          className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ${noteBadge.dotClass}`}
          title={noteBadge.cleanText}
          aria-label={noteBadge.cleanText}
        />
      )}

      {/* Left Profile Avatar */}
      <span
        style={{ backgroundColor: av.bg, color: av.text }}
        className={`w-10 h-10 rounded-full shrink-0 flex items-center justify-center font-extrabold text-sm tracking-tight shadow-2xs ${
          hasColoredCard ? 'ring-2 ring-white/50' : ''
        }`}
      >
        {getAvatarInitials(employeeName, 'EM')}
      </span>

      {/* Right 3-Line Stack */}
      <div className={`min-w-0 flex-1 space-y-0.5 ${noteBadge ? 'pr-3' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-[13px] font-extrabold leading-snug truncate ${
              hasColoredCard ? 'text-current' : 'text-[#111827] dark:text-white'
            }`}
          >
            {employeeName}
          </span>
          {isDraft && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 shrink-0">
              DRAFT
            </span>
          )}
        </div>

        {metaParts.length > 0 && (
          <div
            className={`text-[11px] font-medium truncate ${
              hasColoredCard ? 'text-current opacity-85' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {metaParts.join(' · ')}
          </div>
        )}

        {showLine3 && (
          <div
            className={`flex items-center gap-1.5 text-[11px] font-medium truncate ${
              hasColoredCard ? 'text-current opacity-90' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {cleanJobdesk && <span className="shrink-0 font-bold">{cleanJobdesk}</span>}
            {cleanJobdesk && cleanLocation && (
              <span className={hasColoredCard ? 'opacity-60' : 'text-slate-300 dark:text-slate-600'}>
                &middot;
              </span>
            )}
            {cleanLocation && (
              <span className="inline-flex items-center gap-0.5 min-w-0">
                <MapPin
                  className={`w-3 h-3 shrink-0 ${
                    hasColoredCard ? 'opacity-85' : 'text-slate-400 dark:text-slate-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{cleanLocation}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </button>
  );
};
