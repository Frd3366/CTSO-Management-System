import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Info,
  Users
} from 'lucide-react';
import {
  EmployeeItem,
  LeaveRecord,
  RosterChangeRequest,
  ScheduleAssignment,
  ShiftMasterItem
} from '../../types';
import {
  getAgentPillStyle,
  getJobdeskBadgeStyle,
  getShiftBadgeStyle,
  isOffShiftCode
} from '../../utils/codeStyles';
import {
  formatDateShortIndo,
  formatLocalDateIso,
  parseLocalDate
} from '../../utils/dateUtils';
import {
  getFridayMiddayWarning,
  sortShiftsByOperationalOrder
} from '../../utils/scheduleRules';

interface ScheduleApprovalPreviewProps {
  mode: 'shift' | 'leave';
  request?: RosterChangeRequest;
  leave?: LeaveRecord;
  schedules: ScheduleAssignment[];
  shifts: ShiftMasterItem[];
  employees: EmployeeItem[];
}

interface PreviewRowChange {
  date: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  isNewRecord: boolean;
  before: {
    shiftCode?: string;
    jobdeskCode?: string;
    agent?: string;
  };
  after: {
    shiftCode: string;
    jobdeskCode?: string;
    agent?: string;
  };
}

interface ShiftCoverageItem {
  code: string;
  beforeCount: number;
  afterCount: number;
  afterEmployees: {
    employeeId: string;
    employeeName: string;
    isAffected: boolean;
  }[];
}

interface DateCoveragePreview {
  date: string;
  shifts: ShiftCoverageItem[];
  offBefore: number;
  offAfter: number;
  emptiedShifts: string[];
}

const getLeaveTargetShiftCode = (typeStr: string): string => {
  const t = (typeStr || '').toLowerCase();
  if (t.includes('sakit')) return 'Sakit';
  if (t.includes('khusus') || t.includes('ijin') || t.includes('izin')) return 'Ijin';
  return 'Cuti';
};

