import React, { useMemo, useState } from 'react';
import {
  UserCheck,
  UserX,
  Award,
  Plus,
  MapPin,
  X,
  Tag
} from 'lucide-react';
import {
  EmployeeItem,
  ScheduleAssignment,
  ShiftMasterItem
} from '../../types';
import {
  getAgentPillStyle,
  isOffShiftCode
} from '../../utils/codeStyles';
import { sortByEmployeeOrder, EmployeeSortMode } from '../../utils/employeeSort';
import { getScheduleNoteBadge } from '../../utils/scheduleNote';
import { formatDateDMY } from '../../utils/dateUtils';
import { EmployeeAssignmentCard } from '../common/EmployeeAssignmentCard';

export interface AgentDashboardViewProps {
  visibleSchedules: ScheduleAssignment[];
  employees: EmployeeItem[];
  filteredEmployees: EmployeeItem[];
  selectedEmployeeIds: string[];
  shifts: ShiftMasterItem[];
  customAgents: string[];
  agentScope: 'daily' | 'weekly' | 'monthly';
  onChangeAgentScope: (scope: 'daily' | 'weekly' | 'monthly') => void;
  currentDateStr: string;
  weeklyDays: Array<{ iso: string }>;
  monthlyDays: Array<{ iso: string }>;
  sortMode: EmployeeSortMode;
  canManageJobdesk: boolean;
  hideScopeToggle?: boolean;
  onAddAgent: (name: string) => void;
  onOpenAddAgentModal?: () => void;
  onDeleteAgent: (name: string) => void;
  onClickAssignment: (item: ScheduleAssignment) => void;
  onDropAssignmentToAgent?: (assignmentId: string, targetAgent: string | undefined) => void;
}

