import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';
import { DateMarkerModal, DateMarkerInfo } from '../components/common/DateMarkerModal';
import { JobdeskTaskListEditor } from '../components/common/JobdeskTaskListEditor';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import { EmployeeMultiSelectFilter, SelectedEmployeeChips } from '../components/common/EmployeeMultiSelectFilter';
import { getAvatarInitials, getEmployeeAvatarColor } from '../utils/avatarColors';
import {
  Layers,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  MapPin,
  Clock,
  Filter,
  Download,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Plus,
  Trash2,
  Eye,
  Edit2,
  FileText,
  StickyNote,
  X,
  Bookmark
} from 'lucide-react';
import { ScheduleAssignment, WorkLocation } from '../types';
import {
  getShiftBadgeStyle,
  getJobdeskBadgeStyle,
  toCssSlug,
  parseJobdeskTaskDetails,
  serializeJobdeskTaskDetails,
  JobdeskTaskDetail,
  getAgentPillStyle,
  isOffShiftCode
} from '../utils/codeStyles';
import { CUSTOM_AGENTS_STORAGE_KEY, CUSTOM_AGENTS_UPDATED_EVENT, getStoredAgents, saveStoredAgents } from '../utils/agentStorage';
import { getStoredHolidays, getStoredImportantDays, HolidayRecord } from '../utils/holidayUtils';
import {
  parseLocalDate,
  formatLocalDateIso,
  getTodayIso,
  formatDateShortNoDayIndo,
  formatDateDMY
} from '../utils/dateUtils';
import { sortByEmployeeOrder, EmployeeSortMode } from '../utils/employeeSort';
import { getScheduleNoteBadge } from '../utils/scheduleNote';
import {
  getFridayCt1MuslimMaleConflicts,
  isFridayDate,
  isMorningOrMiddayShift
} from '../utils/scheduleRules';