const AssignmentCell: React.FC<{
  shiftCode?: string;
  jobdeskCode?: string;
  agent?: string;
  shifts: ShiftMasterItem[];
  emptyLabel?: string;
}> = ({ shiftCode, jobdeskCode, agent, shifts, emptyLabel = 'Belum dijadwalkan' }) => {
  if (!shiftCode) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-500 border border-dashed border-slate-300 dark:bg-slate-800/70 dark:text-slate-400 dark:border-slate-700">
        {emptyLabel}
      </span>
    );
  }

  const shiftStyle = getShiftBadgeStyle(shiftCode, shifts);
  const jobdeskStyle = jobdeskCode ? getJobdeskBadgeStyle(jobdeskCode) : null;
  const agentStyle = agent ? getAgentPillStyle(agent) : null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono border ${shiftStyle.badge}`}
        style={shiftStyle.style}
      >
        {shiftCode}
      </span>
      {jobdeskCode && jobdeskStyle ? (
        <span
          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold font-mono ${jobdeskStyle.badge}`}
          style={jobdeskStyle.style}
        >
          {jobdeskCode}
        </span>
      ) : null}
      {agent && agentStyle ? (
        <span
          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${agentStyle.bg} ${agentStyle.border}`}
        >
          {agent}
        </span>
      ) : null}
    </div>
  );
};

export const computeApprovalSchedulePreview = ({
  mode,
  request,
  leave,
  schedules,
  shifts,
  employees
}: ScheduleApprovalPreviewProps) => {
  const findEmployee = (idOrCode?: string, name?: string) =>
    employees.find(
      (e) =>
        (idOrCode && (e.id === idOrCode || e.employeeNo === idOrCode)) ||
        (name && e.name.trim().toLowerCase() === name.trim().toLowerCase())
    );

  const matchesEmployeeSchedule = (
    s: ScheduleAssignment,
    emp: EmployeeItem | undefined,
    idOrCode?: string
  ) =>
    Boolean(
      (idOrCode && (s.employeeId === idOrCode || s.employeeCode === idOrCode)) ||
        (emp &&
          (s.employeeId === emp.id ||
            s.employeeId === emp.employeeNo ||
            s.employeeCode === emp.employeeNo))
    );

  const rowChanges: PreviewRowChange[] = [];
  const simulatedSchedules: ScheduleAssignment[] = schedules.map((s) => ({ ...s }));
  const affectedDatesSet = new Set<string>();
  const affectedEmployeeIdsByDate = new Map<string, Set<string>>();
  const affectedKeys = new Set<string>();

  const markAffected = (dateIso: string, empId: string) => {
    affectedDatesSet.add(dateIso);
    affectedKeys.add(`${dateIso}__${empId}`);
    const set = affectedEmployeeIdsByDate.get(dateIso) || new Set<string>();
    set.add(empId);
    affectedEmployeeIdsByDate.set(dateIso, set);
  };

    const upsertSimulated = (
      existingIndex: number,
      nextRecord: ScheduleAssignment
    ) => {
      if (existingIndex >= 0) {
        simulatedSchedules[existingIndex] = nextRecord;
      } else {
        simulatedSchedules.push(nextRecord);
      }
    };

    if (mode === 'shift' && request) {
      if (request.requestType === 'Shift Exchange') {
        const empA = findEmployee(request.requesterEmployeeId, request.requesterName);
        const empB = findEmployee(request.replacementEmployeeId, request.replacementName);
        const isCrossDay = Boolean(request.swapDate && request.swapDate !== request.workDate);
        const datesToSwap = isCrossDay ? [request.workDate, request.swapDate!] : [request.workDate];

        datesToSwap.forEach((dateIso, dateIdx) => {
          const idxA = simulatedSchedules.findIndex(
            (s) =>
              s.date === dateIso &&
              matchesEmployeeSchedule(s, empA, request.requesterEmployeeId)
          );
          const idxB = simulatedSchedules.findIndex(
            (s) =>
              s.date === dateIso &&
              matchesEmployeeSchedule(s, empB, request.replacementEmployeeId)
          );

          const origA = idxA >= 0 ? simulatedSchedules[idxA] : undefined;
          const origB = idxB >= 0 ? simulatedSchedules[idxB] : undefined;

          const fallbackShiftA =
            dateIdx === 0
              ? request.currentShift && request.currentShift !== '-'
                ? request.currentShift
                : 'OFF'
              : request.swapCurrentShift && request.swapCurrentShift !== '-'
              ? request.swapCurrentShift
              : 'OFF';

          const fallbackShiftB =
            dateIdx === 0
              ? request.replacementCurrentShift && request.replacementCurrentShift !== '-'
                ? request.replacementCurrentShift
                : request.requestedShift || 'OFF'
              : request.swapReplacementCurrentShift &&
                request.swapReplacementCurrentShift !== '-'
              ? request.swapReplacementCurrentShift
              : 'OFF';

          const shiftA = origA?.shiftCode || fallbackShiftA;
          const shiftB = origB?.shiftCode || fallbackShiftB;
          const jobA = origA
            ? origA.jobdeskCode
            : isOffShiftCode(fallbackShiftA, shifts)
            ? undefined
            : empA?.defaultJobdesk;
          const jobB = origB
            ? origB.jobdeskCode
            : isOffShiftCode(fallbackShiftB, shifts)
            ? undefined
            : empB?.defaultJobdesk;
          const agentA = origA?.agent;
          const agentB = origB?.agent;

          const nextAIsOff = isOffShiftCode(shiftB, shifts);
          const nextBIsOff = isOffShiftCode(shiftA, shifts);

          const nextJobA = nextAIsOff ? undefined : jobB || jobA;
          const nextAgentA = nextAIsOff ? undefined : agentB || agentA;
          const nextJobB = nextBIsOff ? undefined : jobA || jobB;
          const nextAgentB = nextBIsOff ? undefined : agentA || agentB;

          const empAId = origA?.employeeId || empA?.id || request.requesterEmployeeId;
          const empBId = origB?.employeeId || empB?.id || request.replacementEmployeeId || '';
          const empAName = origA?.employeeName || empA?.name || request.requesterName;
          const empBName = origB?.employeeName || request.replacementName || empB?.name || 'Staff';

          rowChanges.push(
            {
              date: dateIso,
              employeeId: empAId,
              employeeName: empAName,
              employeeCode: origA?.employeeCode || empA?.employeeNo || '-',
              isNewRecord: !origA,
              before: {
                shiftCode: origA?.shiftCode,
                jobdeskCode: origA?.jobdeskCode,
                agent: origA?.agent
              },
              after: {
                shiftCode: shiftB,
                jobdeskCode: nextJobA,
                agent: nextAgentA
              }
            },
            {
              date: dateIso,
              employeeId: empBId,
              employeeName: empBName,
              employeeCode: origB?.employeeCode || empB?.employeeNo || '-',
              isNewRecord: !origB,
              before: {
                shiftCode: origB?.shiftCode,
                jobdeskCode: origB?.jobdeskCode,
                agent: origB?.agent
              },
              after: {
                shiftCode: shiftA,
                jobdeskCode: nextJobB,
                agent: nextAgentB
              }
            }
          );

          upsertSimulated(idxA, {
            ...(origA || {
              id: `preview_${dateIso}_a`,
              employeeId: empAId,
              employeeName: empAName,
              employeeCode: empA?.employeeNo || 'CTSO-0000',
              date: dateIso,
              location: empA?.defaultLocation || 'Badung',
              publicationStatus: 'Published' as const
            }),
            shiftCode: shiftB,
            jobdeskCode: nextJobA,
            agent: nextAgentA
          });

          upsertSimulated(idxB, {
            ...(origB || {
              id: `preview_${dateIso}_b`,
              employeeId: empBId,
              employeeName: empBName,
              employeeCode: empB?.employeeNo || 'CTSO-0000',
              date: dateIso,
              location: empB?.defaultLocation || 'Badung',
              publicationStatus: 'Published' as const
            }),
            shiftCode: shiftA,
            jobdeskCode: nextJobB,
            agent: nextAgentB
          });

          markAffected(dateIso, empAId);
          markAffected(dateIso, empBId);
        });
      } else if (request.requestType === 'Change Shift' && request.requestedShift) {
        const emp = findEmployee(request.requesterEmployeeId, request.requesterName);
        const idx = simulatedSchedules.findIndex(
          (s) =>
            s.date === request.workDate &&
            matchesEmployeeSchedule(s, emp, request.requesterEmployeeId)
        );
        const orig = idx >= 0 ? simulatedSchedules[idx] : undefined;
        const empId = orig?.employeeId || emp?.id || request.requesterEmployeeId;
        const empName = orig?.employeeName || emp?.name || request.requesterName;
        const nextIsOff = isOffShiftCode(request.requestedShift, shifts);
        const nextJobdesk = nextIsOff
          ? undefined
          : request.requestedJobdesk || orig?.jobdeskCode || emp?.defaultJobdesk || 'CT1';
        const nextAgent = nextIsOff ? undefined : orig?.agent;

        rowChanges.push({
          date: request.workDate,
          employeeId: empId,
          employeeName: empName,
          employeeCode: orig?.employeeCode || emp?.employeeNo || '-',
          isNewRecord: !orig,
          before: {
            shiftCode: orig?.shiftCode,
            jobdeskCode: orig?.jobdeskCode,
            agent: orig?.agent
          },
          after: {
            shiftCode: request.requestedShift,
            jobdeskCode: nextJobdesk,
            agent: nextAgent
          }
        });

        upsertSimulated(idx, {
          ...(orig || {
            id: `preview_${request.workDate}_chg`,
            employeeId: empId,
            employeeName: empName,
            employeeCode: emp?.employeeNo || 'CTSO-0000',
            date: request.workDate,
            location: emp?.defaultLocation || 'Badung',
            publicationStatus: 'Published' as const
          }),
          shiftCode: request.requestedShift,
          jobdeskCode: nextJobdesk,
          agent: nextAgent
        });

        markAffected(request.workDate, empId);
      } else if (request.requestType === 'Jobdesk Change' && request.requestedJobdesk) {
        const emp = findEmployee(request.requesterEmployeeId, request.requesterName);
        const idx = simulatedSchedules.findIndex(
          (s) =>
            s.date === request.workDate &&
            matchesEmployeeSchedule(s, emp, request.requesterEmployeeId)
        );
        const orig = idx >= 0 ? simulatedSchedules[idx] : undefined;
        const empId = orig?.employeeId || emp?.id || request.requesterEmployeeId;
        const empName = orig?.employeeName || emp?.name || request.requesterName;
        const nextShift = orig?.shiftCode || request.currentShift || 'Pagi 7';

        rowChanges.push({
          date: request.workDate,
          employeeId: empId,
          employeeName: empName,
          employeeCode: orig?.employeeCode || emp?.employeeNo || '-',
          isNewRecord: !orig,
          before: {
            shiftCode: orig?.shiftCode,
            jobdeskCode: orig?.jobdeskCode,
            agent: orig?.agent
          },
          after: {
            shiftCode: nextShift,
            jobdeskCode: request.requestedJobdesk,
            agent: orig?.agent
          }
        });

        upsertSimulated(idx, {
          ...(orig || {
            id: `preview_${request.workDate}_jd`,
            employeeId: empId,
            employeeName: empName,
            employeeCode: emp?.employeeNo || 'CTSO-0000',
            date: request.workDate,
            location: emp?.defaultLocation || 'Badung',
            publicationStatus: 'Published' as const
          }),
          shiftCode: nextShift,
          jobdeskCode: request.requestedJobdesk
        });

        markAffected(request.workDate, empId);
      }
    } else if (mode === 'leave' && leave) {
      const emp = findEmployee(leave.employeeId, leave.employeeName);
      const targetShiftCode = getLeaveTargetShiftCode(leave.type);
      const curr = parseLocalDate(leave.startDate);
      const end = parseLocalDate(leave.endDate);
      let guard = 0;

      while (curr <= end && guard < 35) {
        const dateIso = formatLocalDateIso(curr);
        const idx = simulatedSchedules.findIndex(
          (s) => s.date === dateIso && matchesEmployeeSchedule(s, emp, leave.employeeId)
        );
        const orig = idx >= 0 ? simulatedSchedules[idx] : undefined;
        const empId = orig?.employeeId || emp?.id || leave.employeeId;
        const empName = orig?.employeeName || emp?.name || leave.employeeName;

        rowChanges.push({
          date: dateIso,
          employeeId: empId,
          employeeName: empName,
          employeeCode: orig?.employeeCode || emp?.employeeNo || '-',
          isNewRecord: !orig,
          before: {
            shiftCode: orig?.shiftCode,
            jobdeskCode: orig?.jobdeskCode,
            agent: orig?.agent
          },
          after: {
            shiftCode: targetShiftCode,
            jobdeskCode: undefined,
            agent: undefined
          }
        });

        upsertSimulated(idx, {
          ...(orig || {
            id: `preview_${dateIso}_leave`,
            employeeId: empId,
            employeeName: empName,
            employeeCode: emp?.employeeNo || 'CTSO-0000',
            date: dateIso,
            publicationStatus: 'Published' as const
          }),
          shiftCode: targetShiftCode,
          jobdeskCode: undefined,
          agent: undefined
        });

        markAffected(dateIso, empId);
        curr.setDate(curr.getDate() + 1);
        guard += 1;
      }
    }

    // Build operational working shift order
    const workingShiftMasters = sortShiftsByOperationalOrder(
      shifts.filter((s) => (s.status || '').toLowerCase() === 'active' && !isOffShiftCode(s.code, shifts))
    );
    const workingShiftCodes = workingShiftMasters.map((s) => s.code);

    const sortedDates = Array.from(affectedDatesSet).sort();

    const dateCoverages: DateCoveragePreview[] = sortedDates.map((dateIso) => {
      const beforeDay = schedules.filter((s) => s.date === dateIso);
      const afterDay = simulatedSchedules.filter((s) => s.date === dateIso);
      const affectedIds = affectedEmployeeIdsByDate.get(dateIso) || new Set<string>();

      // Include any extra active shift code found on this day
      const codeSet = new Set<string>(workingShiftCodes);
      beforeDay.forEach((s) => {
        if (s.shiftCode && !isOffShiftCode(s.shiftCode, shifts)) codeSet.add(s.shiftCode);
      });
      afterDay.forEach((s) => {
        if (s.shiftCode && !isOffShiftCode(s.shiftCode, shifts)) codeSet.add(s.shiftCode);
      });

      const orderedCodes = sortShiftsByOperationalOrder(
        Array.from(codeSet).map((code) => ({ code }))
      ).map((item) => item.code);

      const emptiedShifts: string[] = [];
      const shiftItems: ShiftCoverageItem[] = orderedCodes.map((code) => {
        const beforeCount = beforeDay.filter((s) => s.shiftCode === code).length;
        const afterList = afterDay.filter((s) => s.shiftCode === code);
        const afterCount = afterList.length;
        if (beforeCount > 0 && afterCount === 0) {
          emptiedShifts.push(code);
        }
        return {
          code,
          beforeCount,
          afterCount,
          afterEmployees: afterList
            .map((s) => ({
              employeeId: s.employeeId,
              employeeName: s.employeeName,
              isAffected: affectedIds.has(s.employeeId)
            }))
            .sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'id'))
        };
      });

      const offBefore = beforeDay.filter((s) => isOffShiftCode(s.shiftCode, shifts)).length;
      const offAfter = afterDay.filter((s) => isOffShiftCode(s.shiftCode, shifts)).length;

      return {
        date: dateIso,
        shifts: shiftItems,
        offBefore,
        offAfter,
        emptiedShifts
      };
    });

    // Compute Friday Midday/Siang warnings for Muslim male employees
    const fridayWarnings: string[] = [];
    rowChanges.forEach((row) => {
      const emp = findEmployee(row.employeeId, row.employeeName);
      const warn = getFridayMiddayWarning(row.date, row.after.shiftCode, emp, shifts);
      if (warn && !fridayWarnings.includes(warn)) {
        fridayWarnings.push(warn);
      }
    });

    const totalEmptiedWarnings = dateCoverages.flatMap((dc) =>
      dc.emptiedShifts.map(
        (shiftCode) =>
          `Shift ${shiftCode} pada ${formatDateShortIndo(dc.date)} akan menjadi kosong (0 personel).`
      )
    );

    return {
      rowChanges,
      simulatedSchedules,
      affectedDates: sortedDates,
      affectedKeys,
      dateCoverages,
      fridayWarnings,
      totalEmptiedWarnings
    };
};

export const ScheduleApprovalPreview: React.FC<ScheduleApprovalPreviewProps> = ({
  mode,
  request,
  leave,
  schedules,
  shifts,
  employees
}) => {
  const [showTeamBreakdown, setShowTeamBreakdown] = useState(false);

  const previewData = useMemo(
    () =>
      computeApprovalSchedulePreview({
        mode,
        request,
        leave,
        schedules,
        shifts,
        employees
      }),
    [mode, request, leave, schedules, shifts, employees]
  );

  if (previewData.rowChanges.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 space-y-3">
      {/* Section Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900 dark:text-white tracking-tight">
              Preview Dampak di Schedule
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Simulasi perubahan jadwal sebelum Anda menyetujui pengajuan ini.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 shrink-0">
          {previewData.dateCoverages.length} Hari Terdampak
        </span>
      </div>

      {/* Warnings: Friday Midday / Emptied Shifts */}
      {(previewData.fridayWarnings.length > 0 || previewData.totalEmptiedWarnings.length > 0) && (
        <div className="space-y-1.5">
          {previewData.fridayWarnings.map((warn, idx) => (
            <div
              key={`fri-${idx}`}
              className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span className="font-medium leading-snug">{warn}</span>
            </div>
          ))}
          {previewData.totalEmptiedWarnings.map((warn, idx) => (
            <div
              key={`empty-${idx}`}
              className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/10 px-3 py-2 text-[11px] text-rose-800 dark:text-rose-200"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="font-medium leading-snug">{warn}</span>
            </div>
          ))}
        </div>
      )}

      {/* Before -> After Schedule Changes Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto max-h-56 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/80 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-700">
              <tr className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2 px-2.5">Tanggal</th>
                <th className="py-2 px-2.5">Karyawan</th>
                <th className="py-2 px-2.5">Sebelum (Shift / Jobdesk / Agent)</th>
                <th className="py-2 px-1 text-center w-6"></th>
                <th className="py-2 px-2.5">Sesudah (Jika Disetujui)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
              {previewData.rowChanges.map((row, idx) => (
                <tr
                  key={`${row.date}_${row.employeeId}_${idx}`}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <td className="py-2 px-2.5 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    {formatDateShortIndo(row.date)}
                  </td>
                  <td className="py-2 px-2.5 whitespace-nowrap">
                    <div className="font-semibold text-slate-900 dark:text-white leading-tight">
                      {row.employeeName}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {row.employeeCode}
                    </div>
                  </td>
                  <td className="py-2 px-2.5">
                    <AssignmentCell
                      shiftCode={row.before.shiftCode}
                      jobdeskCode={row.before.jobdeskCode}
                      agent={row.before.agent}
                      shifts={shifts}
                    />
                  </td>
                  <td className="py-2 px-1 text-center text-slate-400">
                    <ArrowRight className="w-3.5 h-3.5 mx-auto" />
                  </td>
                  <td className="py-2 px-2.5">
                    <AssignmentCell
                      shiftCode={row.after.shiftCode}
                      jobdeskCode={row.after.jobdeskCode}
                      agent={row.after.agent}
                      shifts={shifts}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daily Shift Staffing Coverage Simulation */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Dampak Kuota Shift Harian</span>
          </div>
          <button
            type="button"
            onClick={() => setShowTeamBreakdown((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            <span>{showTeamBreakdown ? 'Sembunyikan Komposisi Tim' : 'Lihat Komposisi Tim'}</span>
            {showTeamBreakdown ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
          {previewData.dateCoverages.map((dc) => {
            const offChanged = dc.offBefore !== dc.offAfter;
            return (
              <div
                key={dc.date}
                className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-3 py-2 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                    {formatDateShortIndo(dc.date)}
                  </span>
                  {offChanged && (
                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Libur/Cuti:{' '}
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {dc.offBefore} → {dc.offAfter}
                      </span>
                    </span>
                  )}
                </div>

                {/* Shift Headcount Chips in Operational Order */}
                <div className="flex flex-wrap gap-1.5">
                  {dc.shifts.map((sh) => {
                    const changed = sh.beforeCount !== sh.afterCount;
                    const delta = sh.afterCount - sh.beforeCount;
                    const becameEmpty = sh.beforeCount > 0 && sh.afterCount === 0;
                    const badgeStyle = getShiftBadgeStyle(sh.code, shifts);

                    return (
                      <div
                        key={sh.code}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] transition-colors ${
                          becameEmpty
                            ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/40 dark:text-rose-200'
                            : changed
                            ? delta > 0
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-200'
                              : 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/40 dark:text-amber-200'
                            : 'bg-slate-50 border-slate-200 text-slate-600 dark:bg-slate-800/60 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: badgeStyle.border || '#64748B' }}
                        />
                        <span className="font-semibold">{sh.code}</span>
                        <span className="font-mono font-bold">
                          {changed ? `${sh.beforeCount} → ${sh.afterCount}` : sh.afterCount}
                        </span>
                        {becameEmpty && (
                          <span className="px-1 py-0.2 rounded bg-rose-600 text-white text-[9px] font-bold uppercase">
                            Kosong
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Expandable Mini Schedule Team Breakdown */}
                {showTeamBreakdown && (
                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {dc.shifts.map((sh) => {
                      const badgeStyle = getShiftBadgeStyle(sh.code, shifts);
                      return (
                        <div
                          key={`team-${dc.date}-${sh.code}`}
                          className="rounded-md border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 p-2"
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold font-mono ${badgeStyle.badge}`}
                              style={badgeStyle.style}
                            >
                              {sh.code}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              {sh.afterCount} org
                            </span>
                          </div>
                          {sh.afterEmployees.length === 0 ? (
                            <p className="text-[10px] italic text-slate-400">Tidak ada personel</p>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {sh.afterEmployees.map((member) => (
                                <span
                                  key={member.employeeId}
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] ${
                                    member.isAffected
                                      ? 'bg-indigo-100 text-indigo-800 font-semibold border border-indigo-300 dark:bg-indigo-500/25 dark:text-indigo-200 dark:border-indigo-500/40'
                                      : 'bg-white text-slate-700 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  {member.employeeName}
                                  {member.isAffected ? ' ★' : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
          <Info className="w-3 h-3 shrink-0" />
          <span>
            Perubahan baru akan diterapkan ke Schedule setelah Anda klik tombol{' '}
            <strong className="text-slate-700 dark:text-slate-200">Konfirmasi &amp; Approve</strong>.
          </span>
        </div>
      </div>
    </div>
  );
};
