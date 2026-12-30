import React from 'react';
import { BellRing, Briefcase, Clock, MapPin, ArrowRight } from 'lucide-react';
import { DashboardRosterItem } from './DashboardTypes';
import { getShiftBadgeStyle, getJobdeskBadgeStyle, getAgentPillStyle, getHubBadgeStyle } from '../../utils/codeStyles';

interface DashboardAlertsBarProps {
  isEmployeeOnly: boolean;
  canManage: boolean;
  myTodayAssignment: DashboardRosterItem | null;
  myShiftHours: string;
  pendingApprovalsCount: number;
  onNavigate: (path: string) => void;
}

export const DashboardAlertsBar: React.FC<DashboardAlertsBarProps> = ({
  isEmployeeOnly,
  canManage,
  myTodayAssignment,
  myShiftHours,
  pendingApprovalsCount,
  onNavigate,
}) => {
  const hasPendingApprovals = canManage && pendingApprovalsCount > 0;

  if (!isEmployeeOnly && !hasPendingApprovals) return null;

  return (
    <div className="space-y-3">
      {/* Role-Aware Personal Shift Summary for Employee */}
      {isEmployeeOnly && (
        <div className="bg-white dark:bg-[#18181A] px-5 py-3.5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F9C900] text-[#111111] text-[11px] font-black">
              <Briefcase className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Your Shift Today</span>
            </span>
            {myTodayAssignment ? (
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <span className={`px-2.5 py-0.5 rounded-md font-mono font-bold text-[11px] ${getShiftBadgeStyle(myTodayAssignment.shiftCode).badge}`}>
                  {myTodayAssignment.shiftCode}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-slate-600 dark:text-gray-300">
                  <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  {myShiftHours}
                </span>
                {myTodayAssignment.jobdeskCode && (
                  <span className={`px-2 py-0.5 rounded-md font-mono font-extrabold text-[10px] ${getJobdeskBadgeStyle(myTodayAssignment.jobdeskCode).badge}`}>
                    {myTodayAssignment.jobdeskCode}
                  </span>
                )}
                {myTodayAssignment.agent && (
                  <span className={`px-2.5 py-0.5 rounded-full font-mono font-black text-[10px] ${getAgentPillStyle(myTodayAssignment.agent).bg}`}>
                    {myTodayAssignment.agent}
                  </span>
                )}
                {myTodayAssignment.location && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${getHubBadgeStyle(myTodayAssignment.location).badge}`}>
                    <MapPin className="w-3 h-3" aria-hidden="true" />
                    {myTodayAssignment.location}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-500 dark:text-gray-400 italic">
                No shift assigned for you on this date.
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/my-status')}
            className="text-xs font-bold text-indigo-700 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>My Status</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Pending Approvals Alert (Admin/SPV) */}
      {hasPendingApprovals && (
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('/requests')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/50 text-rose-900 dark:text-rose-200 text-xs font-semibold hover:bg-rose-100/80 dark:hover:bg-rose-950/55 transition-colors cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
            <span>
              <strong>{pendingApprovalsCount}</strong> pending {pendingApprovalsCount === 1 ? 'approval' : 'approvals'}
            </span>
            <ArrowRight className="w-3 h-3 opacity-70" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
