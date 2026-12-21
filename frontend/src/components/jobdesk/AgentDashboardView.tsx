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
import { getAvatarInitials, getEmployeeAvatarColor } from '../../utils/avatarColors';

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
  onClickAssignment
}) => {
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('ALL');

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
    if (!window.confirm(`Hapus "${agentName}" dari daftar pilihan Agent?`)) return;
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
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Total Agent</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {allAgents.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Daftar Agent aktif tersedia
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Personel Ber-Agent</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {totalAssignedCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Sudah memiliki alokasi Agent
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Belum Ber-Agent</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <UserX className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-[#0F172A] dark:text-white mt-2">
            {unassignedItems.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
            Shift kerja aktif tanpa tag Agent
          </div>
        </div>

        <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Agent Terbanyak</span>
            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-[#0F172A] dark:text-white mt-2 truncate">
            {busiestAgent.name}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1 font-mono">
            {busiestAgent.count} personel terdaftar
          </div>
        </div>
      </div>

      {/* Toolbar Strip: Scope Switcher + Agent Filter Pills + Quick Add Agent */}
      <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Period Scope */}
          {!hideScopeToggle ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-500 dark:text-gray-400">Periode:</span>
              <div className="flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs font-bold">
                {(
                  [
                    { id: 'daily', label: 'Harian' },
                    { id: 'weekly', label: 'Mingguan' },
                    { id: 'monthly', label: 'Bulanan' }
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
              <span>Filter & Kelola Daftar Agent</span>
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
            Semua Agent ({allAgents.length})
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
                    title={`Hapus opsi ${g.name}`}
                    aria-label={`Hapus opsi ${g.name}`}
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
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
        {selectedAgentFilter !== 'NO_AGENT' &&
          visibleAgentGroups.map((group) => {
            const pillStyle = getAgentPillStyle(group.name);
            return (
              <div
                key={group.name}
                className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col"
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
                      {group.items.length} personel
                    </span>
                  </div>
                </div>

                {/* Staff List */}
                <div className="p-3 space-y-2 flex-1 min-h-[220px]">
                  {group.items.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 dark:text-gray-500 italic">
                      Belum ada personel di {group.name} pada periode ini.
                    </div>
                  ) : (
                    group.items.map((item) => {
                      const emp = findEmp(item);
                      const noteBadge = getScheduleNoteBadge(item.note);
                      const loc = item.location || emp?.defaultLocation || 'Badung';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onClickAssignment(item)}
                          className={`relative w-full text-left p-3 rounded-xl border-0 hover:opacity-95 transition-all space-y-2 cursor-pointer shadow-2xs ${pillStyle.bg}`}
                          title={canManageJobdesk ? 'Klik untuk ubah Agent' : 'Klik untuk melihat detail'}
                        >
                          {noteBadge && (
                            <span
                              className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ${noteBadge.dotClass}`}
                              title={noteBadge.cleanText}
                              aria-label={noteBadge.cleanText}
                            />
                          )}

                          <div className="flex items-start justify-between gap-2 pr-3">
                            {(() => {
                              const av = getEmployeeAvatarColor([item.employeeId, item.employeeCode, item.employeeName], employees);
                              return (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    style={{ backgroundColor: av.bg, color: av.text }}
                                    className="w-5 h-5 rounded-full text-[9px] font-black inline-flex items-center justify-center ring-1 ring-white/40 shrink-0"
                                  >
                                    {getAvatarInitials(item.employeeName, 'EM')}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-xs font-extrabold text-white truncate">
                                      {item.employeeName}
                                    </div>
                                    <div className="text-[10px] font-mono text-white/85">
                                      {item.employeeCode}
                                      {agentScope !== 'daily' ? ` • ${formatDateDMY(item.date)}` : ''}
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>

                          <div className="grid grid-cols-3 items-center gap-1 pt-1.5 border-t border-white/25">
                            <div className="justify-self-start">
                              <span className="text-[10px] font-bold font-mono text-white/95">
                                {item.shiftCode}
                              </span>
                            </div>

                            <div className="justify-self-center">
                              {item.jobdeskCode && (
                                <span className="text-[10px] font-black font-mono text-white">
                                  {item.jobdeskCode}
                                </span>
                              )}
                            </div>

                            <div className="justify-self-end min-w-0">
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono truncate text-white/95 font-semibold">
                                <MapPin className="w-3 h-3 shrink-0 text-white/85" aria-hidden="true" />
                                <span className="truncate">{loc}</span>
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}

        {/* No Agent Kanban Column */}
        {(selectedAgentFilter === 'ALL' || selectedAgentFilter === 'NO_AGENT') && (
          <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col">
            {/* No Agent Header */}
            <div className="p-4 border-b border-slate-100 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02]">
              <div className="flex items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full text-xs font-black font-mono inline-flex items-center gap-1.5 shadow-2xs bg-slate-200 dark:bg-white/15 text-slate-700 dark:text-slate-200">
                  <span className="w-2 h-2 rounded-full bg-slate-500 dark:bg-slate-400" />
                  <span>No Agent</span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-white/10 text-[11px] font-bold font-mono text-slate-700 dark:text-slate-200">
                  {unassignedItems.length} personel
                </span>
              </div>
            </div>

            {/* Staff List */}
            <div className="p-3 space-y-2 flex-1 min-h-[220px]">
              {unassignedItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400 dark:text-gray-500 italic">
                  Semua personel dinas sudah memiliki Agent.
                </div>
              ) : (
                unassignedItems.map((item) => {
                  const emp = findEmp(item);
                  const noteBadge = getScheduleNoteBadge(item.note);
                  const loc = item.location || emp?.defaultLocation || 'Badung';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onClickAssignment(item)}
                      className="relative w-full text-left p-3 rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-slate-50/60 dark:bg-white/[0.03] hover:bg-slate-100/80 dark:hover:bg-white/[0.07] hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 transition-all space-y-2 cursor-pointer"
                      title={canManageJobdesk ? 'Klik untuk menetapkan Agent' : 'Klik untuk melihat detail'}
                    >
                      {noteBadge && (
                        <span
                          className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ${noteBadge.dotClass}`}
                          title={noteBadge.cleanText}
                          aria-label={noteBadge.cleanText}
                        />
                      )}

                      <div className="flex items-start justify-between gap-2 pr-3">
                        {(() => {
                          const av = getEmployeeAvatarColor([item.employeeId, item.employeeCode, item.employeeName], employees);
                          return (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                style={{ backgroundColor: av.bg, color: av.text }}
                                className="w-5 h-5 rounded-full text-[9px] font-black inline-flex items-center justify-center ring-1 ring-white/40 shrink-0"
                              >
                                {getAvatarInitials(item.employeeName, 'EM')}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                  {item.employeeName}
                                </div>
                                <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                                  {item.employeeCode}
                                  {agentScope !== 'daily' ? ` • ${formatDateDMY(item.date)}` : ''}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      <div className="grid grid-cols-3 items-center gap-1 pt-1.5 border-t border-slate-200/70 dark:border-white/10">
                        <div className="justify-self-start">
                          <span className="text-[10px] font-bold font-mono text-slate-700 dark:text-slate-200">
                            {item.shiftCode}
                          </span>
                        </div>

                        <div className="justify-self-center">
                          {item.jobdeskCode && (
                            <span className="text-[10px] font-black font-mono text-slate-800 dark:text-white">
                              {item.jobdeskCode}
                            </span>
                          )}
                        </div>

                        <div className="justify-self-end min-w-0">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold font-mono truncate text-slate-500 dark:text-gray-400">
                            <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{loc}</span>
                          </span>
                        </div>
                      </div>
                    </button>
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
