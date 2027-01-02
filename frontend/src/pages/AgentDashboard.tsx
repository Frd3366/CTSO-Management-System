import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  MapPin,
  Plus,
  StickyNote,
  Tag,
  Bookmark,
  Undo2
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';
import { DateMarkerModal, DateMarkerInfo } from '../components/common/DateMarkerModal';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import {
  EmployeeMultiSelectFilter,
  SelectedEmployeeChips
} from '../components/common/EmployeeMultiSelectFilter';
import { AgentDashboardView } from '../components/jobdesk/AgentDashboardView';
import { ScheduleAssignment } from '../types';
import {
  getAgentPillStyle,
  getJobdeskBadgeStyle,
  getShiftBadgeStyle,
  isOffShiftCode
} from '../utils/codeStyles';
import {
  CUSTOM_AGENTS_STORAGE_KEY,
  CUSTOM_AGENTS_UPDATED_EVENT,
  getStoredAgents,
  saveStoredAgents
} from '../utils/agentStorage';
import {
  formatDateDMY,
  formatDateShortNoDayIndo,
  formatLocalDateIso,
  getTodayIso,
  parseLocalDate
} from '../utils/dateUtils';
import { EmployeeSortMode, sortByEmployeeOrder } from '../utils/employeeSort';
import { getStoredHolidays, getStoredImportantDays, HolidayRecord } from '../utils/holidayUtils';
import { getScheduleNoteBadge } from '../utils/scheduleNote';

interface MatrixDay {
  iso: string;
  dayName: string;
  dayNumber: number;
  monthName: string;
  isToday: boolean;
}