export const AgentDashboardView: React.FC<AgentDashboardViewProps> = ({
  visibleSchedules,
  employees,
  filteredEmployees,
  selectedEmployeeIds,
  shifts,
  customAgents,
  agentScope,
  onChangeAgentScope,
  currentDateStr,
  weeklyDays,
  monthlyDays,
  sortMode,
  canManageJobdesk,
  hideScopeToggle = false,
  onAddAgent,
  onOpenAddAgentModal,
  onDeleteAgent,
  onClickAssignment,
  onDropAssignmentToAgent
}) => {
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('ALL');
  const [draggedAssignmentId, setDraggedAssignmentId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const canDrag = canManageJobdesk && agentScope === 'daily' && Boolean(onDropAssignmentToAgent);

  const handleColumnDrop = (targetAgent: string | undefined, e: React.DragEvent) => {
    e.preventDefault();
    if (!canDrag || !onDropAssignmentToAgent) return;
    const assignmentId = e.dataTransfer.getData('text/plain') || draggedAssignmentId;
    setDraggedAssignmentId(null);
    setDragOverColumn(null);
    if (!assignmentId) return;
    onDropAssignmentToAgent(assignmentId, targetAgent);
  };

  const {
    allAgents,
    agentGroups,
    unassignedItems,
    totalAssignedCount,
    busiestAgent
  } = useMemo(() => {
    const allowedDates =
      agentScope === 'daily'
        ? new Set([currentDateStr])
        : agentScope === 'weekly'
        ? new Set(weeklyDays.map((d) => d.iso))
        : new Set(monthlyDays.map((d) => d.iso));

    const periodSchedules = visibleSchedules.filter((s) => {
      if (!allowedDates.has(s.date)) return false;
      if (isOffShiftCode(s.shiftCode, shifts)) return false;
      if (selectedEmployeeIds.length > 0) {
        return filteredEmployees.some(
          (emp) =>
            s.employeeId === emp.id ||
            s.employeeId === emp.employeeNo ||
            s.employeeCode === emp.employeeNo
        );
      }
      return true;
    });

    const agentSet = new Set<string>(customAgents);
    periodSchedules.forEach((s) => {
      const a = (s.agent || '').trim();
      if (a) agentSet.add(a);
    });

    const sortedAgents = Array.from(agentSet).sort((a, b) =>
      a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    );

    const getShiftRank = (code: string) => {
      const idx = shifts.findIndex((s) => s.code.toLowerCase() === (code || '').toLowerCase());
      if (idx >= 0) {
        const sh = shifts[idx];
        if (sh.startTime && sh.startTime.includes(':')) {
          const [h, m] = sh.startTime.split(':').map(Number);
          return (Number.isNaN(h) ? 99 : h) * 60 + (Number.isNaN(m) ? 0 : m);
        }
      }
      return 9999;
    };

    const sortAssignments = (list: ScheduleAssignment[]) => {
      const byName = sortByEmployeeOrder(list, (s) => s.employeeName || '', sortMode);
      return [...byName].sort((a, b) => {
        const dateDiff = a.date.localeCompare(b.date);
        if (dateDiff !== 0) return dateDiff;
        const shiftDiff = getShiftRank(a.shiftCode) - getShiftRank(b.shiftCode);
        if (shiftDiff !== 0) return shiftDiff;
        return (a.shiftCode || '').localeCompare(b.shiftCode || '', 'id', {
          numeric: true,
          sensitivity: 'base'
        });
      });
    };

    const groups = sortedAgents.map((agentName) => {
      const items = sortAssignments(
        periodSchedules.filter((s) => (s.agent || '').trim() === agentName)
      );
      return {
        name: agentName,
        isCustom: customAgents.includes(agentName),
        items
      };
    });

    const unassigned = sortAssignments(
      periodSchedules.filter((s) => !(s.agent || '').trim())
    );

    let topAgentName = '-';
    let topAgentCount = 0;
    groups.forEach((g) => {
      if (g.items.length > topAgentCount) {
        topAgentCount = g.items.length;
        topAgentName = g.name;
      }
    });

    const totalAssigned = groups.reduce((acc, g) => acc + g.items.length, 0);

    return {
      allAgents: sortedAgents,
      agentGroups: groups,
      unassignedItems: unassigned,
      totalAssignedCount: totalAssigned,
      busiestAgent: { name: topAgentName, count: topAgentCount }
    };
  }, [
    visibleSchedules,
    filteredEmployees,
    selectedEmployeeIds,
    shifts,
    customAgents,
    agentScope,
    currentDateStr,
    weeklyDays,
    monthlyDays,
    sortMode
  ]);

  const visibleAgentGroups = useMemo(() => {
    if (selectedAgentFilter === 'ALL') return agentGroups;
    return agentGroups.filter((g) => g.name === selectedAgentFilter);
  }, [agentGroups, selectedAgentFilter]);

  const findEmp = (item: ScheduleAssignment) =>
    employees.find(
      (e) =>
        e.id === item.employeeId ||
        e.employeeNo === item.employeeId ||
        e.employeeNo === item.employeeCode
    );

  const handleRemoveAgent = (agentName: string) => {
    if (!window.confirm(`Remove "${agentName}" from the Agent list?`)) return;
    if (selectedAgentFilter === agentName) {
      setSelectedAgentFilter('ALL');
    }
    onDeleteAgent(agentName);
  };

  return (
    <div className="space-y-5">
      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Total Agents</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {allAgents.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Active agents available
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Assigned to Agent</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {totalAssignedCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Already have an Agent assigned
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Unassigned Agent</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <UserX className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {unassignedItems.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Active work shifts without an Agent tag
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Top Agent</span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-[#0F172A] dark:text-white mt-2 truncate">
            {busiestAgent.name}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1 font-mono">
            {busiestAgent.count} employees assigned
          </div>
        </div>
      </div>

      {/* Toolbar Strip: Scope Switcher + Agent Filter Pills + Quick Add Agent */}
      <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Period Scope */}
          {!hideScopeToggle ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-500 dark:text-gray-400">Period:</span>
              <div className="flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs font-bold">
                {(
                  [
                    { id: 'daily', label: 'Daily' },
                    { id: 'weekly', label: 'Weekly' },
                    { id: 'monthly', label: 'Monthly' }
                  ] as const
                ).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => onChangeAgentScope(sc.id)}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${
                      agentScope === sc.id
                        ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-2xs'
                        : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-gray-200">
              <Tag className="w-3.5 h-3.5 text-[#F9C900]" />
              <span>Filter & Manage Agents</span>
            </div>
          )}

          {/* Add Agent Button for Admin/SPV */}
          {canManageJobdesk && (
            <button
              type="button"
              onClick={() => onOpenAddAgentModal?.()}
              className="px-3 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0 self-start lg:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Agent</span>
            </button>
          )}
        </div>

        {/* Agent Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-white/10">
          <button
            type="button"
            onClick={() => setSelectedAgentFilter('ALL')}
            className={`px-3 py-1 rounded-full text-xs font-bold border transition-all cursor-pointer ${
              selectedAgentFilter === 'ALL'
                ? 'bg-[#111111] text-[#F9C900] border-[#111111] dark:bg-white dark:text-[#111111] dark:border-white'
                : 'bg-slate-50 dark:bg-white/5 text-slate-600 dark:text-gray-300 border-slate-200 dark:border-white/10 hover:border-slate-400'
            }`}
          >
            All Agents ({allAgents.length})
          </button>

          {agentGroups.map((g) => {
            const pillStyle = getAgentPillStyle(g.name);
            const isActive = selectedAgentFilter === g.name;
            return (
              <div
                key={g.name}
                className={`inline-flex items-center rounded-full border transition-all ${
                  isActive
                    ? 'ring-2 ring-[#F9C900] border-transparent'
                    : 'border-slate-200 dark:border-white/15 bg-white dark:bg-white/5'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedAgentFilter(isActive ? 'ALL' : g.name)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black font-mono inline-flex items-center gap-1 ${pillStyle.bg}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${pillStyle.dot}`} />
                    <span>{g.name}</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    ({g.items.length})
                  </span>
                </button>
                {canManageJobdesk && g.isCustom && (
                  <button
                    type="button"
                    onClick={() => handleRemoveAgent(g.name)}
                    title={`Remove ${g.name} option`}
                    aria-label={`Remove ${g.name} option`}
                    className="pr-2 pl-0.5 py-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          {/* No Agent Filter Pill */}
          <div
            className={`inline-flex items-center rounded-full border transition-all ${
              selectedAgentFilter === 'NO_AGENT'
                ? 'ring-2 ring-[#F9C900] border-transparent'
                : 'border-slate-200 dark:border-white/15 bg-white dark:bg-white/5'
            }`}
          >
            <button
              type="button"
              onClick={() =>
                setSelectedAgentFilter(
                  selectedAgentFilter === 'NO_AGENT' ? 'ALL' : 'NO_AGENT'
                )
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black font-mono inline-flex items-center gap-1 bg-slate-200 dark:bg-white/15 text-slate-700 dark:text-slate-200">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-500 dark:bg-slate-400" />
                <span>No Agent</span>
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                ({unassignedItems.length})
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Agent Cards Grid (includes No Agent Kanban column) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5 items-start">
        {selectedAgentFilter !== 'NO_AGENT' &&
          visibleAgentGroups.map((group) => {
            const pillStyle = getAgentPillStyle(group.name);
            const isDropTarget = canDrag && dragOverColumn === group.name;
            return (
              <div
                key={group.name}
                onDragOver={(e) => {
                  if (!canDrag) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverColumn !== group.name) setDragOverColumn(group.name);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverColumn((prev) => (prev === group.name ? null : prev));
                  }
                }}
                onDrop={(e) => handleColumnDrop(group.name, e)}
                className={`bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col transition-all ${
                  isDropTarget ? 'ring-2 ring-[#F9C900] bg-amber-50/40 dark:bg-amber-500/[0.06]' : ''
                }`}
              >
                {/* Agent Header */}
                <div className="p-4 border-b border-slate-100 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-black font-mono inline-flex items-center gap-1.5 shadow-2xs ${pillStyle.bg}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${pillStyle.dot}`} />
                      <span>{group.name}</span>
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-white/10 text-[11px] font-bold font-mono text-slate-700 dark:text-slate-200">
                      {group.items.length} employees
                    </span>
                  </div>
                </div>

                {/* Staff List */}
                <div className="p-3 flex flex-col gap-2 min-h-[96px]">
                  {group.items.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-center text-xs text-slate-400 dark:text-gray-500 italic">
                      No personnel in {group.name} for this period.
                    </div>
                  ) : (
                    group.items.map((item) => {
                      const emp = findEmp(item);
                      const noteBadge = getScheduleNoteBadge(item.note);
                      const loc = item.location || emp?.defaultLocation || 'Badung';
                      return (
                        <EmployeeAssignmentCard
                          key={item.id}
                          employeeId={item.employeeId}
                          employeeCode={item.employeeCode}
                          employeeEmail={emp?.email}
                          employeeName={item.employeeName}
                          shiftCode={item.shiftCode}
                          dateLabel={agentScope !== 'daily' ? formatDateDMY(item.date) : undefined}
                          jobdeskCode={item.jobdeskCode}
                          location={loc}
                          cardClassName={pillStyle.bg}
                          noteBadge={noteBadge}
                          employees={employees}
                          draggable={canDrag}
                          isDragging={draggedAssignmentId === item.id}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', item.id);
                            e.dataTransfer.effectAllowed = 'move';
                            setDraggedAssignmentId(item.id);
                          }}
                          onDragEnd={() => {
                            setDraggedAssignmentId(null);
                            setDragOverColumn(null);
                          }}
                          title={canDrag ? 'Click or drag to change Agent' : canManageJobdesk ? 'Click to change Agent' : 'Click to view details'}
                          onClick={() => onClickAssignment(item)}
                        />
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}

        {/* No Agent Kanban Column */}
        {(selectedAgentFilter === 'ALL' || selectedAgentFilter === 'NO_AGENT') && (
          <div
            onDragOver={(e) => {
              if (!canDrag) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverColumn !== '__NO_AGENT__') setDragOverColumn('__NO_AGENT__');
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverColumn((prev) => (prev === '__NO_AGENT__' ? null : prev));
              }
            }}
            onDrop={(e) => handleColumnDrop(undefined, e)}
            className={`bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col transition-all ${
              canDrag && dragOverColumn === '__NO_AGENT__'
                ? 'ring-2 ring-[#F9C900] bg-amber-50/40 dark:bg-amber-500/[0.06]'
                : ''
            }`}
          >
            {/* No Agent Header */}
            <div className="p-4 border-b border-slate-100 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
              <div className="flex items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full text-xs font-black font-mono inline-flex items-center gap-1.5 shadow-2xs bg-slate-200 dark:bg-white/15 text-slate-700 dark:text-slate-200">
                  <span className="w-2 h-2 rounded-full bg-slate-500 dark:bg-slate-400" />
                  <span>No Agent</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-white/10 text-[11px] font-bold font-mono text-slate-700 dark:text-slate-200">
                  {unassignedItems.length} employees
                </span>
              </div>
            </div>

            {/* Staff List */}
            <div className="p-3 flex flex-col gap-2 min-h-[96px]">
              {unassignedItems.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-center text-xs text-slate-400 dark:text-gray-500 italic">
                  All on-duty personnel already have an Agent.
                </div>
              ) : (
                unassignedItems.map((item) => {
                  const emp = findEmp(item);
                  const noteBadge = getScheduleNoteBadge(item.note);
                  const loc = item.location || emp?.defaultLocation || 'Badung';
                  return (
                    <EmployeeAssignmentCard
                      key={item.id}
                      employeeId={item.employeeId}
                      employeeCode={item.employeeCode}
                      employeeEmail={emp?.email}
                      employeeName={item.employeeName}
                      shiftCode={item.shiftCode}
                      dateLabel={agentScope !== 'daily' ? formatDateDMY(item.date) : undefined}
                      jobdeskCode={item.jobdeskCode}
                      location={loc}
                      noteBadge={noteBadge}
                      dashed
                      employees={employees}
                      draggable={canDrag}
                      isDragging={draggedAssignmentId === item.id}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', item.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDraggedAssignmentId(item.id);
                      }}
                      onDragEnd={() => {
                        setDraggedAssignmentId(null);
                        setDragOverColumn(null);
                      }}
                      title={canDrag ? 'Click or drag to assign Agent' : canManageJobdesk ? 'Click to assign Agent' : 'Click to view details'}
                      onClick={() => onClickAssignment(item)}
                    />
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