export const JobdeskView: React.FC = () => {
  const { schedules, jobdesks, shifts, employees, currentUser, addSchedule, updateSchedule, deleteSchedule, updateJobdesk } =
    useAuth();
  const { showToast } = useToast();

  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [selectedJobdeskCode, setSelectedJobdeskCode] = useState<string | null>(null);
  const [expandedTaskIdx, setExpandedTaskIdx] = useState<number | null>(null);
  const [isEditingJobdeskMaster, setIsEditingJobdeskMaster] = useState(false);
  const [editJdName, setEditJdName] = useState('');
  const [editJdTasks, setEditJdTasks] = useState<JobdeskTaskDetail[]>([]);
  const [editJdStatus, setEditJdStatus] = useState<'active' | 'inactive'>('active');


  const formatDateDMY = (isoDate: string) => {
    if (!isoDate) return '';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  const [currentDateStr, setCurrentDateStr] = useState<string>(() => getTodayIso());
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState<EmployeeSortMode>('default');

  const toggleEmployeeSelection = (empId: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const clearEmployeeSelection = () => {
    setSelectedEmployeeIds([]);
  };

  // Hari Penting & Holiday note lookup (read-only indicator synced from Schedule)
  const [holidays, setHolidays] = useState<HolidayRecord>(() => getStoredHolidays());
  const [importantDays, setImportantDays] = useState<HolidayRecord>(() => getStoredImportantDays());
  const [viewingDateMarker, setViewingDateMarker] = useState<DateMarkerInfo | null>(null);
  useEffect(() => {
    const onUpdated = () => {
      setHolidays(getStoredHolidays());
      setImportantDays(getStoredImportantDays());
    };
    window.addEventListener('cms_holidays_updated', onUpdated);
    return () => window.removeEventListener('cms_holidays_updated', onUpdated);
  }, []);

  const handleDateHeaderClick = (dateStr: string) => {
    if (holidays[dateStr]) {
      setViewingDateMarker({ date: dateStr, kind: 'holiday', name: holidays[dateStr] });
    } else if (importantDays[dateStr]) {
      setViewingDateMarker({ date: dateStr, kind: 'important', name: importantDays[dateStr] });
    }
  };

  // Add / Assign Jobdesk Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formEmployeeId, setFormEmployeeId] = useState('');
  const [formDate, setFormDate] = useState(() => getTodayIso());
  const [formJobdeskCode, setFormJobdeskCode] = useState('CT1');
  const [formLocation, setFormLocation] = useState<WorkLocation>('Badung');
  const [formShiftCode, setFormShiftCode] = useState('Pagi 7');
  const [formAgent, setFormAgent] = useState<string>('');
  const [formNote, setFormNote] = useState('');
  const [selectedAssignmentForView, setSelectedAssignmentForView] = useState<ScheduleAssignment | null>(null);

  // Dynamic Agent Criteria Management (Synced via shared agentStorage)
  const [customAgents, setCustomAgents] = useState<string[]>(() => getStoredAgents());
  const [newAgentInput, setNewAgentInput] = useState<string>('');
  const [isManagingAgents, setIsManagingAgents] = useState<boolean>(false);

  useEffect(() => {
    const syncAgents = () => setCustomAgents(getStoredAgents());
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === CUSTOM_AGENTS_STORAGE_KEY) {
        syncAgents();
      }
    };
    window.addEventListener(CUSTOM_AGENTS_UPDATED_EVENT, syncAgents);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CUSTOM_AGENTS_UPDATED_EVENT, syncAgents);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const saveAgents = (agents: string[]) => {
    setCustomAgents(agents);
    saveStoredAgents(agents);
  };

  const handleAddAgent = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!customAgents.includes(trimmed)) {
      const next = [...customAgents, trimmed];
      saveAgents(next);
      setFormAgent(trimmed);
      showToast(`Agent "${trimmed}" berhasil ditambahkan.`, 'success');
    }
    setNewAgentInput('');
  };

  const handleDeleteAgent = (name: string) => {
    const next = customAgents.filter((a) => a !== name);
    saveAgents(next);
    if (formAgent === name) {
      setFormAgent('');
    }
    showToast(`Agent "${name}" berhasil dihapus dari opsi.`, 'info');
  };

  const canManageJobdesk = currentUser?.role === 'Admin' || currentUser?.role === 'SPV';

  const getShiftHours = (shiftCode: string) => {
    const sh = shifts.find((s) => s.code === shiftCode);
    if (!sh) return '-';
    if (sh.isOff) return 'Off Day';
    return `${sh.startTime} - ${sh.endTime}${sh.endDayOffset > 0 ? ' (+1)' : ''}`;
  };

  // Selected employee's scheduled shift on selected date
  const selectedEmployeeSchedule = useMemo(() => {
    return schedules.find((s) => s.employeeId === formEmployeeId && s.date === formDate);
  }, [schedules, formEmployeeId, formDate]);

  // Workload peers on the same shift & date (for workload balancing)
  const workloadPeers = useMemo(() => {
    const shiftCodeToMatch = selectedEmployeeSchedule?.shiftCode || formShiftCode;
    return schedules.filter(
      (s) => s.date === formDate && s.shiftCode === shiftCodeToMatch && s.shiftCode !== 'OFF'
    );
  }, [schedules, formDate, selectedEmployeeSchedule, formShiftCode]);

  useEffect(() => {
    if (!isAddModalOpen) return;
    if (selectedEmployeeSchedule) {
      if (selectedEmployeeSchedule.shiftCode && selectedEmployeeSchedule.shiftCode !== 'OFF') {
        setFormShiftCode(selectedEmployeeSchedule.shiftCode);
      }
      if (selectedEmployeeSchedule.location) {
        setFormLocation(selectedEmployeeSchedule.location as WorkLocation);
      }
      setFormNote(selectedEmployeeSchedule.note || '');
      if (selectedEmployeeSchedule.jobdeskCode) {
        setFormJobdeskCode(selectedEmployeeSchedule.jobdeskCode);
      }
    } else {
      setFormNote('');
    }
  }, [isAddModalOpen, selectedEmployeeSchedule]);

  const currentAnchorDate = useMemo(() => parseLocalDate(currentDateStr), [currentDateStr]);

  // Weekly days generator
  const weeklyDays = useMemo(() => {
    const start = new Date(currentAnchorDate);
    const dayOfWeek = start.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    start.setDate(start.getDate() + diffToMonday);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const iso = formatLocalDateIso(d);
      const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
      days.push({
        iso,
        dayName: dayNames[d.getDay()],
        dayNumber: d.getDate(),
        monthName: d.toLocaleString('id-ID', { month: 'short' }),
        isToday: iso === getTodayIso()
      });
    }
    return days;
  }, [currentAnchorDate]);

  // Monthly days generator
  const monthlyDays = useMemo(() => {
    const year = currentAnchorDate.getFullYear();
    const month = currentAnchorDate.getMonth();
    const totalDays = new Date(year, month + 1, 0).getDate();

    const days = [];
    for (let i = 1; i <= totalDays; i++) {
      const d = new Date(year, month, i);
      const iso = formatLocalDateIso(d);
      days.push({
        iso,
        dayNumber: i,
        dayName: ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][d.getDay()],
        monthName: d.toLocaleString('id-ID', { month: 'short' }),
        isToday: iso === getTodayIso()
      });
    }
    return days;
  }, [currentAnchorDate]);

  // Active employees only (inactive employees & their data are hidden on Jobdesk)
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

  // Schedules visible to current user (Employee only sees Published, inactive employees hidden)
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

  // PRD 6.1: Jobdesk Cards with counts & shift breakdown (dynamic from master jobdesks)
  const jobdeskCards = useMemo(() => {
    const activeMasterJobdesks = jobdesks.filter((j) => j.status === 'active' || !j.status);
    const targetJobdesks = activeMasterJobdesks.length > 0 ? activeMasterJobdesks : jobdesks;
    return targetJobdesks.map((master) => {
      const code = master.code;
      const activeAssignments = visibleSchedules.filter((s) => {
        if (s.jobdeskCode !== code) return false;
        if (viewMode === 'daily') return s.date === currentDateStr;
        if (viewMode === 'weekly') return weeklyDays.some((d) => d.iso === s.date);
        return monthlyDays.some((d) => d.iso === s.date);
      });

      // Shift breakdown
      const shiftBreakdown: Record<string, number> = {};
      activeAssignments.forEach((a) => {
        shiftBreakdown[a.shiftCode] = (shiftBreakdown[a.shiftCode] || 0) + 1;
      });

      return {
        id: master.id,
        code,
        name: master.name || code,
        description: master.description || '',
        color: master.color || '#0284C7',
        textColor: master.textColor,
        status: master.status || 'active',
        totalRoster: activeAssignments.length,
        shiftBreakdown,
        items: activeAssignments
      };
    });
  }, [jobdesks, visibleSchedules, viewMode, currentDateStr, weeklyDays, monthlyDays]);

  const selectedJobdeskDetail = useMemo(() => {
    if (!selectedJobdeskCode) return null;
    return jobdeskCards.find((c) => c.code === selectedJobdeskCode) || null;
  }, [jobdeskCards, selectedJobdeskCode]);

  const handleOpenJobdeskDetail = (code: string) => {
    setSelectedJobdeskCode(code);
    setExpandedTaskIdx(null);
    setIsEditingJobdeskMaster(false);
  };

  const handleStartEditJobdeskMaster = () => {
    if (!selectedJobdeskDetail) return;
    setEditJdName(selectedJobdeskDetail.name);
    const parsedTasks = parseJobdeskTaskDetails(selectedJobdeskDetail.description);
    setEditJdTasks(parsedTasks.length > 0 ? parsedTasks : [{ title: '', detail: '' }]);
    setEditJdStatus(selectedJobdeskDetail.status === 'inactive' ? 'inactive' : 'active');
    setIsEditingJobdeskMaster(true);
  };

  const handleSaveJobdeskMasterFromView = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJobdeskDetail) return;
    const serialized = serializeJobdeskTaskDetails(editJdTasks);
    if (!serialized) {
      showToast('Tambahkan minimal 1 task list untuk kode jobdesk ini.', 'error');
      return;
    }
    updateJobdesk(selectedJobdeskDetail.id, {
      name: editJdName.trim() || selectedJobdeskDetail.name,
      description: serialized,
      status: editJdStatus
    });
    showToast(`Master Jobdesk ${selectedJobdeskDetail.code} berhasil diperbarui.`, 'success');
    setIsEditingJobdeskMaster(false);
  };

  // Filtered employees (active employees only, multi-select employee filter, sorted by custom CTSO order or alphabetical)
  const filteredEmployees = useMemo(() => {
    const list =
      selectedEmployeeIds.length > 0
        ? activeEmployees.filter((emp) => selectedEmployeeIds.includes(emp.id))
        : activeEmployees;
    return sortByEmployeeOrder(list, (emp) => emp.name, sortMode);
  }, [activeEmployees, selectedEmployeeIds, sortMode]);

  // Date Navigation
  const handleNavigateDate = (direction: 'prev' | 'next') => {
    const cur = new Date(currentAnchorDate);
    if (viewMode === 'daily') {
      cur.setDate(cur.getDate() + (direction === 'next' ? 1 : -1));
    } else if (viewMode === 'weekly') {
      cur.setDate(cur.getDate() + (direction === 'next' ? 7 : -7));
    } else {
      cur.setMonth(cur.getMonth() + (direction === 'next' ? 1 : -1));
    }
    setCurrentDateStr(formatLocalDateIso(cur));
  };

  // Export Jobdesk Matrix (PRD 12.3)
  const handleExport = () => {
    const headers = ['Tanggal', 'Employee ID', 'Nama Karyawan', 'Kode Jobdesk', 'Agent', 'Shift', 'Lokasi'];
    const rows = visibleSchedules
      .filter((s) => s.jobdeskCode || s.agent)
      .map((s) => [s.date, s.employeeCode, `"${s.employeeName}"`, s.jobdeskCode || '-', s.agent || '-', s.shiftCode, s.location || '-']);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CTSO_Jobdesk_Matrix_${currentDateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Data pembagian Jobdesk berhasil diekspor.', 'success');
  };

  // Open Add / Assign Jobdesk Modal
  const handleOpenAddJobdesk = (
    preselectedJobdesk?: string,
    preselectedDate?: string,
    preselectedEmployeeId?: string,
    preselectedShiftCode?: string
  ) => {
    if (!canManageJobdesk) {
      showToast('Hanya Admin dan SPV yang dapat mengalokasikan jobdesk.', 'warning');
      return;
    }
    const empId = preselectedEmployeeId || employees[0]?.id || '';
    const dateStr = preselectedDate || currentDateStr;
    const existingSched = schedules.find((s) => s.employeeId === empId && s.date === dateStr);

    setFormEmployeeId(empId);
    setFormDate(dateStr);
    setFormJobdeskCode(preselectedJobdesk || 'CT1');
    setFormLocation((existingSched?.location as WorkLocation) || 'Badung');
    setFormAgent(existingSched?.agent || '');
    setFormNote(existingSched?.note || '');
    if (existingSched?.shiftCode && existingSched.shiftCode !== 'OFF') {
      setFormShiftCode(existingSched.shiftCode);
    } else if (preselectedShiftCode && preselectedShiftCode !== 'OFF') {
      setFormShiftCode(preselectedShiftCode);
    } else {
      setFormShiftCode('Pagi 7');
    }
    setIsAddModalOpen(true);
  };

  const handleSaveJobdesk = (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((e) => e.id === formEmployeeId);
    if (!emp) {
      showToast('Pilih karyawan yang valid.', 'error');
      return;
    }

    const assignedCode = formJobdeskCode === 'NONE' ? undefined : formJobdeskCode;
    const existing = schedules.find((s) => s.employeeId === formEmployeeId && s.date === formDate);

    if (!existing) {
      showToast(
        `Karyawan ${emp.name} belum memiliki jadwal shift pada ${formDate}. Tetapkan shift di halaman Schedule terlebih dahulu.`,
        'warning'
      );
      return;
    }

    if (isOffShiftCode(existing.shiftCode, shifts) && assignedCode) {
      showToast(
        `Karyawan ${emp.name} berstatus libur (${existing.shiftCode}) pada ${formDate}. Ubah shift di halaman Schedule terlebih dahulu sebelum menetapkan jobdesk.`,
        'warning'
      );
      return;
    }

    const res = updateSchedule(existing.id, {
      jobdeskCode: assignedCode,
      note: formNote.trim() || undefined
    });
    if (!res.success) {
      showToast(res.error || 'Gagal mengalokasikan jobdesk.', 'error');
      return;
    }

    if (
      assignedCode?.toUpperCase() === 'CT1' &&
      isFridayDate(formDate) &&
      isMorningOrMiddayShift(existing.shiftCode, shifts)
    ) {
      const simulated = schedules.map((s) =>
        s.id === existing.id ? { ...s, jobdeskCode: assignedCode } : s
      );
      const conflicts = getFridayCt1MuslimMaleConflicts(
        simulated,
        activeEmployees,
        shifts,
        new Set([formDate])
      );
      if (conflicts.length > 0) {
        const names = conflicts[0].entries
          .map((item) => `${item.emp.name} (${item.schedule.shiftCode})`)
          .join(', ');
        showToast(
          `Alokasi jobdesk CT1 disimpan. Peringatan Hari Jumat: terdapat ${conflicts[0].entries.length} CTSO Muslim laki-laki pada CT1 shift Pagi/Siang (${names}).`,
          'warning'
        );
        setIsAddModalOpen(false);
        return;
      }
    }

    showToast(
      assignedCode
        ? `Alokasi jobdesk ${assignedCode} berhasil disimpan untuk ${emp.name}.`
        : `Jobdesk berhasil dikosongkan untuk ${emp.name}.`,
      'success'
    );

    setIsAddModalOpen(false);
  };

  const handleDeleteJobdesk = (scheduleId: string) => {
    const res = updateSchedule(scheduleId, {
      jobdeskCode: undefined
    });
    if (res.success) {
      showToast('Alokasi jobdesk berhasil dihapus (personel dipindahkan ke belum ditugaskan).', 'success');
      setIsAddModalOpen(false);
    } else {
      showToast(res.error || 'Gagal menghapus alokasi jobdesk.', 'error');
    }
  };

  const handleDeleteSchedule = (scheduleId: string) => {
    if (!canManageJobdesk) {
      showToast('Akses ditolak: Hanya Admin/SPV yang dapat menghapus roster.', 'error');
      return;
    }
    const success = deleteSchedule(scheduleId);
    if (success) {
      showToast('Block event jadwal berhasil dihapus dari sistem.', 'info');
      setIsAddModalOpen(false);
    } else {
      showToast('Gagal menghapus jadwal.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-[#0F172A] dark:text-white tracking-tight">
              Jobdesk Allocation
            </h1>
          </div>
          <p className="text-xs text-[#64748B] dark:text-gray-400 mt-1">
            Personnel task allocation view across Incident Dispatch (CT1), Surveillance & SLA (CT2), and Field Escalation (CT4).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageJobdesk && (
            <button
              type="button"
              onClick={() => handleOpenAddJobdesk()}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#111111]" aria-hidden="true" />
              <span>Add Jobdesk</span>
            </button>
          )}
          {canManageJobdesk && (
            <button
              type="button"
              onClick={handleExport}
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
        <div className="flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs font-bold" role="group" aria-label="Mode tampilan jobdesk">
          <button
            type="button"
            aria-pressed={viewMode === 'daily'}
            onClick={() => setViewMode('daily')}
            className={`px-4 py-1.5 rounded-lg transition-all ${
              viewMode === 'daily'
                ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Daily
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'weekly'}
            onClick={() => setViewMode('weekly')}
            className={`px-4 py-1.5 rounded-lg transition-all ${
              viewMode === 'weekly'
                ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            Weekly
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'monthly'}
            onClick={() => setViewMode('monthly')}
            className={`px-4 py-1.5 rounded-lg transition-all ${
              viewMode === 'monthly'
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
            aria-label="Periode sebelumnya"
            onClick={() => handleNavigateDate('prev')}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-slate-600 dark:text-gray-300"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          {viewMode === 'daily' ? (
            <ModernDatePicker
              value={currentDateStr}
              onChange={(d) => setCurrentDateStr(d)}
              compact
            />
          ) : viewMode === 'weekly' ? (
            <ModernDatePicker
              value={currentDateStr}
              onChange={(d) => setCurrentDateStr(d)}
              compact
              displayText={`${formatDateShortNoDayIndo(weeklyDays[0]?.iso)} – ${formatDateShortNoDayIndo(weeklyDays[6]?.iso)}`}
            />
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202020] text-xs font-bold text-[#202020] dark:text-white shadow-2xs">
              <div className="w-6 h-6 rounded-lg bg-[#FFE160]/25 text-[#202020] dark:text-[#FFD416] flex items-center justify-center shrink-0">
                <CalendarIcon className="w-3.5 h-3.5 text-[#202020] dark:text-[#FFD416]" aria-hidden="true" />
              </div>
              <span className="whitespace-nowrap">
                {currentAnchorDate.toLocaleString('id-ID', { month: 'long', year: 'numeric' })}
              </span>
            </div>
          )}

          <button
            type="button"
            aria-label="Periode berikutnya"
            onClick={() => handleNavigateDate('next')}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-slate-600 dark:text-gray-300"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setCurrentDateStr(getTodayIso())}
            className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5"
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
            showNickname={false}
          />

          <select
            aria-label="Urutan Karyawan"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as EmployeeSortMode)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A]"
          >
            <option value="default">Urutan Default</option>
            <option value="az">Abjad (A → Z)</option>
            <option value="za">Abjad (Z → A)</option>
          </select>
        </div>
      </div>

      <SelectedEmployeeChips
        employees={activeEmployees}
        selectedIds={selectedEmployeeIds}
        onToggle={toggleEmployeeSelection}
        onClear={clearEmployeeSelection}
        showNickname={false}
      />

      {/* PRD 6.1: Dynamic Jobdesk Cards (shown separately for Weekly/Monthly views) */}
      {viewMode !== 'daily' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          {jobdeskCards.map((card) => (
            <div
              key={card.code}
              className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] transition-all hover:border-slate-300 dark:hover:border-white/20 hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  style={{
                    backgroundColor: card.color,
                    color: card.textColor || '#FFFFFF'
                  }}
                  className="text-xs font-black font-mono px-3 py-1 rounded-full shadow-2xs"
                >
                  {card.code}
                </span>

                <button
                  type="button"
                  onClick={() => handleOpenJobdeskDetail(card.code)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 hover:bg-slate-200/80 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 transition-colors shadow-2xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-500"
                  title={`Lihat keterangan tugas ${card.code}`}
                >
                  <Eye className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                  <span>View Jobdesk</span>
                </button>
              </div>

              <div className="mt-2.5">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                  {card.name}
                </h3>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Daily View Hari Penting Banner (visible to all employees, clickable to view note) */}
      {viewMode === 'daily' && importantDays[currentDateStr] && (
        <div
          onClick={() => handleDateHeaderClick(currentDateStr)}
          className="rounded-2xl px-4 py-2.5 border bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 flex items-center gap-2 text-xs cursor-pointer hover:opacity-95 transition-opacity"
        >
          <Bookmark className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span className="font-bold shrink-0">Hari Penting:</span>
          <span className="font-semibold truncate">{importantDays[currentDateStr]}</span>
        </div>
      )}

      {/* Friday CT1 Muslim Male Warning Banner */}
      {(() => {
        const activeDateSet = new Set(
          viewMode === 'daily'
            ? [currentDateStr]
            : viewMode === 'weekly'
            ? weeklyDays.map((d) => d.iso)
            : monthlyDays.map((d) => d.iso)
        );
        const conflicts = getFridayCt1MuslimMaleConflicts(
          visibleSchedules,
          activeEmployees,
          shifts,
          activeDateSet
        );
        if (conflicts.length === 0) return null;

        return (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-2xl p-3.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <div className="font-bold">
                Peringatan Hari Jumat (CT1): Terdeteksi ≥ 2 CTSO Muslim laki-laki pada shift Pagi/Siang
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-amber-800 dark:text-amber-300 mt-1">
                {conflicts.map((c) => (
                  <span key={c.date} className="inline-flex items-center gap-1">
                    <span aria-hidden="true">&bull;</span>
                    <span>
                      <strong>{formatDateDMY(c.date)}</strong>:{' '}
                      {c.entries.map((entry) => `${entry.emp.name} (${entry.schedule.shiftCode})`).join(', ')}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW 1: DAILY KANBAN (PRD Section 6.2) — Unified card sizing matching Agents page */}
      {viewMode === 'daily' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 lg:gap-5">
          {jobdeskCards.map((col) => {
            const getShiftRank = (code: string) => {
              const idx = shifts.findIndex((s) => s.code.toLowerCase() === (code || '').toLowerCase());
              if (idx >= 0) {
                const sh = shifts[idx];
                const startMin = sh.startTime && sh.startTime.includes(':')
                  ? parseInt(sh.startTime.split(':')[0], 10) * 60 + parseInt(sh.startTime.split(':')[1], 10)
                  : 9999;
                return startMin;
              }
              return 9999;
            };
            const baseItems = sortByEmployeeOrder(
              visibleSchedules.filter((s) => {
                if (s.date !== currentDateStr || s.jobdeskCode !== col.code) return false;
                if (selectedEmployeeIds.length === 0) return true;
                return filteredEmployees.some(
                  (emp) =>
                    s.employeeId === emp.id ||
                    s.employeeId === emp.employeeNo ||
                    s.employeeCode === emp.employeeNo
                );
              }),
              (s) => s.employeeName || '',
              sortMode
            );
            const dailyItems = [...baseItems].sort((a, b) => {
              // 1. Sort by Shift first (chronological start time)
              const shiftDiff = getShiftRank(a.shiftCode) - getShiftRank(b.shiftCode);
              if (shiftDiff !== 0) return shiftDiff;
              const shiftCodeDiff = (a.shiftCode || '').localeCompare(b.shiftCode || '', 'id', {
                numeric: true,
                sensitivity: 'base'
              });
              if (shiftCodeDiff !== 0) return shiftCodeDiff;

              // 2. Then sort by Agent (Agent 1, Agent 2, Agent 3...; assigned before empty)
              const agentA = (a.agent || '').trim();
              const agentB = (b.agent || '').trim();
              if (agentA && !agentB) return -1;
              if (!agentA && agentB) return 1;
              if (agentA && agentB) {
                const agentDiff = agentA.localeCompare(agentB, 'id', { numeric: true, sensitivity: 'base' });
                if (agentDiff !== 0) return agentDiff;
              }
              return 0;
            });

            return (
              <div
                key={col.code}
                className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col"
              >
                {/* Jobdesk Header */}
                <div className="p-4 border-b border-slate-100 dark:border-white/10 space-y-2 bg-slate-50/70 dark:bg-white/[0.02]">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      style={{
                        backgroundColor: col.color,
                        color: col.textColor || '#FFFFFF'
                      }}
                      className="text-xs font-black font-mono px-3 py-1 rounded-full shadow-2xs"
                    >
                      {col.code}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleOpenJobdeskDetail(col.code)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white hover:bg-slate-100 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/15 transition-colors shadow-2xs cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-500"
                      title={`Lihat keterangan tugas ${col.code}`}
                    >
                      <Eye className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                      <span>View Jobdesk</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white leading-snug truncate">
                      {col.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-white dark:bg-white/10 border border-slate-200 dark:border-white/15 text-[10px] font-bold font-mono text-slate-600 dark:text-slate-300 shrink-0">
                      {dailyItems.length} personel
                    </span>
                  </div>
                </div>

                {/* Staff List */}
                <div className="p-3 space-y-2 flex-1 min-h-[220px]">
                  {dailyItems.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 dark:text-gray-500 italic">
                      Tidak ada personel bertugas di {col.code} pada tanggal ini.
                    </div>
                  ) : (
                    dailyItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (canManageJobdesk) {
                            handleOpenAddJobdesk(item.jobdeskCode, item.date, item.employeeId);
                          } else {
                            setSelectedAssignmentForView(item);
                          }
                        }}
                        className={`w-full text-left p-3 rounded-xl border-0 hover:opacity-95 space-y-2 transition-all cursor-pointer ${
                          getJobdeskBadgeStyle(col.code).card
                        }`}
                        title={canManageJobdesk ? "Klik untuk ubah jobdesk" : "Klik untuk melihat detail & catatan"}
                      >
                        <div className="flex items-center justify-between gap-2">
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
                                <span className="text-xs font-extrabold text-white truncate">
                                  {item.employeeName}
                                </span>
                              </div>
                            );
                          })()}
                          <span className="text-[10px] font-mono text-white/85 shrink-0">
                            {item.employeeCode}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-white/25">
                          <span className="text-[10px] font-bold font-mono text-current opacity-95 shrink-0">
                            {item.shiftCode}
                          </span>

                          <div className="flex items-center gap-1 min-w-0">
                            {(() => {
                              const loc =
                                item.location ||
                                employees.find((e) => e.id === item.employeeId || e.employeeNo === item.employeeCode)?.defaultLocation ||
                                '-';
                              return (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono truncate text-white/95 font-semibold">
                                  <MapPin className="w-3 h-3 shrink-0 text-white/85" aria-hidden="true" />
                                  <span className="truncate">{loc}</span>
                                </span>
                              );
                            })()}
                            {(() => {
                              const noteBadge = getScheduleNoteBadge(item.note);
                              if (!noteBadge) return null;
                              return (
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${noteBadge.dotClass}`}
                                  title={noteBadge.cleanText}
                                  aria-label={noteBadge.cleanText}
                                />
                              );
                            })()}
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {canManageJobdesk && (
                  <div className="p-3 pt-2 mt-auto border-t border-slate-100 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => handleOpenAddJobdesk(col.code, currentDateStr)}
                      className="w-full py-2 border border-dashed border-slate-200 dark:border-white/10 hover:border-indigo-500 dark:hover:border-indigo-400 rounded-xl text-xs font-semibold text-slate-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center justify-center gap-1.5 transition-colors bg-white/40 dark:bg-white/[0.01] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Tambah Personel {col.code}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 2: WEEKLY TABLE (PRD Section 6.2) */}
      {viewMode === 'weekly' && (
        <div className="bg-white dark:bg-[#18181A] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-auto max-h-[calc(100vh-230px)] min-h-[360px]">
            <table className="w-full text-left border-separate border-spacing-0 text-xs">
              <thead className="text-slate-700 dark:text-gray-300 font-bold">
                <tr>
                  <th className="py-3 px-4 min-w-[200px] sticky left-0 top-0 bg-slate-50 dark:bg-[#1E1E22] z-30 border-r border-b border-slate-200 dark:border-white/10 text-slate-900 dark:text-white shadow-[2px_2px_6px_-2px_rgba(15,23,42,0.08)]">
                    Karyawan CTSO ({filteredEmployees.length})
                  </th>
                  {weeklyDays.map((d) => {
                    const isSunday = d.dayName === 'Min' || d.dayName === 'Minggu';
                    const holidayName = holidays[d.iso];
                    const importantName = !holidayName ? importantDays[d.iso] : undefined;
                    const hasNote = Boolean(holidayName || importantName);
                    return (
                      <th
                        key={d.iso}
                        onClick={() => {
                          if (hasNote) handleDateHeaderClick(d.iso);
                        }}
                        title={
                          holidayName
                            ? `Hari Besar: ${holidayName} (Klik untuk lihat note)`
                            : importantName
                            ? `Hari Penting: ${importantName} (Klik untuk lihat note)`
                            : `${d.dayNumber} ${d.monthName}`
                        }
                        className={`py-3 px-3 text-center min-w-[136px] sticky top-0 z-20 border-b border-slate-200 dark:border-white/10 transition-colors ${
                          hasNote ? 'cursor-pointer hover:opacity-95' : ''
                        } ${
                          d.isToday
                            ? 'bg-orange-50 dark:bg-[#2B2214] text-orange-800 dark:text-amber-400 border-x border-[#CBD5E1] dark:border-white/10'
                            : importantName
                            ? 'bg-amber-50 dark:bg-[#2E2510] text-amber-950 dark:text-amber-100 border-x border-amber-300/80 dark:border-amber-700/50'
                            : isSunday
                            ? 'bg-rose-50 dark:bg-[#2A161D] text-rose-700 dark:text-rose-400 border-x border-rose-200 dark:border-rose-900/40'
                            : 'bg-slate-50 dark:bg-[#1E1E22]'
                        }`}
                      >
                        <div className={`text-[10px] uppercase font-bold ${isSunday ? 'text-rose-600 dark:text-rose-400' : importantName ? 'text-amber-700 dark:text-amber-400 font-extrabold' : 'text-slate-400 dark:text-gray-400'}`}>
                          {d.dayName}
                        </div>
                        <div className={`text-sm font-extrabold font-mono ${isSunday ? 'text-rose-900 dark:text-rose-300' : importantName ? 'text-amber-900 dark:text-amber-200' : 'text-slate-900 dark:text-white'}`}>
                          {d.dayNumber} {d.monthName}
                        </div>
                        {importantName && (
                          <div
                            className="mt-1 px-1.5 py-0.5 rounded-md bg-amber-400 text-[#111111] font-extrabold text-[9px] uppercase tracking-wide truncate shadow-2xs inline-flex items-center justify-center gap-1 max-w-full"
                            title={`Hari Penting: ${importantName}`}
                          >
                            <Bookmark className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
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
                  <tr key={emp.id} className="group hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 px-4 sticky left-0 bg-white dark:bg-[#18181A] group-hover:bg-slate-50 dark:group-hover:bg-[#202024] z-10 border-r border-b border-slate-200 dark:border-white/10 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)] transition-colors">
                      {(() => {
                        const av = getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees);
                        return (
                          <div className="flex items-center gap-2.5">
                            <span
                              style={{ backgroundColor: av.bg, color: av.text }}
                              className="w-7 h-7 rounded-full text-[10px] font-black inline-flex items-center justify-center shrink-0"
                            >
                              {getAvatarInitials(emp.name, 'EM')}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white truncate">{emp.name}</div>
                              <div className="text-[10px] text-slate-400 dark:text-gray-400 font-mono">
                                {emp.employeeNo}
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </td>

                    {weeklyDays.map((day) => {
                      const assignment = visibleSchedules.find(
                        (s) =>
                          (s.employeeId === emp.id ||
                            s.employeeId === emp.employeeNo ||
                            s.employeeCode === emp.employeeNo) &&
                          s.date === day.iso
                      );
                      const isSunday = day.dayName === 'Min' || day.dayName === 'Minggu';

                      return (
                        <td
                          key={day.iso}
                          onClick={() => {
                            if (assignment && isOffShiftCode(assignment.shiftCode, shifts)) {
                              if (!canManageJobdesk) {
                                setSelectedAssignmentForView(assignment);
                                return;
                              }
                              showToast(`Karyawan sedang libur (${assignment.shiftCode}). Hari libur tidak dapat dialokasikan jobdesk.`, 'warning');
                              return;
                            }
                            if (!assignment && isSunday) {
                              showToast(
                                'Hari Minggu otomatis Weekly Day Off. Tetapkan shift kerja di Shift Schedule terlebih dahulu jika ada dinas.',
                                'warning'
                              );
                              return;
                            }
                            if (canManageJobdesk) {
                              handleOpenAddJobdesk(assignment?.jobdeskCode, day.iso, emp.id, assignment?.shiftCode);
                            } else if (assignment) {
                              setSelectedAssignmentForView(assignment);
                            }
                          }}
                          className={`relative py-2 px-2 text-center align-middle border-b border-slate-100 dark:border-white/5 cursor-pointer hover:bg-slate-100/60 dark:hover:bg-white/[0.05] transition-colors ${
                            day.isToday
                              ? 'bg-orange-50/20 dark:bg-amber-500/5'
                              : importantDays[day.iso]
                              ? 'bg-amber-50/35 dark:bg-amber-500/[0.04] border-x border-amber-200/40 dark:border-amber-800/30'
                              : isSunday
                              ? 'bg-rose-50/25 dark:bg-rose-950/15'
                              : ''
                          }`}
                        >
                          {assignment ? (
                            (() => {
                              const noteBadge = getScheduleNoteBadge(assignment.note);
                              return (
                                <>
                                  {noteBadge && (
                                    <span
                                      className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full z-[1] ${noteBadge.dotClass}`}
                                      title={noteBadge.cleanText}
                                      aria-label={noteBadge.cleanText}
                                    />
                                  )}
                                  {isOffShiftCode(assignment.shiftCode, shifts) ? (
                                    <div className={`py-1.5 px-1.5 rounded-xl border-0 font-black text-[9px] tracking-wider uppercase text-center ${getShiftBadgeStyle(assignment.shiftCode).card}`}>
                                      <div>{assignment.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : assignment.shiftCode}</div>
                                    </div>
                                  ) : assignment.jobdeskCode ? (
                                    <div
                                      className={`px-2.5 py-2 rounded-xl border-0 flex items-center justify-between gap-2 transition-all ${
                                        getJobdeskBadgeStyle(assignment.jobdeskCode).card
                                      }`}
                                    >
                                      <span className="font-mono font-black text-sm uppercase tracking-tight shrink-0 pl-0.5">
                                        {assignment.jobdeskCode}
                                      </span>
                                      <span className="text-[10px] font-bold font-mono text-current opacity-95 whitespace-nowrap leading-tight ml-auto">
                                        {assignment.shiftCode}
                                      </span>
                                    </div>
                                  ) : (
                                    <div
                                      className="py-2 px-2 rounded-xl border border-dashed border-slate-300/75 dark:border-white/15 bg-slate-50/55 dark:bg-white/[0.02] text-slate-500 dark:text-slate-400 opacity-65 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 flex flex-col items-center justify-center text-center transition-all"
                                      title={`Shift: ${assignment.shiftCode}. Klik untuk alokasi Jobdesk`}
                                    >
                                      <div className="font-mono font-black text-[10px] uppercase tracking-tight">
                                        {assignment.shiftCode}
                                      </div>
                                      <div className="mt-1 px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300 text-[9px] font-bold flex items-center gap-1">
                                        <Plus className="w-2.5 h-2.5" />
                                        <span>Isi Jobdesk</span>
                                      </div>
                                    </div>
                                  )}
                                </>
                              );
                            })()
                          ) : isSunday ? (
                            <div
                              className={`py-1.5 px-1.5 rounded-xl border-0 font-black text-[9px] tracking-wider uppercase text-center opacity-90 ${getShiftBadgeStyle('OFF').card}`}
                              title="Hari Minggu — Weekly Day Off otomatis"
                            >
                              <div>WEEKLY DAY OFF</div>
                            </div>
                          ) : (
                            <div
                              className="w-6 h-6 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-[#F9C900] hover:text-[#111111] text-slate-500 dark:text-gray-400 font-extrabold text-xs flex items-center justify-center mx-auto transition-all"
                              title="Tambah Jobdesk"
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
      )}

      {/* VIEW 3: MONTHLY TABLE (PRD Section 6.2) */}
      {viewMode === 'monthly' && (
        <div className="bg-white dark:bg-[#18181A] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-auto max-h-[calc(100vh-230px)] min-h-[360px]">
            <table className="w-full text-left border-separate border-spacing-0 text-xs">
              <thead className="text-slate-700 dark:text-gray-300 font-bold">
                <tr>
                  <th className="py-2 px-3 min-w-[148px] max-w-[168px] sticky left-0 top-0 bg-slate-50 dark:bg-[#1E1E22] z-30 border-r border-b border-slate-200 dark:border-white/10 text-slate-900 dark:text-white font-bold shadow-[2px_2px_6px_-2px_rgba(15,23,42,0.08)]">
                    Karyawan CTSO ({filteredEmployees.length})
                  </th>
                  {monthlyDays.map((d) => {
                    const isSunday = d.dayName === 'Min' || d.dayName === 'Minggu';
                    const holidayName = holidays[d.iso];
                    const importantName = !holidayName ? importantDays[d.iso] : undefined;
                    const hasNote = Boolean(holidayName || importantName);
                    return (
                      <th
                        key={d.iso}
                        onClick={() => {
                          if (hasNote) handleDateHeaderClick(d.iso);
                        }}
                        title={
                          holidayName
                            ? `${d.dayNumber} ${d.monthName} • Hari Besar: ${holidayName} (Klik untuk lihat note)`
                            : importantName
                            ? `${d.dayNumber} ${d.monthName} • Hari Penting: ${importantName} (Klik untuk lihat note)`
                            : `${d.dayNumber} ${d.monthName}`
                        }
                        className={`py-1.5 px-0.5 text-center min-w-[56px] sticky top-0 z-20 border-b border-slate-200 dark:border-white/10 transition-colors ${
                          hasNote ? 'cursor-pointer hover:opacity-95' : ''
                        } ${
                          d.isToday
                            ? 'bg-orange-50 dark:bg-[#2B2214] text-orange-800 dark:text-amber-400 border-x border-[#CBD5E1] dark:border-white/10'
                            : importantName
                            ? 'bg-amber-50 dark:bg-[#2E2510] text-amber-950 dark:text-amber-100 border-x border-amber-300/80 dark:border-amber-700/50'
                            : isSunday
                            ? 'bg-rose-50 dark:bg-[#2A161D] text-rose-700 dark:text-rose-400 border-x border-rose-200 dark:border-rose-900/40'
                            : 'bg-slate-50 dark:bg-[#1E1E22]'
                        }`}
                      >
                        <div className={`text-[8.5px] uppercase font-bold leading-none ${isSunday ? 'text-rose-600 dark:text-rose-400 font-extrabold' : importantName ? 'text-amber-700 dark:text-amber-400 font-extrabold' : 'text-slate-400 dark:text-gray-400'}`}>
                          {d.dayName}
                        </div>
                        <div className={`text-[11px] font-black font-mono leading-tight mt-0.5 ${isSunday ? 'text-rose-900 dark:text-rose-300' : importantName ? 'text-amber-900 dark:text-amber-200' : 'text-slate-900 dark:text-white'}`}>
                          {d.dayNumber}
                        </div>
                        {importantName && (
                          <div className="mt-0.5 px-1 py-0.2 rounded text-[7.5px] font-bold bg-amber-400 text-[#111111] truncate max-w-[50px] mx-auto shadow-2xs" title={importantName}>
                            {importantName}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="group hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-1 px-3 sticky left-0 bg-white dark:bg-[#18181A] group-hover:bg-slate-50 dark:group-hover:bg-[#202024] z-10 border-r border-b border-slate-200 dark:border-white/10 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)] transition-colors max-w-[168px]">
                      {(() => {
                        const av = getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees);
                        return (
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              style={{ backgroundColor: av.bg, color: av.text }}
                              className="w-5 h-5 rounded-full text-[8px] font-black inline-flex items-center justify-center shrink-0"
                            >
                              {getAvatarInitials(emp.name, 'EM')}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-slate-900 dark:text-white leading-tight truncate">{emp.name}</div>
                              <div className="text-[9px] text-slate-400 dark:text-gray-400 font-mono truncate">
                                {emp.employeeNo}
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </td>

                    {monthlyDays.map((day) => {
                      const assignment = visibleSchedules.find(
                        (s) =>
                          (s.employeeId === emp.id ||
                            s.employeeId === emp.employeeNo ||
                            s.employeeCode === emp.employeeNo) &&
                          s.date === day.iso
                      );
                      const isSunday = day.dayName === 'Min' || day.dayName === 'Minggu';

                      return (
                        <td
                          key={day.iso}
                          onClick={() => {
                            if (assignment && isOffShiftCode(assignment.shiftCode, shifts)) {
                              if (!canManageJobdesk) {
                                setSelectedAssignmentForView(assignment);
                                return;
                              }
                              showToast(`Karyawan sedang libur (${assignment.shiftCode}). Hari libur tidak dapat dialokasikan jobdesk.`, 'warning');
                              return;
                            }
                            if (!assignment && isSunday) {
                              showToast(
                                'Hari Minggu otomatis Weekly Day Off. Tetapkan shift kerja di Shift Schedule terlebih dahulu jika ada dinas.',
                                'warning'
                              );
                              return;
                            }
                            if (canManageJobdesk) {
                              handleOpenAddJobdesk(assignment?.jobdeskCode, day.iso, emp.id, assignment?.shiftCode);
                            } else if (assignment) {
                              setSelectedAssignmentForView(assignment);
                            }
                          }}
                          className={`relative p-[1.5px] text-center align-middle border-b border-slate-100 dark:border-white/5 cursor-pointer hover:bg-slate-100/60 dark:hover:bg-white/[0.05] transition-colors ${
                            day.isToday
                              ? 'bg-orange-50/20 dark:bg-amber-500/5'
                              : importantDays[day.iso]
                              ? 'bg-amber-50/25 dark:bg-amber-500/[0.04]'
                              : isSunday
                              ? 'bg-rose-50/25 dark:bg-rose-950/15'
                              : ''
                          }`}
                        >
                          {assignment ? (
                            (() => {
                              const noteBadge = getScheduleNoteBadge(assignment.note);
                              return (
                                <>
                                  {noteBadge && (
                                    <span
                                      className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full z-[1] ${noteBadge.dotClass}`}
                                      title={noteBadge.cleanText}
                                      aria-label={noteBadge.cleanText}
                                    />
                                  )}
                                  {isOffShiftCode(assignment.shiftCode, shifts) ? (
                                    <div
                                      title={assignment.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : assignment.shiftCode}
                                      className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center font-black uppercase transition-all ${getShiftBadgeStyle(assignment.shiftCode).card}`}
                                    >
                                      <div className="font-mono font-black text-[8.5px] tracking-tighter leading-none whitespace-nowrap truncate">
                                        {assignment.shiftCode === 'OFF' ? 'DAY OFF' : assignment.shiftCode}
                                      </div>
                                    </div>
                                  ) : assignment.jobdeskCode ? (
                                    <div
                                      title={`${assignment.jobdeskCode} • Shift: ${assignment.shiftCode}`}
                                      className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center transition-all ${
                                        getJobdeskBadgeStyle(assignment.jobdeskCode).card
                                      }`}
                                    >
                                      <span className="font-mono font-black text-[9.5px] uppercase tracking-tight leading-none whitespace-nowrap truncate">
                                        {assignment.jobdeskCode}
                                      </span>
                                    </div>
                                  ) : (
                                    <div
                                      className="h-8 w-full px-1 rounded-[5px] border border-dashed border-slate-300/75 dark:border-white/15 bg-slate-50/55 dark:bg-white/[0.02] text-slate-500 dark:text-slate-400 opacity-65 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center text-center transition-all"
                                      title={`Shift: ${assignment.shiftCode}. Klik untuk alokasi Jobdesk`}
                                    >
                                      <span className="font-mono font-black text-[8.5px] uppercase tracking-tight leading-none whitespace-nowrap truncate">
                                        {assignment.shiftCode}
                                      </span>
                                    </div>
                                  )}
                                </>
                              );
                            })()
                          ) : isSunday ? (
                            <div
                              className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center font-black uppercase transition-all opacity-90 ${getShiftBadgeStyle('OFF').card}`}
                              title="Hari Minggu — Weekly Day Off otomatis"
                            >
                              <div className="font-mono font-black text-[8.5px] tracking-tighter leading-none whitespace-nowrap">
                                DAY OFF
                              </div>
                            </div>
                          ) : (
                            <div
                              className="h-8 w-full flex items-center justify-center"
                              title="Tambah Jobdesk"
                            >
                              <span className="w-4 h-4 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-indigo-600 hover:text-white text-slate-500 dark:text-gray-400 font-extrabold text-[10px] flex items-center justify-center transition-all">
                                +
                              </span>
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
      )}

      {/* MODAL: ADD / ALLOCATE JOBDESK */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Alokasi Jobdesk Personel"
        size="md"
      >
        <form onSubmit={handleSaveJobdesk} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
              Karyawan CTSO
            </label>
            <select
              value={formEmployeeId}
              onChange={(e) => setFormEmployeeId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs text-slate-800 dark:text-white focus:outline-none focus:border-[#F9C900]"
              required
            >
              {employees
                .filter((e) => e.status === 'active')
                .map((e) => {
                  const sched = schedules.find((s) => s.employeeId === e.id && s.date === formDate);
                  const shiftDesc = sched
                    ? isOffShiftCode(sched.shiftCode, shifts)
                      ? (sched.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : sched.shiftCode)
                      : `Shift ${sched.shiftCode} (${getShiftHours(sched.shiftCode)})`
                    : 'Belum Ada Shift';
                  return (
                    <option
                      key={e.id}
                      value={e.id}
                      className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white"
                    >
                      {e.name} ({e.employeeNo}) &bull; {shiftDesc}
                    </option>
                  );
                })}
            </select>
          </div>

          {/* Live Shift & Workload Balance Insights Card */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 dark:text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#F9C900]" />
                Jadwal Shift Karyawan ({formDate})
              </span>
              {selectedEmployeeSchedule ? (
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black font-mono shadow-2xs ${
                    getShiftBadgeStyle(selectedEmployeeSchedule.shiftCode).card
                  }`}
                >
                  {isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts)
                    ? (selectedEmployeeSchedule.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : selectedEmployeeSchedule.shiftCode)
                    : `SHIFT: ${selectedEmployeeSchedule.shiftCode}`}
                </span>
              ) : (
                <span className="text-[10px] text-amber-700 dark:text-amber-400 font-bold bg-amber-100/70 dark:bg-amber-950/40 px-2 py-0.5 rounded-md border border-amber-300 dark:border-amber-800/40">
                  Belum Ada Shift di Schedule
                </span>
              )}
            </div>

            {selectedEmployeeSchedule ? (
              <div className="space-y-2 pt-1 border-t border-slate-200/80 dark:border-white/10">
                <div className="flex items-center justify-between text-xs">
                  <div className="text-slate-700 dark:text-gray-300">
                    Jam Kerja: <strong className="font-mono text-slate-900 dark:text-white">{getShiftHours(selectedEmployeeSchedule.shiftCode)}</strong>
                  </div>
                  {!isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts) && (
                    <div className="text-slate-700 dark:text-gray-300 flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      <span>
                        Hub:{' '}
                        <strong className="text-slate-900 dark:text-white">
                          {selectedEmployeeSchedule.location || 'Badung'}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                {/* Workload Distribution for this specific Shift on this Date */}
                {!isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts) && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-white/10">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-gray-300 mb-1.5">
                      <span>Pemerataan Beban Kerja Shift {selectedEmployeeSchedule.shiftCode}:</span>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-gray-400">
                        {workloadPeers.length} Rekan Tim Terjadwal
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
                      <div className="p-1.5 rounded-xl bg-[#38BDF8]/20 dark:bg-[#0284C7]/30 border border-sky-300 dark:border-sky-800 text-sky-950 dark:text-sky-200">
                        <div className="font-black">CT1</div>
                        <div className="font-bold">{workloadPeers.filter((s) => s.jobdeskCode === 'CT1').length} org</div>
                      </div>
                      <div className="p-1.5 rounded-xl bg-[#FBBF24]/25 dark:bg-[#D97706]/30 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200">
                        <div className="font-black">CT2</div>
                        <div className="font-bold">{workloadPeers.filter((s) => s.jobdeskCode === 'CT2').length} org</div>
                      </div>
                      <div className="p-1.5 rounded-xl bg-[#818CF8]/25 dark:bg-[#4F46E5]/30 border border-indigo-300 dark:border-indigo-800 text-indigo-950 dark:text-indigo-200">
                        <div className="font-black">CT4</div>
                        <div className="font-bold">{workloadPeers.filter((s) => s.jobdeskCode === 'CT4').length} org</div>
                      </div>
                      <div className="p-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 border border-slate-300 dark:border-white/10 text-slate-700 dark:text-gray-300">
                        <div className="font-black">Belum Ada</div>
                        <div className="font-bold">{workloadPeers.filter((s) => !s.jobdeskCode).length} org</div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 italic">
                Karyawan ini belum dijadwalkan shift pada tanggal ini. Tetapkan shift di halaman Schedule terlebih dahulu.
              </p>
            )}
          </div>

          {selectedEmployeeSchedule && isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts) && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>Karyawan ini berstatus <strong>{selectedEmployeeSchedule.shiftCode === 'OFF' ? 'WEEKLY DAY OFF (Libur)' : `${selectedEmployeeSchedule.shiftCode} (Libur)`}</strong> pada tanggal ini. Jobdesk tidak dapat dialokasikan saat hari libur.</span>
            </div>
          )}

          {(() => {
            if (
              !selectedEmployeeSchedule ||
              isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts) ||
              (formJobdeskCode || '').trim().toUpperCase() !== 'CT1' ||
              !isFridayDate(formDate) ||
              !isMorningOrMiddayShift(selectedEmployeeSchedule.shiftCode, shifts)
            ) {
              return null;
            }
            const simulated = schedules.map((s) =>
              s.id === selectedEmployeeSchedule.id ? { ...s, jobdeskCode: 'CT1' } : s
            );
            const conflicts = getFridayCt1MuslimMaleConflicts(
              simulated,
              activeEmployees,
              shifts,
              new Set([formDate])
            );
            if (conflicts.length === 0) return null;
            const affected = conflicts[0].entries
              .map((entry) => `${entry.emp.name} (${entry.schedule.shiftCode})`)
              .join(', ');
            return (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
                <div className="leading-relaxed">
                  <span className="font-bold">Peringatan Hari Jumat (CT1):</span> Terdeteksi ≥ 2 CTSO Muslim laki-laki pada CT1 shift Pagi/Siang ({affected}).
                </div>
              </div>
            );
          })()}

          <div>
            <ModernDatePicker
              label="Tanggal Penugasan"
              value={formDate}
              onChange={setFormDate}
              required
            />
          </div>

          {/* Pilih Kode Jobdesk (Dropdown + Klik Kotak/Pil Jobdesk seperti Agent) */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.02] space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-gray-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#F9C900]" />
                <span>Pilih Kode Jobdesk</span>
              </label>
              {formJobdeskCode && formJobdeskCode !== 'NONE' && (
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono shadow-2xs ${
                    getJobdeskBadgeStyle(formJobdeskCode).badge
                  }`}
                >
                  {formJobdeskCode}
                </span>
              )}
            </div>

            <select
              value={formJobdeskCode}
              onChange={(e) => setFormJobdeskCode(e.target.value)}
              disabled={!selectedEmployeeSchedule || isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] disabled:opacity-50 disabled:cursor-not-allowed text-xs text-slate-800 dark:text-white font-bold focus:outline-none focus:border-[#F9C900]"
              required
            >
              <option value="NONE" className="bg-white dark:bg-[#202023] text-slate-500 font-normal">
                -- Tanpa Jobdesk (Kosongkan) --
              </option>
              {jobdesks.map((j) => (
                <option key={j.id} value={j.code} className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white">
                  {j.code} - {j.name}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-1.5">
              {jobdesks.map((j) => {
                const isSelected = formJobdeskCode === j.code;
                const isDisabled = !selectedEmployeeSchedule || isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts);
                const jdStyle = getJobdeskBadgeStyle(j.code);
                return (
                  <button
                    key={j.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => setFormJobdeskCode(isSelected ? 'NONE' : j.code)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black font-mono inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs ${
                      jdStyle.badge
                    } ${
                      isSelected
                        ? 'ring-2 ring-[#F9C900] scale-[1.03]'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    title={j.name}
                  >
                    <span>{j.code}</span>
                  </button>
                );
              })}
              <button
                type="button"
                disabled={!selectedEmployeeSchedule || isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts)}
                onClick={() => setFormJobdeskCode('NONE')}
                className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  formJobdeskCode === 'NONE'
                    ? 'bg-slate-800 text-white border-slate-800 dark:bg-white dark:text-slate-900 dark:border-white ring-2 ring-[#F9C900]'
                    : 'bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 border-slate-200 dark:border-white/15 hover:border-slate-400'
                }`}
              >
                Tanpa Jobdesk
              </button>
            </div>
          </div>

          {/* Note Input (Terhubung ke Schedule & Agents) */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-amber-500" />
                <span>Catatan / Note Roster</span>
              </span>
              <span className="text-[10px] text-slate-400 font-normal">Sinkron dengan Schedule & Agents</span>
            </label>
            <textarea
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              disabled={!selectedEmployeeSchedule}
              rows={2}
              placeholder="Catatan tugas khusus, instruksi penugasan, serah terima..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] disabled:opacity-50 text-xs text-slate-800 dark:text-white focus:outline-none focus:border-[#F9C900] resize-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            <div className="flex items-center gap-1.5">
              {selectedEmployeeSchedule?.jobdeskCode && (
                <button
                  type="button"
                  onClick={() => handleDeleteJobdesk(selectedEmployeeSchedule.id)}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 flex items-center gap-1.5 transition-colors border border-amber-200 dark:border-amber-800/40 cursor-pointer"
                  title="Hapus penugasan jobdesk ini saja (jadwal shift tetap ada)"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Lepas Jobdesk
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!selectedEmployeeSchedule || isOffShiftCode(selectedEmployeeSchedule.shiftCode, shifts)}
                className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] disabled:opacity-40 disabled:cursor-not-allowed text-[#111111] border border-[#E5B800] text-xs font-bold shadow-sm cursor-pointer"
              >
                Simpan Jobdesk
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL: VIEW DETAIL & NOTE (VIEWER / EMPLOYEE) */}
      <Modal
        isOpen={!!selectedAssignmentForView}
        onClose={() => setSelectedAssignmentForView(null)}
        title="Detail Alokasi Jobdesk & Catatan"
        size="md"
      >
        {selectedAssignmentForView && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {selectedAssignmentForView.employeeName}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                    {selectedAssignmentForView.employeeCode}
                  </p>
                </div>
                {selectedAssignmentForView.jobdeskCode ? (
                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-black font-mono shadow-2xs ${
                      getJobdeskBadgeStyle(selectedAssignmentForView.jobdeskCode).card
                    }`}
                  >
                    {selectedAssignmentForView.jobdeskCode}
                  </span>
                ) : (
                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-black font-mono shadow-2xs ${
                      getShiftBadgeStyle(selectedAssignmentForView.shiftCode).card
                    }`}
                  >
                    {selectedAssignmentForView.shiftCode}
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
                        {!isOffShiftCode(selectedAssignmentForView.shiftCode, shifts) &&
                        selectedAssignmentForView.jobdeskCode ? (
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
                        {!isOffShiftCode(selectedAssignmentForView.shiftCode, shifts) &&
                        selectedAssignmentForView.agent ? (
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

              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-gray-400 pt-1">
                <span>
                  Tanggal: <strong className="font-mono text-slate-800 dark:text-white">{selectedAssignmentForView.date}</strong>
                </span>
                {!isOffShiftCode(selectedAssignmentForView.shiftCode, shifts) && (
                  <span>
                    Hub:{' '}
                    <strong className="text-slate-800 dark:text-white">
                      {selectedAssignmentForView.location || 'Badung'}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            {/* Note Section */}
            <div className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-950/20 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Catatan Penugasan</span>
              </div>
              {selectedAssignmentForView.note ? (
                <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {selectedAssignmentForView.note}
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-gray-400 italic">
                  Tidak ada catatan khusus untuk alokasi jobdesk ini.
                </p>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedAssignmentForView(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold shadow-xs hover:opacity-90 transition-all"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Read-only Date Marker Note Modal */}
      <DateMarkerModal
        marker={viewingDateMarker}
        onClose={() => setViewingDateMarker(null)}
      />

      {/* MODAL: VIEW & INTEGRATED EDIT KETERANGAN JOBDESK (Synced with Jobdesk Master) */}
      <Modal
        isOpen={!!selectedJobdeskDetail}
        onClose={() => {
          setSelectedJobdeskCode(null);
          setIsEditingJobdeskMaster(false);
        }}
        title={
          isEditingJobdeskMaster
            ? `Edit Jobdesk Master - ${selectedJobdeskDetail?.code || ''}`
            : `Keterangan Jobdesk - ${selectedJobdeskDetail?.code || ''}`
        }
        size="md"
      >
        {selectedJobdeskDetail &&
          (isEditingJobdeskMaster ? (
            <form onSubmit={handleSaveJobdeskMasterFromView} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Kode Jobdesk
                  </label>
                  <input
                    type="text"
                    value={selectedJobdeskDetail.code}
                    disabled
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-white/5 text-xs font-mono font-bold text-slate-500 dark:text-slate-400 cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Fungsi
                  </label>
                  <input
                    type="text"
                    value={editJdName}
                    onChange={(e) => setEditJdName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
              </div>

              <JobdeskTaskListEditor
                tasks={editJdTasks}
                onChange={setEditJdTasks}
                accentColor={selectedJobdeskDetail.color || '#0284C7'}
              />

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editJdStatus}
                  onChange={(e) => setEditJdStatus(e.target.value as 'active' | 'inactive')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingJobdeskMaster(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold shadow-sm transition-colors"
                >
                  Simpan ke Jobdesk Master
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
                <span
                  style={{
                    backgroundColor: selectedJobdeskDetail.color,
                    color: selectedJobdeskDetail.textColor || '#FFFFFF'
                  }}
                  className="text-sm font-black font-mono px-3.5 py-1.5 rounded-xl shadow-md ring-2 ring-black/10 dark:ring-white/20"
                >
                  {selectedJobdeskDetail.code}
                </span>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                    {selectedJobdeskDetail.name}
                  </h4>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                    Total Personel:{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                      {selectedJobdeskDetail.totalRoster} Personel
                    </strong>
                  </div>
                </div>
              </div>

              <div>
                <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Ruang Lingkup &amp; Butir Tugas</span>
                </h5>
                <div className="space-y-2">
                  {(() => {
                    const taskDetails = parseJobdeskTaskDetails(selectedJobdeskDetail.description);
                    if (taskDetails.length === 0) {
                      return (
                        <p className="text-xs text-slate-400 dark:text-gray-500 italic">
                          Belum ada deskripsi tugas.
                        </p>
                      );
                    }
                    return taskDetails.map((task, idx) => {
                      const isExpanded = expandedTaskIdx === idx;
                      return (
                        <div
                          key={idx}
                          className={`rounded-xl border transition-colors overflow-hidden ${
                            isExpanded
                              ? 'bg-white dark:bg-white/[0.06] border-slate-300 dark:border-white/20 shadow-xs'
                              : 'bg-slate-50 dark:bg-white/5 border-slate-200/80 dark:border-white/10 hover:bg-slate-100/70 dark:hover:bg-white/[0.08]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setExpandedTaskIdx(isExpanded ? null : idx)}
                            className="w-full flex items-center justify-between gap-2.5 p-2.5 text-left text-xs text-slate-800 dark:text-slate-100 cursor-pointer"
                            aria-expanded={isExpanded}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: selectedJobdeskDetail.color || '#0284C7' }}
                              />
                              <span className="leading-relaxed font-semibold truncate">{task.title}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {task.detail && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/40">
                                  Deskripsi
                                </span>
                              )}
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180 text-slate-700 dark:text-white' : ''
                                }`}
                              />
                            </div>
                          </button>
                          {isExpanded && (
                            <div className="px-3.5 pb-3 pt-1 border-t border-slate-100 dark:border-white/10 text-xs">
                              {task.detail ? (
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                                  {task.detail}
                                </p>
                              ) : (
                                <p className="text-slate-400 dark:text-gray-500 italic">
                                  Belum ada deskripsi kerjaan untuk tugas ini.
                                  {currentUser?.role === 'Admin'
                                    ? ' Klik "Edit Jobdesk Master" untuk menambahkan deskripsi.'
                                    : ''}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              {Object.entries(selectedJobdeskDetail.shiftBreakdown).length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-white/10">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Distribusi Personel per Shift:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(selectedJobdeskDetail.shiftBreakdown).map(([shiftName, count]) => (
                      <span
                        key={shiftName}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 font-mono"
                      >
                        <span>{shiftName}:</span>
                        <strong>{count as number}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-end gap-2">
                {currentUser?.role === 'Admin' && (
                  <button
                    type="button"
                    onClick={handleStartEditJobdeskMaster}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit Jobdesk Master</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedJobdeskCode(null);
                    setIsEditingJobdeskMaster(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          ))}
      </Modal>

    </div>
  );
};