export const AgentDashboard: React.FC = () => {
  const {
    schedules,
    employees,
    shifts,
    jobdesks,
    currentUser,
    updateSchedule,
    scheduleUndoStacks,
    undoScheduleAction
  } = useAuth();
  const { showToast } = useToast();

  const [agentScope, setAgentScope] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [currentDateStr, setCurrentDateStr] = useState<string>(() => getTodayIso());
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<EmployeeSortMode>('default');
  const [customAgents, setCustomAgents] = useState<string[]>(() => getStoredAgents());
  const [holidays, setHolidays] = useState<HolidayRecord>(() => getStoredHolidays());
  const [importantDays, setImportantDays] = useState<HolidayRecord>(() => getStoredImportantDays());
  const [viewingDateMarker, setViewingDateMarker] = useState<DateMarkerInfo | null>(null);
  const [isAddAgentModalOpen, setIsAddAgentModalOpen] = useState<boolean>(false);
  const [newAgentModalInput, setNewAgentModalInput] = useState<string>('');

  // Connected Edit / Detail Modal states
  const [editingItem, setEditingItem] = useState<ScheduleAssignment | null>(null);
  const [formAgent, setFormAgent] = useState<string>('');
  const [formJobdeskCode, setFormJobdeskCode] = useState<string>('NONE');
  const [formNote, setFormNote] = useState<string>('');
  const [inlineAgentInput, setInlineAgentInput] = useState<string>('');
  const [selectedAssignmentForView, setSelectedAssignmentForView] =
    useState<ScheduleAssignment | null>(null);

  const canManageAgent =
    currentUser?.role === 'Admin' || currentUser?.role === 'SPV';

  const handleDateHeaderClick = (dateStr: string) => {
    if (holidays[dateStr]) {
      setViewingDateMarker({ date: dateStr, kind: 'holiday', name: holidays[dateStr] });
    } else if (importantDays[dateStr]) {
      setViewingDateMarker({ date: dateStr, kind: 'important', name: importantDays[dateStr] });
    }
  };

  // Sync customAgents and holidays in real time
  useEffect(() => {
    const syncAgents = () => setCustomAgents(getStoredAgents());
    const syncHolidays = () => {
      setHolidays(getStoredHolidays());
      setImportantDays(getStoredImportantDays());
    };
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === CUSTOM_AGENTS_STORAGE_KEY) {
        syncAgents();
      }
    };
    window.addEventListener(CUSTOM_AGENTS_UPDATED_EVENT, syncAgents);
    window.addEventListener('cms_holidays_updated', syncHolidays);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CUSTOM_AGENTS_UPDATED_EVENT, syncAgents);
      window.removeEventListener('cms_holidays_updated', syncHolidays);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const handleAddAgent = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return false;
    const exists = customAgents.some((a) => a.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      const next = [...customAgents, trimmed];
      setCustomAgents(next);
      saveStoredAgents(next);
      showToast(`Agent "${trimmed}" added successfully.`, 'success');
      return true;
    } else {
      showToast(`Agent "${trimmed}" is already in the list.`, 'info');
      return false;
    }
  };

  const handleOpenAddAgentModal = () => {
    setNewAgentModalInput('');
    setIsAddAgentModalOpen(true);
  };

  const handleSubmitAddAgentModal = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newAgentModalInput.trim();
    if (!trimmed) {
      showToast('Please enter an Agent name or code first.', 'warning');
      return;
    }
    const added = handleAddAgent(trimmed);
    if (added) {
      setNewAgentModalInput('');
      setIsAddAgentModalOpen(false);
    }
  };

  const handleDeleteAgent = (name: string) => {
    const next = customAgents.filter((a) => a !== name);
    setCustomAgents(next);
    saveStoredAgents(next);
    if (formAgent === name) {
      setFormAgent('');
    }
    showToast(`Agent "${name}" removed from options.`, 'info');
  };

  // Active employees only (inactive employees & their data are hidden on Agent)
  const activeEmployees = useMemo(
    () => employees.filter((e) => (e.status || 'active').toLowerCase() === 'active'),
    [employees]
  );

  const activeEmployeeIdSet = useMemo(() => {
    const set = new Set<string>();
    activeEmployees.forEach((e) => {
      if (e.id) set.add(e.id);
      if (e.employeeNo) set.add(e.employeeNo);
    });
    return set;
  }, [activeEmployees]);

  // Visibility rule parity with JobdeskView: Employees only see Published schedules, inactive employees hidden
  const visibleSchedules = useMemo(() => {
    return schedules.filter((s) => {
      const isActiveEmp =
        activeEmployeeIdSet.has(s.employeeId) ||
        Boolean(s.employeeCode && activeEmployeeIdSet.has(s.employeeCode));
      if (!isActiveEmp) return false;
      if (currentUser?.role === 'Employee' && s.publicationStatus !== 'Published') {
        return false;
      }
      return true;
    });
  }, [schedules, activeEmployeeIdSet, currentUser]);

  const currentAnchorDate = useMemo(
    () => parseLocalDate(currentDateStr),
    [currentDateStr]
  );

  // Weekly days generator (Monday - Sunday)
  const weeklyDays = useMemo<MatrixDay[]>(() => {
    const start = new Date(currentAnchorDate);
    const dayOfWeek = start.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    start.setDate(start.getDate() + diffToMonday);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayIso = getTodayIso();

    const days: MatrixDay[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const iso = formatLocalDateIso(d);
      days.push({
        iso,
        dayName: dayNames[d.getDay()],
        dayNumber: d.getDate(),
        monthName: d.toLocaleString('en-US', { month: 'short' }),
        isToday: iso === todayIso
      });
    }
    return days;
  }, [currentAnchorDate]);

  // Monthly days generator
  const monthlyDays = useMemo<MatrixDay[]>(() => {
    const year = currentAnchorDate.getFullYear();
    const month = currentAnchorDate.getMonth();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayIso = getTodayIso();

    const days: MatrixDay[] = [];
    for (let i = 1; i <= totalDays; i++) {
      const d = new Date(year, month, i);
      const iso = formatLocalDateIso(d);
      days.push({
        iso,
        dayName: dayNames[d.getDay()],
        dayNumber: i,
        monthName: d.toLocaleString('en-US', { month: 'short' }),
        isToday: iso === todayIso
      });
    }
    return days;
  }, [currentAnchorDate]);

  const filteredEmployees = useMemo(() => {
    const list =
      selectedEmployeeIds.length > 0
        ? activeEmployees.filter((emp) => selectedEmployeeIds.includes(emp.id))
        : activeEmployees;
    return sortByEmployeeOrder(list, (emp) => emp.name, sortMode);
  }, [activeEmployees, selectedEmployeeIds, sortMode]);

  const toggleEmployeeSelection = (empId: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const clearEmployeeSelection = () => {
    setSelectedEmployeeIds([]);
  };

  const handleNavigateDate = (direction: 'prev' | 'next') => {
    const cur = new Date(currentAnchorDate);
    if (agentScope === 'daily') {
      cur.setDate(cur.getDate() + (direction === 'next' ? 1 : -1));
    } else if (agentScope === 'weekly') {
      cur.setDate(cur.getDate() + (direction === 'next' ? 7 : -7));
    } else {
      cur.setMonth(cur.getMonth() + (direction === 'next' ? 1 : -1));
    }
    setCurrentDateStr(formatLocalDateIso(cur));
  };

  const getShiftHours = (shiftCode: string) => {
    const sh = shifts.find((s) => s.code === shiftCode);
    if (!sh) return '-';
    if (sh.isOff) return 'Off Day';
    return `${sh.startTime} - ${sh.endTime}${sh.endDayOffset > 0 ? ' (+1)' : ''}`;
  };

  // Export CSV for selected period (Admin/SPV)
  const handleExportCsv = () => {
    const allowedDates =
      agentScope === 'daily'
        ? new Set([currentDateStr])
        : agentScope === 'weekly'
        ? new Set(weeklyDays.map((d) => d.iso))
        : new Set(monthlyDays.map((d) => d.iso));

    const rows = visibleSchedules
      .filter((s) => {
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
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.employeeName.localeCompare(b.employeeName))
      .map((s) => [
        s.date,
        s.employeeCode,
        `"${s.employeeName}"`,
        `"${s.agent || '-'}"`,
        s.jobdeskCode || '-',
        s.shiftCode,
        s.location || '-'
      ]);

    const headers = [
      'Date',
      'Employee ID',
      'Employee Name',
      'Agent',
      'Jobdesk Code',
      'Shift',
      'Location'
    ];
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CTSO_Agent_Dashboard_${agentScope}_${currentDateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Agent allocation data exported to CSV.', 'success');
  };

  const handleOpenAssignment = (item: ScheduleAssignment) => {
    if (canManageAgent) {
      setEditingItem(item);
      setFormAgent(item.agent || '');
      setFormJobdeskCode(item.jobdeskCode || 'NONE');
      setFormNote(item.note || '');
      setInlineAgentInput('');
    } else {
      setSelectedAssignmentForView(item);
    }
  };

  const isEditingCt1 = (editingItem?.jobdeskCode || '').trim().toUpperCase() === 'CT1';

  const handleSaveAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;

    const isCt1 = (editingItem.jobdeskCode || '').trim().toUpperCase() === 'CT1';
    const assignedAgent = isCt1 ? undefined : (formAgent.trim() || undefined);
    const trimmedNote = formNote.trim() || undefined;

    if (isCt1 && formAgent.trim()) {
      showToast('Operational rule: Jobdesk CT1 cannot be assigned an Agent.', 'error');
      return;
    }

    const res = updateSchedule(
      editingItem.id,
      {
        agent: assignedAgent,
        note: trimmedNote
      },
      {
        undoScope: 'agent',
        undoLabel: assignedAgent
          ? `Assign Agent ${assignedAgent} for ${editingItem.employeeName} (${editingItem.date})`
          : `Clear Agent for ${editingItem.employeeName} (${editingItem.date})`
      }
    );

    if (!res.success) {
      showToast(res.error || 'Failed to update Agent allocation.', 'error');
      return;
    }

    showToast(
      assignedAgent
        ? `${editingItem.employeeName} updated to ${assignedAgent}.`
        : `Agent allocation for ${editingItem.employeeName} cleared.`,
      'success'
    );
    setEditingItem(null);
  };

  const handleClearAgentOnly = () => {
    if (!editingItem) return;
    const res = updateSchedule(
      editingItem.id,
      {
        agent: undefined,
        note: formNote.trim() || undefined
      },
      {
        undoScope: 'agent',
        undoLabel: `Clear Agent for ${editingItem.employeeName} (${editingItem.date})`
      }
    );
    if (!res.success) {
      showToast(res.error || 'Failed to clear Agent.', 'error');
      return;
    }
    showToast(`Agent tag for ${editingItem.employeeName} cleared.`, 'info');
    setEditingItem(null);
  };

  const handleDropToAgent = (assignmentId: string, targetAgent: string | undefined) => {
    if (!canManageAgent) return;
    const existing = schedules.find((s) => s.id === assignmentId);
    if (!existing) return;

    const currentAgent = (existing.agent || '').trim() || undefined;
    const nextAgent = (targetAgent || '').trim() || undefined;
    if (currentAgent === nextAgent) return;

    const isCt1 = (existing.jobdeskCode || '').trim().toUpperCase() === 'CT1';
    if (isCt1 && nextAgent) {
      showToast('Operational rule: Jobdesk CT1 cannot be assigned an Agent.', 'error');
      return;
    }

    const res = updateSchedule(
      existing.id,
      { agent: nextAgent },
      {
        undoScope: 'agent',
        undoLabel: nextAgent
          ? `Move ${existing.employeeName} to ${nextAgent} (${existing.date})`
          : `Clear Agent for ${existing.employeeName} (${existing.date})`
      }
    );
    if (!res.success) {
      showToast(res.error || 'Failed to update Agent allocation.', 'error');
      return;
    }
    showToast(
      nextAgent
        ? `Moved ${existing.employeeName} to ${nextAgent}.`
        : `Moved ${existing.employeeName} to No Agent.`,
      nextAgent ? 'success' : 'info'
    );
  };

  const agentUndoList = scheduleUndoStacks.agent;
  const handleUndoAgent = () => {
    if (!canManageAgent || agentUndoList.length === 0) return;
    const res = undoScheduleAction('agent');
    if (res.success) {
      showToast(`Undo successful: ${res.label}.`, 'info');
    } else if (res.error) {
      showToast(res.error, 'warning');
    }
  };

  useEffect(() => {
    if (!canManageAgent) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (editingItem || isAddAgentModalOpen) return;
      if (agentUndoList.length === 0) return;
      e.preventDefault();
      handleUndoAgent();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canManageAgent, editingItem, isAddAgentModalOpen, agentUndoList, undoScheduleAction]);

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-[#0F172A] dark:text-white tracking-tight">
              Agents
            </h1>
          </div>
          <p className="text-xs text-[#64748B] dark:text-gray-400 mt-1">
            Active Agents list and personnel allocations synced directly with Schedule & Jobdesk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageAgent && (
            <button
              type="button"
              onClick={handleUndoAgent}
              disabled={agentUndoList.length === 0}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#202020] hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-slate-700 dark:text-gray-200 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
              title={
                agentUndoList.length > 0
                  ? `Undo: ${agentUndoList[0].label} (Ctrl+Z / ⌘Z)`
                  : 'No agent changes to undo'
              }
            >
              <Undo2 className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" aria-hidden="true" />
              <span>{agentUndoList.length > 0 ? `Undo (${agentUndoList.length})` : 'Undo'}</span>
            </button>
          )}
          {canManageAgent && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/5 text-xs font-bold text-slate-700 dark:text-gray-200 flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Control Strip */}
      <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
        <div
          className="flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs font-bold"
          role="group"
          aria-label="Agent period view mode"
        >
          <button
            type="button"
            aria-pressed={agentScope === 'daily'}
            onClick={() => setAgentScope('daily')}
            className={`px-4 py-1.5 rounded-lg transition-all cursor-pointer ${
              agentScope === 'daily'
                ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Daily
          </button>
          <button
            type="button"
            aria-pressed={agentScope === 'weekly'}
            onClick={() => setAgentScope('weekly')}
            className={`px-4 py-1.5 rounded-lg transition-all cursor-pointer ${
              agentScope === 'weekly'
                ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Weekly
          </button>
          <button
            type="button"
            aria-pressed={agentScope === 'monthly'}
            onClick={() => setAgentScope('monthly')}
            className={`px-4 py-1.5 rounded-lg transition-all cursor-pointer ${
              agentScope === 'monthly'
                ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Monthly
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous period"
            onClick={() => handleNavigateDate('prev')}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-slate-600 dark:text-gray-300 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          {agentScope === 'daily' ? (
            <ModernDatePicker
              value={currentDateStr}
              onChange={(d) => setCurrentDateStr(d)}
              compact
            />
          ) : agentScope === 'weekly' ? (
            <ModernDatePicker
              value={currentDateStr}
              onChange={(d) => setCurrentDateStr(d)}
              compact
              displayText={`${formatDateShortNoDayIndo(weeklyDays[0]?.iso)} – ${formatDateShortNoDayIndo(weeklyDays[6]?.iso)}`}
            />
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202020] text-xs font-bold text-[#202020] dark:text-white shadow-2xs">
              <div className="w-6 h-6 rounded-lg bg-[#FFE160]/25 text-[#202020] dark:text-[#FFD416] flex items-center justify-center shrink-0">
                <CalendarIcon
                  className="w-3.5 h-3.5 text-[#202020] dark:text-[#FFD416]"
                  aria-hidden="true"
                />
              </div>
              <span className="whitespace-nowrap">
                {currentAnchorDate.toLocaleString('en-US', {
                  month: 'long',
                  year: 'numeric'
                })}
              </span>
            </div>
          )}

          <button
            type="button"
            aria-label="Next period"
            onClick={() => handleNavigateDate('next')}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-slate-600 dark:text-gray-300 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setCurrentDateStr(getTodayIso())}
            className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
          >
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <EmployeeMultiSelectFilter
            employees={activeEmployees}
            selectedIds={selectedEmployeeIds}
            onChange={setSelectedEmployeeIds}
            sortMode={sortMode}
          />

          <select
            aria-label="Employee Sort Order"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as EmployeeSortMode)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A]"
          >
            <option value="default">Default Order</option>
            <option value="az">Alphabetical (A → Z)</option>
            <option value="za">Alphabetical (Z → A)</option>
          </select>
        </div>
      </div>

      <SelectedEmployeeChips
        employees={activeEmployees}
        selectedIds={selectedEmployeeIds}
        onToggle={toggleEmployeeSelection}
        onClear={clearEmployeeSelection}
      />

      {/* Daily View Hari Besar / Hari Penting Banner */}
      {agentScope === 'daily' && (holidays[currentDateStr] || importantDays[currentDateStr]) && (() => {
        const isHoliday = Boolean(holidays[currentDateStr]);
        const label = holidays[currentDateStr] || importantDays[currentDateStr];
        return (
          <div
            onClick={() => handleDateHeaderClick(currentDateStr)}
            className={`rounded-2xl px-4 py-2.5 border flex items-center gap-2 text-xs cursor-pointer hover:opacity-95 transition-opacity ${
              isHoliday
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-900 dark:text-rose-200'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200'
            }`}
          >
            <Bookmark
              className={`w-4 h-4 shrink-0 ${
                isHoliday ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="font-bold shrink-0">
              {isHoliday ? 'Public Holiday (Day Off):' : 'Important Day:'}
            </span>
            <span className="font-semibold truncate">{label}</span>
          </div>
        );
      })()}

      {/* VIEW 1: DAILY AGENT KANBAN */}
      {agentScope === 'daily' && (
        <AgentDashboardView
          visibleSchedules={visibleSchedules}
          employees={activeEmployees}
          filteredEmployees={filteredEmployees}
          selectedEmployeeIds={selectedEmployeeIds}
          shifts={shifts}
          customAgents={customAgents}
          agentScope={agentScope}
          onChangeAgentScope={setAgentScope}
          currentDateStr={currentDateStr}
          weeklyDays={weeklyDays}
          monthlyDays={monthlyDays}
          sortMode={sortMode}
          canManageJobdesk={canManageAgent}
          hideScopeToggle={true}
          onAddAgent={handleAddAgent}
          onOpenAddAgentModal={handleOpenAddAgentModal}
          onDeleteAgent={handleDeleteAgent}
          onClickAssignment={handleOpenAssignment}
          onDropAssignmentToAgent={handleDropToAgent}
        />
      )}

      {/* VIEW 2 & 3: WEEKLY & MONTHLY MATRIX TABLE (Sama seperti Jobdesk) */}
      {(agentScope === 'weekly' || agentScope === 'monthly') && (() => {
        const matrixDays = agentScope === 'weekly' ? weeklyDays : monthlyDays;
        const allowedDateSet = new Set(matrixDays.map((d) => d.iso));
        const periodAgents = Array.from(
          new Set([
            ...customAgents,
            ...visibleSchedules
              .filter((s) => allowedDateSet.has(s.date) && (s.agent || '').trim())
              .map((s) => (s.agent || '').trim())
          ])
        ).sort((a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }));

        return (
          <div className="space-y-4">
            {/* Compact Agent Legend + Quick Add Agent */}
            <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-slate-600 dark:text-gray-300 flex items-center gap-1.5 mr-1">
                  <Tag className="w-3.5 h-3.5 text-[#F9C900]" />
                  <span>Agent List:</span>
                </span>
                {periodAgents.map((ag) => {
                  const pill = getAgentPillStyle(ag);
                  return (
                    <span
                      key={ag}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-black font-mono inline-flex items-center gap-1.5 shadow-2xs ${pill.bg}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} />
                      <span>{ag}</span>
                    </span>
                  );
                })}
              </div>

              {canManageAgent && (
                <button
                  type="button"
                  onClick={handleOpenAddAgentModal}
                  className="px-3 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0 self-start lg:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Agent</span>
                </button>
              )}
            </div>

            {/* 2D Frozen Matrix Table */}
            {(() => {
              const isMonthly = agentScope === 'monthly';
              return (
            <div className="bg-white dark:bg-[#18181A] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
              <div className="overflow-auto max-h-[70vh]">
                <table className="w-full text-left border-separate border-spacing-0 text-xs">
                  <thead className="text-slate-700 dark:text-gray-300 font-bold">
                    <tr>
                      <th
                        className={`${
                          isMonthly ? 'py-2 px-3 min-w-[210px] max-w-[260px]' : 'py-3 px-4 min-w-[200px]'
                        } sticky left-0 top-0 bg-slate-50 dark:bg-[#1E1E22] z-30 border-r border-b border-slate-200 dark:border-white/10 text-slate-900 dark:text-white shadow-[2px_2px_6px_-2px_rgba(15,23,42,0.08)]`}
                      >
                        CTSO Employees ({filteredEmployees.length})
                      </th>
                      {matrixDays.map((d) => {
                        const isSunday = d.dayName === 'Sun' || d.dayName === 'Sunday';
                        const hasHoliday = !!holidays[d.iso];
                        const importantName = !hasHoliday ? importantDays[d.iso] : undefined;
                        const hasNote = hasHoliday || Boolean(importantName);
                        return (
                          <th
                            key={d.iso}
                            onClick={() => {
                              if (hasNote) handleDateHeaderClick(d.iso);
                            }}
                            title={
                              hasHoliday
                                ? `${d.dayNumber} ${d.monthName} • ${holidays[d.iso]} (Click to view note)`
                                : importantName
                                ? `${d.dayNumber} ${d.monthName} • Important Day: ${importantName} (Click to view note)`
                                : `${d.dayNumber} ${d.monthName}`
                            }
                            className={`${
                              isMonthly ? 'py-1.5 px-0.5 min-w-[56px]' : 'py-3 px-3 min-w-[120px]'
                            } text-center sticky top-0 z-20 border-b border-slate-200 dark:border-white/10 transition-colors ${
                              hasNote ? 'cursor-pointer hover:opacity-95' : ''
                            } ${
                              d.isToday
                                ? 'bg-orange-50 dark:bg-[#2B2214] text-orange-800 dark:text-amber-400 border-x border-[#CBD5E1] dark:border-white/10'
                                : hasHoliday
                                ? 'bg-rose-100 dark:bg-[#3A1620] text-rose-800 dark:text-rose-300 border-x border-rose-300 dark:border-rose-900/50'
                                : importantName
                                ? 'bg-amber-50 dark:bg-[#2E2510] text-amber-950 dark:text-amber-100 border-x border-amber-300/80 dark:border-amber-700/50'
                                : isSunday
                                ? 'bg-rose-50 dark:bg-[#2A161D] text-rose-700 dark:text-rose-400 border-x border-rose-200 dark:border-rose-900/40'
                                : 'bg-slate-50 dark:bg-[#1E1E22]'
                            }`}
                          >
                            <div
                              className={`${
                                isMonthly ? 'text-[8.5px] leading-none' : 'text-[10px]'
                              } uppercase font-bold ${
                                isSunday || hasHoliday
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : importantName
                                  ? 'text-amber-700 dark:text-amber-400 font-extrabold'
                                  : 'text-slate-400 dark:text-gray-400'
                              }`}
                            >
                              {d.dayName}
                            </div>
                            <div
                              className={`${
                                isMonthly ? 'text-[11px] font-black leading-tight mt-0.5' : 'text-sm font-extrabold'
                              } font-mono ${
                                isSunday || hasHoliday
                                  ? 'text-rose-900 dark:text-rose-300'
                                  : importantName
                                  ? 'text-amber-900 dark:text-amber-200'
                                  : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {isMonthly ? d.dayNumber : `${d.dayNumber} ${d.monthName}`}
                            </div>
                            {hasHoliday && (
                              <div
                                className={`${
                                  isMonthly
                                    ? 'mt-0.5 px-1 py-0.2 text-[7.5px] max-w-[50px]'
                                    : 'mt-1 px-1.5 py-0.5 text-[9px] max-w-[110px]'
                                } rounded font-bold bg-rose-600 text-white truncate mx-auto shadow-2xs`}
                              >
                                {holidays[d.iso]}
                              </div>
                            )}
                            {importantName && (
                              <div
                                className={`${
                                  isMonthly
                                    ? 'mt-0.5 px-1 py-0.2 text-[7.5px] max-w-[50px]'
                                    : 'mt-1 px-1.5 py-0.5 text-[9px] max-w-[110px]'
                                } rounded font-bold bg-amber-400 text-[#111111] truncate mx-auto shadow-2xs inline-flex items-center justify-center gap-1`}
                                title={`Important Day: ${importantName}`}
                              >
                                {!isMonthly && <Bookmark className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />}
                                <span className="truncate">{importantName}</span>
                              </div>
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEmployees.map((emp) => (
                      <tr
                        key={emp.id}
                        className="group hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td
                          className={`${
                            isMonthly ? 'py-1 px-3 min-w-[210px] max-w-[260px]' : 'py-2.5 px-4'
                          } sticky left-0 bg-white dark:bg-[#18181A] group-hover:bg-slate-50 dark:group-hover:bg-[#202024] z-10 border-r border-b border-slate-200 dark:border-white/10 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)] transition-colors`}
                        >
                          <div
                            className={`${isMonthly ? 'text-[11px] leading-tight truncate' : ''} font-bold text-slate-900 dark:text-white`}
                            title={emp.name}
                          >
                            {emp.name}
                          </div>
                          <div className={`${isMonthly ? 'text-[9px] truncate' : 'text-[10px]'} text-slate-400 dark:text-gray-400 font-mono`}>
                            {emp.employeeNo}
                          </div>
                        </td>

                        {matrixDays.map((day) => {
                          const assignment = visibleSchedules.find(
                            (s) =>
                              (s.employeeId === emp.id ||
                                s.employeeId === emp.employeeNo ||
                                s.employeeCode === emp.employeeNo) &&
                              s.date === day.iso
                          );
                          const isSunday = day.dayName === 'Sun' || day.dayName === 'Sunday';
                          const hasHoliday = !!holidays[day.iso];
                          const noteBadge = assignment
                            ? getScheduleNoteBadge(assignment.note)
                            : null;

                          return (
                            <td
                              key={day.iso}
                              onClick={() => {
                                if (assignment && isOffShiftCode(assignment.shiftCode, shifts)) {
                                  if (!canManageAgent) {
                                    setSelectedAssignmentForView(assignment);
                                    return;
                                  }
                                  showToast(
                                    `Employee is off duty (${assignment.shiftCode}). Off days cannot be assigned an Agent.`,
                                    'warning'
                                  );
                                  return;
                                }
                                if (!assignment && (isSunday || hasHoliday)) {
                                  showToast(
                                    hasHoliday
                                      ? `Holiday (${holidays[day.iso]}) is automatically a Weekly Day Off.`
                                      : 'Sundays are automatically Weekly Day Off.',
                                    'warning'
                                  );
                                  return;
                                }
                                if (assignment) {
                                  handleOpenAssignment(assignment);
                                } else if (canManageAgent) {
                                  showToast(
                                    `${emp.name} has no shift scheduled on ${formatDateDMY(day.iso)}. Please assign a shift on the Schedule page first.`,
                                    'info'
                                  );
                                }
                              }}
                              className={`relative ${
                                isMonthly ? 'p-[1.5px]' : 'py-2 px-2'
                              } text-center align-middle border-b border-slate-100 dark:border-white/5 cursor-pointer hover:bg-slate-100/60 dark:hover:bg-white/[0.05] transition-colors ${
                                day.isToday
                                  ? 'bg-orange-50/20 dark:bg-amber-500/5'
                                  : hasHoliday
                                  ? 'bg-rose-50/35 dark:bg-rose-950/25'
                                  : importantDays[day.iso]
                                  ? 'bg-amber-50/25 dark:bg-amber-500/[0.04]'
                                  : isSunday
                                  ? 'bg-rose-50/25 dark:bg-rose-950/15'
                                  : ''
                              }`}
                            >
                              {noteBadge && (
                                <span
                                  className={`absolute ${
                                    isMonthly ? 'top-1 right-1 w-1.5 h-1.5' : 'top-1 right-1 w-2.5 h-2.5'
                                  } rounded-full z-[1] ${noteBadge.dotClass}`}
                                  title={noteBadge.cleanText}
                                  aria-label={noteBadge.cleanText}
                                />
                              )}

                              {assignment ? (
                                isOffShiftCode(assignment.shiftCode, shifts) ? (
                                  isMonthly ? (
                                    <div
                                      title={assignment.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : assignment.shiftCode}
                                      className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center font-black uppercase transition-all ${
                                        getShiftBadgeStyle(assignment.shiftCode).card
                                      }`}
                                    >
                                      <div className="font-mono font-black text-[8.5px] tracking-tighter leading-none whitespace-nowrap truncate">
                                        {assignment.shiftCode === 'OFF' ? 'DAY OFF' : assignment.shiftCode}
                                      </div>
                                    </div>
                                  ) : (
                                    <div
                                      className={`py-2 px-1.5 rounded-xl border-0 flex flex-col items-center justify-center text-center font-black text-[10px] tracking-wider uppercase transition-all ${
                                        getShiftBadgeStyle(assignment.shiftCode).card
                                      }`}
                                    >
                                      <div className="font-mono font-black text-[9px] text-center w-full leading-tight">
                                        {assignment.shiftCode === 'OFF'
                                          ? 'WEEKLY DAY OFF'
                                          : assignment.shiftCode}
                                      </div>
                                    </div>
                                  )
                                ) : assignment.agent ? (
                                  isMonthly ? (
                                    <div
                                      title={`${assignment.agent} • Shift: ${assignment.shiftCode}${assignment.jobdeskCode ? ` • Jobdesk: ${assignment.jobdeskCode}` : ''}`}
                                      className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center transition-all shadow-2xs ${
                                        getAgentPillStyle(assignment.agent).bg
                                      }`}
                                    >
                                      <span className="font-mono font-black text-[8.5px] tracking-tight leading-none whitespace-nowrap truncate">
                                        {assignment.agent}
                                      </span>
                                    </div>
                                  ) : (
                                    <div
                                      className={`min-h-[48px] py-1.5 px-2 rounded-xl border-0 flex flex-col items-center justify-center text-center transition-all shadow-2xs ${
                                        getAgentPillStyle(assignment.agent).bg
                                      }`}
                                    >
                                      <div className="font-mono font-black text-xs tracking-tight leading-tight inline-flex items-center justify-center gap-1.5 max-w-full">
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                            getAgentPillStyle(assignment.agent).dot
                                          }`}
                                        />
                                        <span className="truncate">{assignment.agent}</span>
                                      </div>
                                      <div className="mt-1 flex items-center justify-center gap-1.5 text-[9px] font-medium text-white/90 leading-tight max-w-full">
                                        <span className="font-mono font-semibold whitespace-nowrap">
                                          {assignment.shiftCode}
                                        </span>
                                        <span aria-hidden="true" className="opacity-75">·</span>
                                        <span className="truncate">{assignment.location || 'Badung'}</span>
                                      </div>
                                    </div>
                                  )
                                ) : assignment.jobdeskCode ? (
                                  isMonthly ? (
                                    <div
                                      className="h-8 w-full px-1 rounded-[5px] border border-dashed border-slate-300/75 dark:border-white/15 bg-slate-50/55 dark:bg-white/[0.02] text-slate-500 dark:text-slate-400 opacity-65 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center text-center transition-all"
                                      title={`${assignment.shiftCode} - ${assignment.jobdeskCode}. Click to assign Agent`}
                                    >
                                      <span className="font-mono font-black text-[8.5px] uppercase tracking-tight leading-none whitespace-nowrap truncate">
                                        {assignment.jobdeskCode}
                                      </span>
                                    </div>
                                  ) : (
                                    <div
                                      className="min-h-[48px] py-1.5 px-1.5 rounded-xl border border-dashed border-slate-300/75 dark:border-white/15 bg-slate-50/55 dark:bg-white/[0.02] text-slate-500 dark:text-slate-400 opacity-65 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 flex flex-col items-center justify-center text-center transition-all"
                                      title={`${assignment.shiftCode} - ${assignment.jobdeskCode}. Click to assign Agent`}
                                    >
                                      <div className="font-mono font-black text-[10px] uppercase tracking-tight whitespace-nowrap">
                                        {assignment.shiftCode} - {assignment.jobdeskCode}
                                      </div>
                                      <div className="mt-1 px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300 text-[9px] font-bold flex items-center gap-1">
                                        <Plus className="w-2.5 h-2.5" />
                                        <span>Assign Agent</span>
                                      </div>
                                    </div>
                                  )
                                ) : isMonthly ? (
                                  <div
                                    className="h-8 w-full flex items-center justify-center"
                                    title="No Jobdesk assigned"
                                  >
                                    <span className="w-4 h-4 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-indigo-600 hover:text-white text-slate-500 dark:text-gray-400 font-extrabold text-[10px] flex items-center justify-center transition-all">
                                      +
                                    </span>
                                  </div>
                                ) : (
                                  <div
                                    className="w-6 h-6 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-indigo-600 hover:text-white text-slate-500 dark:text-gray-400 font-extrabold text-xs flex items-center justify-center mx-auto transition-all"
                                    title="No Jobdesk assigned"
                                  >
                                    +
                                  </div>
                                )
                              ) : isSunday || hasHoliday ? (
                                isMonthly ? (
                                  <div
                                    className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center font-black uppercase transition-all opacity-90 ${
                                      getShiftBadgeStyle('OFF').card
                                    }`}
                                    title={
                                      hasHoliday
                                        ? `Public Holiday: ${holidays[day.iso]}`
                                        : 'Sunday — automatic Weekly Day Off'
                                    }
                                  >
                                    <div className="font-mono font-black text-[8.5px] tracking-tighter leading-none whitespace-nowrap">
                                      DAY OFF
                                    </div>
                                  </div>
                                ) : (
                                  <div
                                    className={`py-2 px-1.5 rounded-xl border-0 flex flex-col items-center justify-center text-center font-black text-[10px] tracking-wider uppercase transition-all opacity-90 ${
                                      getShiftBadgeStyle('OFF').card
                                    }`}
                                    title={
                                      hasHoliday
                                        ? `Public Holiday: ${holidays[day.iso]}`
                                        : 'Sunday — automatic Weekly Day Off'
                                    }
                                  >
                                    <div className="font-mono font-black text-[9px] text-center w-full leading-tight">WEEKLY DAY OFF</div>
                                  </div>
                                )
                              ) : isMonthly ? (
                                <div
                                  className="h-8 w-full flex items-center justify-center"
                                  title="No shift scheduled"
                                >
                                  <span className="w-4 h-4 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-indigo-600 hover:text-white text-slate-500 dark:text-gray-400 font-extrabold text-[10px] flex items-center justify-center transition-all">
                                    +
                                  </span>
                                </div>
                              ) : (
                                <div
                                  className="w-6 h-6 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-indigo-600 hover:text-white text-slate-500 dark:text-gray-400 font-extrabold text-xs flex items-center justify-center mx-auto transition-all"
                                  title="No shift scheduled"
                                >
                                  +
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
              );
            })()}
          </div>
        );
      })()}

      {/* Read-only Date Marker Note Modal */}
      <DateMarkerModal
        marker={viewingDateMarker}
        onClose={() => setViewingDateMarker(null)}
      />

      {/* Modal: Edit Agent (Admin / SPV — Shift & Jobdesk view-only) */}
      <Modal
        isOpen={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title="Agent Allocation"
        size="md"
      >
        {editingItem && (
          <form onSubmit={handleSaveAssignment} className="space-y-4">
            {/* Employee, Shift & Jobdesk Snapshot (View-Only) */}
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">
                    {editingItem.employeeName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                    {editingItem.employeeCode} &bull; {formatDateDMY(editingItem.date)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap justify-end">
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black font-mono shadow-2xs ${
                      getShiftBadgeStyle(editingItem.shiftCode).card
                    }`}
                  >
                    SHIFT: {editingItem.shiftCode}
                  </span>
                  {editingItem.jobdeskCode && (
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-black font-mono shadow-2xs ${
                        getJobdeskBadgeStyle(editingItem.jobdeskCode).badge
                      }`}
                    >
                      {editingItem.jobdeskCode}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/80 dark:border-white/10">
                <div className="text-slate-700 dark:text-gray-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-[#F9C900]" />
                  <span>Working Hours:</span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {getShiftHours(editingItem.shiftCode)}
                  </strong>
                </div>
                <div className="text-slate-700 dark:text-gray-300 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  <strong className="text-slate-900 dark:text-white">
                    {editingItem.location || 'Badung'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Agent Selection + Quick Chips */}
            <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02] space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-gray-300 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#F9C900]" />
                  <span>Select Agent</span>
                </label>
                {formAgent && (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono inline-flex items-center gap-1.5 ${
                      getAgentPillStyle(formAgent).bg
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        getAgentPillStyle(formAgent).dot
                      }`}
                    />
                    <span>{formAgent}</span>
                  </span>
                )}
              </div>

              {isEditingCt1 && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50 text-amber-900 dark:text-amber-200 text-[11px] font-semibold">
                  Operational rule: Jobdesk <strong>CT1</strong> cannot be assigned an Agent.
                </div>
              )}

              <select
                value={isEditingCt1 ? '' : formAgent}
                onChange={(e) => setFormAgent(e.target.value)}
                disabled={isEditingCt1}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-[#F9C900] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <option value="">
                  {isEditingCt1 ? '-- CT1 cannot be assigned an Agent --' : '-- No Agent (Clear) --'}
                </option>
                {customAgents.map((ag) => (
                  <option key={ag} value={ag}>
                    {ag}
                  </option>
                ))}
              </select>

              {/* Quick Select Chips */}
              {!isEditingCt1 && customAgents.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {customAgents.map((ag) => {
                    const isSelected = formAgent === ag;
                    const pill = getAgentPillStyle(ag);
                    return (
                      <button
                        key={ag}
                        type="button"
                        onClick={() => setFormAgent(isSelected ? '' : ag)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                          pill.bg
                        } ${
                          isSelected
                            ? 'ring-2 ring-[#F9C900] scale-[1.02]'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${pill.dot}`} />
                        <span>{ag}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Catatan / Note (Sinkron dengan Schedule & Jobdesk) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <StickyNote className="w-3.5 h-3.5 text-amber-500" />
                  <span>Roster Notes</span>
                </span>
                <span className="text-[10px] text-slate-400 font-normal">Synced with Schedule &amp; Jobdesk</span>
              </label>
              <textarea
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                rows={2}
                placeholder="Special task notes, shift instructions, handover..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs text-slate-800 dark:text-white focus:outline-none focus:border-[#F9C900] resize-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              {editingItem.agent ? (
                <button
                  type="button"
                  onClick={handleClearAgentOnly}
                  className="px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                >
                  Clear Agent
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
                >Cancel</button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-black shadow-sm cursor-pointer"
                >Save Changes</button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Read-Only Detail (Employee) */}
      <Modal
        isOpen={Boolean(selectedAssignmentForView)}
        onClose={() => setSelectedAssignmentForView(null)}
        title="Agent Assignment Details"
        size="md"
      >
        {selectedAssignmentForView && (() => {
          const isOff = isOffShiftCode(selectedAssignmentForView.shiftCode, shifts);
          return (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {selectedAssignmentForView.employeeName}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                    {selectedAssignmentForView.employeeCode} &bull; {formatDateDMY(selectedAssignmentForView.date)}
                  </p>
                </div>
                {!isOff && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-white/10 border border-slate-200 dark:border-white/10 text-[11px] font-bold text-slate-700 dark:text-gray-200">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    <span>{selectedAssignmentForView.location || 'Badung'}</span>
                  </span>
                )}
              </div>

              <div className="overflow-x-auto border border-slate-200/80 dark:border-white/10 rounded-xl bg-white dark:bg-[#18181A]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#F8FAFC] dark:bg-[#202023] text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10">
                    <tr>
                      <th className="py-2 px-3 whitespace-nowrap">Shift</th>
                      <th className="py-2 px-3 whitespace-nowrap">Jobdesk</th>
                      <th className="py-2 px-3 whitespace-nowrap">Agent</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={`inline-flex w-fit items-center px-2 py-0.5 rounded-md text-[10px] font-bold font-mono ${
                              getShiftBadgeStyle(selectedAssignmentForView.shiftCode).badge
                            }`}
                          >
                            {selectedAssignmentForView.shiftCode}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                            {getShiftHours(selectedAssignmentForView.shiftCode)}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {!isOff && selectedAssignmentForView.jobdeskCode ? (
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${
                              getJobdeskBadgeStyle(selectedAssignmentForView.jobdeskCode).badge
                            }`}
                          >
                            {selectedAssignmentForView.jobdeskCode}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {!isOff && selectedAssignmentForView.agent ? (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono inline-flex items-center gap-1.5 ${
                              getAgentPillStyle(selectedAssignmentForView.agent).bg
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                getAgentPillStyle(selectedAssignmentForView.agent).dot
                              }`}
                            />
                            <span>{selectedAssignmentForView.agent}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {selectedAssignmentForView.note && (
                <div className="pt-2 border-t border-slate-200 dark:border-white/10">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-gray-300 flex items-center gap-1 mb-1">
                    <StickyNote className="w-3 h-3 text-amber-500" />
                    <span>Notes:</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-black/20 p-2.5 rounded-xl border border-slate-200/80 dark:border-white/10">
                    {selectedAssignmentForView.note}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-gray-400">
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" />
                <span>View-only mode (Employee)</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssignmentForView(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
              >Close</button>
            </div>
          </div>
          );
        })()}
      </Modal>

      {/* Modal: Add Agent Code (Admin / SPV) */}
      <Modal
        isOpen={isAddAgentModalOpen}
        onClose={() => setIsAddAgentModalOpen(false)}
        title="Add Agent"
        size="sm"
      >
        <form onSubmit={handleSubmitAddAgentModal} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1.5">
              New Agent Name / Code
            </label>
            <input
              type="text"
              autoFocus
              value={newAgentModalInput}
              onChange={(e) => setNewAgentModalInput(e.target.value)}
              placeholder="e.g. Agent 5, Agent VIP, etc."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#202023] text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-[#F9C900]"
            />
          </div>

          {newAgentModalInput.trim() && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                Label Preview:
              </span>
              <span
                className={`px-3 py-1 rounded-full text-xs font-black font-mono inline-flex items-center gap-1.5 shadow-2xs ${
                  getAgentPillStyle(newAgentModalInput.trim()).bg
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    getAgentPillStyle(newAgentModalInput.trim()).dot
                  }`}
                />
                <span>{newAgentModalInput.trim()}</span>
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsAddAgentModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
            >Cancel</button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Agent</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
