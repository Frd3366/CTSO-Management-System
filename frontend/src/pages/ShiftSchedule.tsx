import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';
import { DateMarkerModal, DateMarkerInfo } from '../components/common/DateMarkerModal';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import { EmployeeMultiSelectFilter, SelectedEmployeeChips } from '../components/common/EmployeeMultiSelectFilter';
import {
  ScheduleApprovalPreview,
  computeApprovalSchedulePreview
} from '../components/requests/ScheduleApprovalPreview';
import { LeaveRecord, RosterChangeRequest, ScheduleAssignment, WorkLocation } from '../types';
import { apiClient } from '../api/client';
import { getShiftBadgeStyle, getJobdeskBadgeStyle, getAgentPillStyle, getContrastTextColor, toCssSlug, isOffShiftCode } from '../utils/codeStyles';
import { sortByEmployeeOrder, EmployeeSortMode } from '../utils/employeeSort';
import {
  getStoredHolidays,
  saveStoredHolidays,
  getStoredImportantDays,
  saveStoredImportantDays,
  syncIndonesianHolidaysForYear,
  HolidayRecord
} from '../utils/holidayUtils';
import { parseLocalDate, formatLocalDateIso, getTodayIso, getWeekAheadIso, formatDateDMY, formatDateShortNoDayIndo } from '../utils/dateUtils';
import { getScheduleNoteBadge } from '../utils/scheduleNote';
import { EmployeeAssignmentCard } from '../components/common/EmployeeAssignmentCard';
import {
  getFridayMiddayWarning,
  detectClopeningConflicts,
  detectConsecutiveWorkStreaks,
  isFridayDate,
  isMiddayOrSiangShift,
  isMuslimMaleEmployee
} from '../utils/scheduleRules';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Filter,
  Download,
  Upload,
  Layers,
  Clock,
  MapPin,
  Trash2,
  Edit2,
  Copy,
  Send,
  CheckCircle2,
  AlertTriangle,
  Check,
  StickyNote,
  X,
  Bookmark,
  Undo2
} from 'lucide-react';

export const ShiftSchedule: React.FC = () => {
  const {
    schedules,
    shifts,
    jobdesks,
    employees,
    requests,
    leaves,
    currentUser,
    addSchedule,
    updateSchedule,
    deleteSchedule,
    scheduleUndoStacks,
    undoScheduleAction,
    publishSchedule,
    bulkAssignSchedule,
    copyPreviousSchedule,
    autoGenerateSchedule,
    approveRequest,
    rejectRequest,
    approveLeave,
    rejectLeave
  } = useAuth();

  const { showToast } = useToast();

  // Ordered shift codes for Manual & Bulk Assignment dropdowns
  const orderedShifts = useMemo(() => {
    const order = ['pagi 7', 'pagi 8', 'siang', 'sore', 'malam', 'off', 'cuti', 'sakit', 'ijin'];
    const rank = (code?: string) => {
      const idx = order.indexOf((code || '').trim().toLowerCase());
      return idx === -1 ? order.length : idx;
    };
    return [...shifts].sort((a, b) => {
      const diff = rank(a.code) - rank(b.code);
      if (diff !== 0) return diff;
      return (a.code || '').localeCompare(b.code || '', 'id', { sensitivity: 'base' });
    });
  }, [shifts]);

  // View state: daily kanban, weekly table, monthly table (PRD 5.2, 5.3, 5.4)
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [draggedAssignmentId, setDraggedAssignmentId] = useState<string | null>(null);
  const [dragOverShiftCode, setDragOverShiftCode] = useState<string | null>(null);

  // Active anchor date
  const [currentDateStr, setCurrentDateStr] = useState<string>(() => getTodayIso());

  // Filters (Multi-select Employee with built-in search)
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [filterJobdesk, setFilterJobdesk] = useState<string>('All');
  const [filterShift, setFilterShift] = useState<string>('All');
  const [sortMode, setSortMode] = useState<EmployeeSortMode>('default');

  const toggleEmployeeSelection = (empId: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const clearEmployeeSelection = () => {
    setSelectedEmployeeIds([]);
  };

  // Modals state
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Manual Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formEmployeeId, setFormEmployeeId] = useState('');
  const [formDate, setFormDate] = useState(() => getTodayIso());
  const [formShiftCode, setFormShiftCode] = useState('Pagi 7');
  const [formJobdeskCode, setFormJobdeskCode] = useState('');
  const [formLocation, setFormLocation] = useState<WorkLocation>('Badung');
  const [formStatus, setFormStatus] = useState<'Draft' | 'Published'>('Draft');
  const [formNote, setFormNote] = useState('');
  const [viewingAssignment, setViewingAssignment] = useState<ScheduleAssignment | null>(null);

  // Bulk Form State
  const [bulkEmployeeIds, setBulkEmployeeIds] = useState<string[]>([]);
  const [bulkStartDate, setBulkStartDate] = useState<string>(() => getTodayIso());
  const [bulkEndDate, setBulkEndDate] = useState<string>(() => getWeekAheadIso(7));
  const [bulkDaysOfWeek, setBulkDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]);
  const [bulkShiftCode, setBulkShiftCode] = useState('Pagi 7');
  const [bulkJobdeskCode, setBulkJobdeskCode] = useState('CT1');
  const [bulkLocation, setBulkLocation] = useState<WorkLocation>('Badung');

  // Copy Form State
  const [copySource, setCopySource] = useState<'yesterday' | 'last_week'>('yesterday');

  // Permissions check (PRD Section 2.4 & 5.8)
  const canManageSchedule = currentUser?.role === 'Admin' || currentUser?.role === 'SPV';

  // Active employees only (inactive employees & their schedules are hidden on Schedule, Jobdesk, Agent)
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

  // Pending Requests & Leaves Ghost Preview Map (renders dashed ghost cells directly in Schedule)
  type PendingPreviewTarget =
    | { mode: 'shift'; item: RosterChangeRequest }
    | { mode: 'leave'; item: LeaveRecord };

  interface PendingGhostEntry {
    key: string;
    date: string;
    employeeId: string;
    employeeName: string;
    employeeCode: string;
    location: string;
    beforeShiftCode?: string;
    targetShiftCode: string;
    tooltip: string;
    target: PendingPreviewTarget;
  }

  const [detailPreviewTarget, setDetailPreviewTarget] = useState<PendingPreviewTarget | null>(null);
  const [isRejectingPreview, setIsRejectingPreview] = useState(false);
  const [previewRejectReason, setPreviewRejectReason] = useState('');
  const [previewRejectError, setPreviewRejectError] = useState('');

  const resetPreviewReject = () => {
    setIsRejectingPreview(false);
    setPreviewRejectReason('');
    setPreviewRejectError('');
  };

  useEffect(() => {
    resetPreviewReject();
  }, [detailPreviewTarget]);

  const { pendingGhostByCell, pendingGhostList } = useMemo(() => {
    const byCell = new Map<string, PendingGhostEntry>();
    const list: PendingGhostEntry[] = [];

    const pendingReqs = requests.filter((r) =>
      (r.status || '').trim().toLowerCase().includes('pending')
    );

    const pendingLvs = leaves.filter((l) =>
      (l.status || '').trim().toLowerCase().includes('pending')
    );

    const registerChanges = (target: PendingPreviewTarget) => {
      const sim = computeApprovalSchedulePreview({
        mode: target.mode,
        request: target.mode === 'shift' ? target.item : undefined,
        leave: target.mode === 'leave' ? target.item : undefined,
        schedules,
        shifts,
        employees
      });

      const labelPrefix =
        target.mode === 'shift'
          ? `Pending ${target.item.requestType === 'Shift Exchange' ? 'Shift Exchange' : target.item.requestType}`
          : `Pending ${target.item.type}`;

      sim.rowChanges.forEach((row) => {
        const rowNameLower = (row.employeeName || '').trim().toLowerCase();
        const emp = employees.find(
          (e) =>
            e.id === row.employeeId ||
            e.employeeNo === row.employeeId ||
            e.employeeNo === row.employeeCode ||
            (rowNameLower && e.name.trim().toLowerCase() === rowNameLower)
        );
        // Hide pending ghost preview if the employee is inactive
        if (emp && (emp.status || 'active').toLowerCase() !== 'active') {
          return;
        }
        if (!emp && !activeEmployeeIdSet.has(row.employeeId) && !activeEmployeeIdSet.has(row.employeeCode)) {
          return;
        }
        const canonicalEmpId = emp?.id || row.employeeId;
        const canonicalName = emp?.name || row.employeeName;
        const entry: PendingGhostEntry = {
          key: `${row.date}__${canonicalEmpId}`,
          date: row.date,
          employeeId: canonicalEmpId,
          employeeName: canonicalName,
          employeeCode: emp?.employeeNo || row.employeeCode,
          location: emp?.defaultLocation || 'Badung',
          beforeShiftCode: row.before.shiftCode,
          targetShiftCode: row.after.shiftCode,
          tooltip: `${labelPrefix}: ${row.before.shiftCode ? `${row.before.shiftCode} → ` : ''}${row.after.shiftCode}${
            canManageSchedule ? ' (Click to preview & approve)' : ' (Pending approval)'
          }`,
          target
        };

        byCell.set(`${row.date}__${canonicalEmpId}`, entry);
        if (emp?.employeeNo) {
          byCell.set(`${row.date}__${emp.employeeNo}`, entry);
        }
        if (canonicalName) {
          byCell.set(`${row.date}__name:${canonicalName.trim().toLowerCase()}`, entry);
        }
        list.push(entry);
      });
    };

    pendingReqs.forEach((req) => registerChanges({ mode: 'shift', item: req }));
    pendingLvs.forEach((leave) => registerChanges({ mode: 'leave', item: leave }));

    return { pendingGhostByCell: byCell, pendingGhostList: list };
  }, [requests, leaves, schedules, shifts, employees, canManageSchedule]);

  const getPendingGhostForCell = (
    emp: { id: string; employeeNo?: string; name?: string },
    dateIso: string
  ) =>
    pendingGhostByCell.get(`${dateIso}__${emp.id}`) ||
    (emp.employeeNo ? pendingGhostByCell.get(`${dateIso}__${emp.employeeNo}`) : undefined) ||
    (emp.name ? pendingGhostByCell.get(`${dateIso}__name:${emp.name.trim().toLowerCase()}`) : undefined);

  const matchesShiftColumnCode = (targetCode: string, colCode: string, colName?: string) => {
    const t = (targetCode || '').trim().toLowerCase();
    const c = (colCode || '').trim().toLowerCase();
    const n = (colName || '').trim().toLowerCase();
    if (!t || !c) return false;
    if (t === c) return true;
    if ((t === 'ijin' || t === 'izin') && (c === 'ijin' || c === 'izin' || n.includes('ijin') || n.includes('izin'))) return true;
    if (t === 'cuti' && (c.includes('cuti') || n.includes('cuti'))) return true;
    if (t === 'sakit' && (c.includes('sakit') || n.includes('sakit'))) return true;
    if ((t === 'off' || t === 'day off') && (c === 'off' || c === 'day off' || c === 'libur')) return true;
    return false;
  };

  const handleApprovePreviewTarget = (target: PendingPreviewTarget) => {
    if (target.mode === 'shift') {
      const res = approveRequest(target.item.id);
      showToast(res.message || 'Request approved & schedule updated automatically.', 'success');
    } else {
      approveLeave(target.item.id);
      showToast('Leave request approved & schedule updated.', 'success');
    }
    setDetailPreviewTarget(null);
  };

  const handleRejectPreviewTarget = (target: PendingPreviewTarget) => {
    const trimmed = previewRejectReason.trim();
    if (!trimmed) {
      setPreviewRejectError('Reason is required.');
      return;
    }
    if (target.mode === 'shift') {
      rejectRequest(target.item.id, trimmed);
      showToast('Request rejected.', 'info');
    } else {
      rejectLeave(target.item.id, trimmed);
      showToast('Leave request rejected.', 'info');
    }
    resetPreviewReject();
    setDetailPreviewTarget(null);
  };

  // Holiday (Hari Besar) & Important Day (Hari Penting) State
  const [holidays, setHolidays] = useState<HolidayRecord>(() => getStoredHolidays());
  const [importantDays, setImportantDays] = useState<HolidayRecord>(() => getStoredImportantDays());
  const [isHolidayModalOpen, setIsHolidayModalOpen] = useState(false);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayTypeInput, setHolidayTypeInput] = useState<'holiday' | 'important'>('holiday');
  const [holidayNameInput, setHolidayNameInput] = useState('');
  const [viewingDateMarker, setViewingDateMarker] = useState<DateMarkerInfo | null>(null);

  useEffect(() => {
    const yr = parseLocalDate(currentDateStr).getFullYear();
    setHolidays(getStoredHolidays(yr));
    setImportantDays(getStoredImportantDays());
    syncIndonesianHolidaysForYear(yr);
    const handleHolidaysUpdated = () => {
      setHolidays(getStoredHolidays(yr));
      setImportantDays(getStoredImportantDays());
    };
    window.addEventListener('cms_holidays_updated', handleHolidaysUpdated);
    return () => window.removeEventListener('cms_holidays_updated', handleHolidaysUpdated);
  }, [currentDateStr]);

  const handleOpenHolidayModal = (dateStr: string) => {
    if (!canManageSchedule) return;
    setHolidayDate(dateStr);
    if (importantDays[dateStr]) {
      setHolidayTypeInput('important');
      setHolidayNameInput(importantDays[dateStr]);
    } else {
      setHolidayTypeInput('holiday');
      setHolidayNameInput(holidays[dateStr] || '');
    }
    setIsHolidayModalOpen(true);
  };

  const handleDateHeaderClick = (dateStr: string) => {
    if (canManageSchedule) {
      handleOpenHolidayModal(dateStr);
      return;
    }
    if (holidays[dateStr]) {
      setViewingDateMarker({ date: dateStr, kind: 'holiday', name: holidays[dateStr] });
    } else if (importantDays[dateStr]) {
      setViewingDateMarker({ date: dateStr, kind: 'important', name: importantDays[dateStr] });
    }
  };

  const deleteDateMarker = (dateStr: string) => {
    const nextHolidays = { ...holidays };
    delete nextHolidays[dateStr];
    const nextImportant = { ...importantDays };
    delete nextImportant[dateStr];
    setHolidays(nextHolidays);
    setImportantDays(nextImportant);
    saveStoredHolidays(nextHolidays);
    saveStoredImportantDays(nextImportant);
    apiClient.isBackendAvailable().then((isUp) => {
      if (isUp) {
        apiClient.delete(`/holidays/${dateStr}`).catch((err) => console.warn('Failed to delete holiday marker', err));
      }
    });
    showToast(`Marker on ${formatDateDMY(dateStr)} removed.`, 'info');
    setIsHolidayModalOpen(false);
  };

  const handleSaveHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = holidayNameInput.trim();
    if (!cleanName) {
      deleteDateMarker(holidayDate);
      return;
    }

    const nextHolidays = { ...holidays };
    const nextImportant = { ...importantDays };
    if (holidayTypeInput === 'important') {
      delete nextHolidays[holidayDate];
      nextImportant[holidayDate] = cleanName;
      showToast(`Important Day "${cleanName}" marked on ${formatDateDMY(holidayDate)}.`, 'success');
    } else {
      delete nextImportant[holidayDate];
      nextHolidays[holidayDate] = cleanName;
      showToast(`Public Holiday "${cleanName}" saved (Day Off) on ${formatDateDMY(holidayDate)}.`, 'success');
    }
    setHolidays(nextHolidays);
    setImportantDays(nextImportant);
    saveStoredImportantDays(nextImportant);
    saveStoredHolidays(nextHolidays);

    apiClient.isBackendAvailable().then((isUp) => {
      if (isUp) {
        apiClient
          .post('/holidays', { date: holidayDate, name: cleanName, kind: holidayTypeInput })
          .catch((err) => console.warn('Failed to persist holiday marker', err));
      }
    });
    setIsHolidayModalOpen(false);
  };

  // Helper to get formatted hours for any shift code
  const getShiftHours = (code: string) => {
    if (isOffShiftCode(code, shifts)) return 'Off';
    const sh = shifts.find((s) => s.code === code);
    if (!sh) return '';
    return `${sh.startTime} - ${sh.endTime}`;
  };

  // Date calculation helpers
  const currentAnchorDate = useMemo(() => parseLocalDate(currentDateStr), [currentDateStr]);

  // Weekly days generator: 7 days around anchor date
  const weeklyDays = useMemo(() => {
    const start = new Date(currentAnchorDate);
    const dayOfWeek = start.getDay(); // 0 is Sunday, 1 is Monday
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    start.setDate(start.getDate() + diffToMonday);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const iso = formatLocalDateIso(d);
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      days.push({
        iso,
        dayName: dayNames[d.getDay()],
        dayNumber: d.getDate(),
        monthName: d.toLocaleString('en-US', { month: 'short' }),
        isToday: iso === getTodayIso()
      });
    }
    return days;
  }, [currentAnchorDate]);

  // Monthly days generator: all days of the current month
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
        dayName: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
        monthName: d.toLocaleString('en-US', { month: 'short' }),
        isToday: iso === getTodayIso()
      });
    }
    return days;
  }, [currentAnchorDate]);

  // Visible schedules based on role & active employee status (inactive employees hidden)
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

  // Filtered employees (active employees only, multi-select filter, sorted by custom CTSO order or alphabetical)
  const filteredEmployees = useMemo(() => {
    const list =
      selectedEmployeeIds.length > 0
        ? activeEmployees.filter((emp) => selectedEmployeeIds.includes(emp.id))
        : activeEmployees;
    return sortByEmployeeOrder(list, (emp) => emp.name, sortMode);
  }, [activeEmployees, selectedEmployeeIds, sortMode]);

  // Summary Cards for Selected Date / Period (PRD Section 5.5)
  const shiftSummaries = useMemo(() => {
    return shifts.map((sh) => {
      const count = visibleSchedules.filter((s) => {
        if (viewMode === 'daily') {
          return s.date === currentDateStr && s.shiftCode === sh.code;
        } else if (viewMode === 'weekly') {
          return weeklyDays.some((d) => d.iso === s.date) && s.shiftCode === sh.code;
        } else {
          return monthlyDays.some((d) => d.iso === s.date) && s.shiftCode === sh.code;
        }
      }).length;

      return {
        ...sh,
        count
      };
    });
  }, [shifts, visibleSchedules, viewMode, currentDateStr, weeklyDays, monthlyDays]);

  // Draft counts waiting for publication on active date
  const draftCount = useMemo(() => {
    return schedules.filter((s) => {
      if (s.publicationStatus !== 'Draft') return false;
      if (viewMode === 'daily') return s.date === currentDateStr;
      if (viewMode === 'weekly') return weeklyDays.some((d) => d.iso === s.date);
      return monthlyDays.some((d) => d.iso === s.date);
    }).length;
  }, [schedules, viewMode, currentDateStr, weeklyDays, monthlyDays]);

  // Navigation arrows handler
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

  // Open Add Assignment
  const handleOpenAdd = (defaultEmpId?: string, defaultDate?: string, defaultShiftCode?: string) => {
    setEditingId(null);
    setFormEmployeeId(defaultEmpId || activeEmployees[0]?.id || '');
    setFormDate(defaultDate || currentDateStr);
    setFormShiftCode(defaultShiftCode || 'Pagi 7');
    setFormJobdeskCode('');
    setFormLocation('Badung');
    setFormStatus('Published');
    setFormNote('');
    setIsManualModalOpen(true);
  };

  // Open Edit Assignment
  const handleOpenEdit = (assignment: ScheduleAssignment) => {
    if (!canManageSchedule) {
      setViewingAssignment(assignment);
      return;
    }
    setEditingId(assignment.id);
    setFormEmployeeId(assignment.employeeId);
    setFormDate(assignment.date);
    setFormShiftCode(assignment.shiftCode);
    setFormJobdeskCode(assignment.jobdeskCode || '');
    setFormLocation(assignment.location || 'Badung');
    setFormStatus('Published');
    setFormNote(assignment.note || '');
    setIsManualModalOpen(true);
  };

  // Save Assignment (Directly Published, no draft)
  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((e) => e.id === formEmployeeId);
    if (!emp) {
      showToast('Please select a valid employee.', 'error');
      return;
    }

    const isOff = isOffShiftCode(formShiftCode, shifts);
    const existing = editingId ? schedules.find((s) => s.id === editingId) : null;
    const fridayWarning = getFridayMiddayWarning(formDate, formShiftCode, emp, shifts);

    if (editingId) {
      const res = updateSchedule(
        editingId,
        {
          employeeId: emp.id,
          employeeName: emp.name,
          employeeCode: emp.employeeNo,
          date: formDate,
          shiftCode: formShiftCode,
          jobdeskCode: isOff ? undefined : existing?.jobdeskCode,
          agent: isOff ? undefined : existing?.agent,
          location: isOff ? undefined : formLocation,
          publicationStatus: 'Published',
          note: formNote.trim() || undefined
        },
        { undoScope: 'schedule', undoLabel: `Update shift ${emp.name} (${formDate})` }
      );

      if (!res.success) {
        showToast(res.error || 'Failed to save changes.', 'error');
        return;
      }
      if (fridayWarning) {
        showToast(fridayWarning, 'warning');
      } else {
        showToast('Schedule changes saved.', 'success');
      }
    } else {
      const res = addSchedule(
        {
          employeeId: emp.id,
          employeeName: emp.name,
          employeeCode: emp.employeeNo,
          date: formDate,
          shiftCode: formShiftCode,
          location: isOff ? undefined : formLocation,
          publicationStatus: 'Published',
          note: formNote.trim() || undefined
        },
        { undoScope: 'schedule', undoLabel: `Add shift ${emp.name} (${formShiftCode}, ${formDate})` }
      );

      if (!res.success) {
        showToast(res.error || 'Schedule validation failed.', 'error');
        return;
      }
      if (fridayWarning) {
        showToast(fridayWarning, 'warning');
      } else {
        showToast('New schedule assignment added.', 'success');
      }
    }

    setIsManualModalOpen(false);
  };

  const handleDropToShift = (targetShiftCode: string | null, e: React.DragEvent) => {
    e.preventDefault();
    if (!canManageSchedule) return;
    const rawId = e.dataTransfer.getData('text/plain') || draggedAssignmentId;
    setDraggedAssignmentId(null);
    setDragOverShiftCode(null);
    if (!rawId) return;

    // Drop onto "No Shift" column -> remove explicit shift assignment
    if (targetShiftCode === null) {
      if (rawId.startsWith('no_shift_') || rawId.startsWith('auto_off_')) return;
      const existing = schedules.find((s) => s.id === rawId);
      if (!existing) return;
      deleteSchedule(existing.id, {
        undoScope: 'schedule',
        undoLabel: `Remove shift ${existing.employeeName} (${existing.date})`
      });
      showToast(`Moved ${existing.employeeName} to No Shift.`, 'info');
      return;
    }

    const targetIsOff = isOffShiftCode(targetShiftCode, shifts);

    if (rawId.startsWith('auto_off_') || rawId.startsWith('no_shift_')) {
      const isAutoOff = rawId.startsWith('auto_off_');
      const prefix = isAutoOff ? `auto_off_${currentDateStr}_` : `no_shift_${currentDateStr}_`;
      const empId = rawId.startsWith(prefix) ? rawId.slice(prefix.length) : '';
      const emp = employees.find((item) => item.id === empId);
      if (!emp || (isAutoOff && targetShiftCode === 'OFF')) return;

      const fridayWarning = getFridayMiddayWarning(currentDateStr, targetShiftCode, emp, shifts);
      const res = addSchedule(
        {
          employeeId: emp.id,
          employeeName: emp.name,
          employeeCode: emp.employeeNo,
          date: currentDateStr,
          shiftCode: targetShiftCode,
          location: targetIsOff ? undefined : (emp.defaultLocation || 'Badung'),
          publicationStatus: 'Published'
        },
        { undoScope: 'schedule', undoLabel: `Move ${emp.name} to ${targetShiftCode} (${currentDateStr})` }
      );
      if (!res.success) {
        showToast(res.error || 'Failed to move shift.', 'error');
        return;
      }
      showToast(fridayWarning || `Moved ${emp.name} to ${targetShiftCode}.`, fridayWarning ? 'warning' : 'success');
      return;
    }

    const existing = schedules.find((s) => s.id === rawId);
    if (!existing || existing.shiftCode === targetShiftCode) return;

    const emp = employees.find((item) => item.id === existing.employeeId || item.employeeNo === existing.employeeCode);
    const fridayWarning = emp ? getFridayMiddayWarning(existing.date, targetShiftCode, emp, shifts) : null;
    const res = updateSchedule(
      existing.id,
      {
        shiftCode: targetShiftCode,
        jobdeskCode: targetIsOff ? undefined : existing.jobdeskCode,
        agent: targetIsOff ? undefined : existing.agent,
        location: targetIsOff ? undefined : (existing.location || emp?.defaultLocation || 'Badung')
      },
      { undoScope: 'schedule', undoLabel: `Move ${existing.employeeName} to ${targetShiftCode} (${existing.date})` }
    );
    if (!res.success) {
      showToast(res.error || 'Failed to move shift.', 'error');
      return;
    }
    showToast(fridayWarning || `Moved ${existing.employeeName} to ${targetShiftCode}.`, fridayWarning ? 'warning' : 'success');
  };

  // Delete Assignment
  const handleDelete = (id: string) => {
    if (!canManageSchedule) {
      showToast('Access denied: Only Admin/SPV can delete rosters.', 'error');
      return;
    }
    if (window.confirm('Are you sure you want to delete this schedule? A snapshot will be saved to Schedule History.')) {
      deleteSchedule(id, { undoScope: 'schedule' });
      showToast('Schedule assignment deleted.', 'info');
      setIsManualModalOpen(false);
    }
  };

  const scheduleUndoList = scheduleUndoStacks.schedule;
  const handleUndoSchedule = () => {
    if (!canManageSchedule || scheduleUndoList.length === 0) return;
    const res = undoScheduleAction('schedule');
    if (res.success) {
      showToast(`Undo successful: ${res.label}.`, 'info');
    } else if (res.error) {
      showToast(res.error, 'warning');
    }
  };

  useEffect(() => {
    if (!canManageSchedule) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (isManualModalOpen || isBulkModalOpen || isCopyModalOpen) return;
      if (scheduleUndoList.length === 0) return;
      e.preventDefault();
      handleUndoSchedule();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canManageSchedule, isManualModalOpen, isBulkModalOpen, isCopyModalOpen, scheduleUndoList, undoScheduleAction]);

  // Publish Current Schedule Action (PRD 5.8)
  const handlePublishAll = () => {
    if (!canManageSchedule) {
      showToast('Access denied: You do not have publish permissions.', 'error');
      return;
    }
    const res = publishSchedule(viewMode === 'daily' ? currentDateStr : undefined);
    if (res.count > 0) {
      showToast(`Successfully published ${res.count} rosters. All Employees can now view the official schedule.`, 'success');
    } else {
      showToast('No draft schedules need publishing.', 'info');
    }
  };

  const BULK_DAY_OPTIONS = [
    { value: 1, label: 'Mon' },
    { value: 2, label: 'Tue' },
    { value: 3, label: 'Wed' },
    { value: 4, label: 'Thu' },
    { value: 5, label: 'Fri' },
    { value: 6, label: 'Sat' },
    { value: 0, label: 'Sun' }
  ];

  const bulkMatchedDates = useMemo(() => {
    if (!bulkStartDate || !bulkEndDate || bulkDaysOfWeek.length === 0) return [] as string[];
    const [sY, sM, sD] = bulkStartDate.split('-').map(Number);
    const [eY, eM, eD] = bulkEndDate.split('-').map(Number);
    const cur = new Date(sY, sM - 1, sD);
    const end = new Date(eY, eM - 1, eD);
    if (cur > end) return [] as string[];
    const out: string[] = [];
    while (cur <= end) {
      if (bulkDaysOfWeek.includes(cur.getDay())) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        out.push(`${y}-${m}-${d}`);
      }
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  }, [bulkStartDate, bulkEndDate, bulkDaysOfWeek]);

  const bulkMatchedDatesCount = bulkMatchedDates.length;

  const bulkExistingConflictSummary = useMemo(() => {
    if (bulkEmployeeIds.length === 0 || bulkMatchedDates.length === 0) {
      return { slotCount: 0, employeeNames: [] as string[] };
    }
    const dateSet = new Set(bulkMatchedDates);
    const names = new Set<string>();
    let slotCount = 0;

    bulkEmployeeIds.forEach((empId) => {
      const emp = employees.find((e) => e.id === empId);
      const empIdLower = empId.trim().toLowerCase();
      const empCodeLower = (emp?.employeeNo || '').trim().toLowerCase();
      const empNameLower = (emp?.name || '').trim().toLowerCase();

      const matched = schedules.filter(
        (s) =>
          dateSet.has(s.date) &&
          ((s.employeeId || '').trim().toLowerCase() === empIdLower ||
            (empCodeLower &&
              ((s.employeeId || '').trim().toLowerCase() === empCodeLower ||
                (s.employeeCode || '').trim().toLowerCase() === empCodeLower)) ||
            (empNameLower && (s.employeeName || '').trim().toLowerCase() === empNameLower))
      );

      if (matched.length > 0) {
        slotCount += matched.length;
        names.add(emp?.name || matched[0].employeeName);
      }
    });

    return { slotCount, employeeNames: Array.from(names) };
  }, [bulkEmployeeIds, bulkMatchedDates, employees, schedules]);

  // Bulk Deploy Handler
  const handleApplyBulk = (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkEmployeeIds.length === 0) {
      showToast('Select at least 1 employee for Bulk Deploy.', 'error');
      return;
    }
    if (bulkDaysOfWeek.length === 0) {
      showToast('Select at least 1 day for Bulk Deploy.', 'error');
      return;
    }

    // Generate date range safely without timezone drift, filtered by selected days of week
    const [sY, sM, sD] = bulkStartDate.split('-').map(Number);
    const [eY, eM, eD] = bulkEndDate.split('-').map(Number);
    const cur = new Date(sY, sM - 1, sD);
    const end = new Date(eY, eM - 1, eD);
    const dates: string[] = [];
    while (cur <= end) {
      if (bulkDaysOfWeek.includes(cur.getDay())) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        dates.push(`${y}-${m}-${d}`);
      }
      cur.setDate(cur.getDate() + 1);
    }

    if (dates.length === 0) {
      showToast('No dates match the selected days within that date range.', 'warning');
      return;
    }

    const isBulkOff = isOffShiftCode(bulkShiftCode, shifts);
    const hasBulkFriday = dates.some((d) => isFridayDate(d));
    const bulkAffectedMuslimMales =
      hasBulkFriday && isMiddayOrSiangShift(bulkShiftCode, shifts)
        ? employees.filter((emp) => bulkEmployeeIds.includes(emp.id) && isMuslimMaleEmployee(emp))
        : [];

    const res = bulkAssignSchedule(
      bulkEmployeeIds,
      dates,
      bulkShiftCode,
      undefined,
      isBulkOff ? undefined : bulkLocation
    );

    if (res.count > 0) {
      const overwrittenNames =
        res.overwrittenEmployees.length > 3
          ? `${res.overwrittenEmployees.slice(0, 3).join(', ')} +${res.overwrittenEmployees.length - 3} more`
          : res.overwrittenEmployees.join(', ');

      if (res.overwrittenCount > 0 && bulkAffectedMuslimMales.length > 0) {
        showToast(
          `Bulk Deploy saved ${res.count} slots (${res.overwrittenCount} existing schedules for ${overwrittenNames} updated). Friday Warning: ${bulkAffectedMuslimMales.map((e) => e.name).join(', ')} assigned Siang shift on Friday.`,
          'warning'
        );
      } else if (res.overwrittenCount > 0) {
        showToast(
          `Bulk Deploy succeeded (${res.count} slots). Note: ${res.overwrittenCount} existing schedules (${overwrittenNames}) were updated.`,
          'warning'
        );
      } else if (bulkAffectedMuslimMales.length > 0) {
        showToast(
          `Bulk Deploy saved ${res.count} slots. Friday Warning: ${bulkAffectedMuslimMales.map((e) => e.name).join(', ')} (Muslim, Male) assigned Siang / Midday shift on Friday.`,
          'warning'
        );
      } else {
        showToast(`Bulk Deploy assigned ${res.count} schedule slots.`, 'success');
      }
      setIsBulkModalOpen(false);
    } else {
      showToast(res.errors[0] || 'Failed to apply Bulk Deploy.', 'error');
    }
  };

  // Copy Previous Handler
  const handleApplyCopy = () => {
    const res = copyPreviousSchedule(copySource, currentDateStr);
    if (res.count > 0) {
      showToast(`Copied ${res.count} assignments from the previous period to Draft.`, 'success');
    } else {
      showToast('No assignments in the source period to copy.', 'warning');
    }
    setIsCopyModalOpen(false);
  };

  // Export CSV Handler (PRD 12.3)
  const handleExportCSV = () => {
    const headers = ['Date', 'Employee ID', 'Employee Name', 'Shift', 'Jobdesk', 'Location', 'Status'];
    const rows = visibleSchedules.map((s) => {
      const isOff = isOffShiftCode(s.shiftCode, shifts);
      return [
        s.date,
        s.employeeCode,
        `"${s.employeeName}"`,
        s.shiftCode,
        isOff ? '-' : (s.jobdeskCode || '-'),
        isOff ? '-' : (s.location || '-'),
        s.publicationStatus
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CTSO_Schedule_Export_${currentDateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Schedule export downloaded.', 'success');
  };

  return (
    <div className="space-y-6">
      
      {/* Top Header & Operational Actions */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-[#0F172A] dark:text-white tracking-tight">
            Schedule Planner
          </h1>
          <p className="text-xs text-[#64748B] dark:text-gray-400 mt-1">
            Operational roster planning, shift allocation, and rotation schedules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageSchedule && (
            <>
              <button
                type="button"
                onClick={handleUndoSchedule}
                disabled={scheduleUndoList.length === 0}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#202020] hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed text-[#202020] dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                title={
                  scheduleUndoList.length > 0
                    ? `Undo: ${scheduleUndoList[0].label} (Ctrl+Z / ⌘Z)`
                    : 'No schedule changes to undo'
                }
              >
                <Undo2 className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" aria-hidden="true" />
                <span>{scheduleUndoList.length > 0 ? `Undo (${scheduleUndoList.length})` : 'Undo'}</span>
              </button>

              {viewMode === 'weekly' && (
                <button
                  type="button"
                  onClick={() => {
                    if (weeklyDays.length < 7) return;
                    let copied = 0;
                    weeklyDays.forEach((day) => {
                      const prevDateObj = parseLocalDate(day.iso);
                      prevDateObj.setDate(prevDateObj.getDate() - 7);
                      const prevIso = formatLocalDateIso(prevDateObj);
                      const prevItems = schedules.filter((s) => s.date === prevIso);
                      prevItems.forEach((src) => {
                        const already = schedules.some(
                          (s) => s.date === day.iso && (s.employeeId === src.employeeId || s.employeeCode === src.employeeCode)
                        );
                        if (!already) {
                          addSchedule({
                            employeeId: src.employeeId,
                            employeeName: src.employeeName,
                            employeeCode: src.employeeCode,
                            date: day.iso,
                            shiftCode: src.shiftCode,
                            jobdeskCode: src.jobdeskCode,
                            agent: src.agent,
                            location: src.location,
                            publicationStatus: 'Published',
                          });
                          copied += 1;
                        }
                      });
                    });
                    if (copied > 0) {
                      showToast(`Copied ${copied} assignments from previous week.`, 'success');
                    } else {
                      showToast('No new assignments to copy from previous week (slots already filled or empty).', 'info');
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#202020] hover:bg-[#FFE160]/20 text-[#202020] dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                  title="Copy shifts from the previous week into empty slots of this week"
                >
                  <CalendarIcon className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" aria-hidden="true" />
                  <span>Copy Prev Week</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setBulkStartDate(getTodayIso());
                  setBulkEndDate(getWeekAheadIso(7));
                  setBulkDaysOfWeek([1, 2, 3, 4, 5, 6, 0]);
                  setBulkEmployeeIds([]);
                  setIsBulkModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#202020] hover:bg-[#FFE160]/20 text-[#202020] dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                title="Bulk Deploy schedules for multiple employees at once"
              >
                <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" aria-hidden="true" />
                <span>Bulk Deploy</span>
              </button>

              <button
                type="button"
                onClick={handleExportCSV}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/5 text-[#202020] dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" aria-hidden="true" />
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenAdd()}
                className="px-4 py-2 rounded-xl bg-[#FFD416] hover:bg-[#FFE160] text-[#202020] border border-[#FFD416] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#202020]" aria-hidden="true" />
                <span>Add Assignment</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-[#18181A] p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-xs font-bold" role="group" aria-label="Schedule view mode">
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
            aria-label="Previous period"
            onClick={() => handleNavigateDate('prev')}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-[#FFE160]/20 text-[#202020] dark:text-gray-300 transition-colors cursor-pointer"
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
                {currentAnchorDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
              </span>
            </div>
          )}

          <button
            type="button"
            aria-label="Next period"
            onClick={() => handleNavigateDate('next')}
            className="p-2 rounded-xl border border-slate-200 dark:border-white/10 hover:bg-[#FFE160]/20 text-[#202020] dark:text-gray-300 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setCurrentDateStr(getTodayIso())}
            className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageSchedule && viewMode === 'daily' && (
            <button
              type="button"
              onClick={() => handleOpenHolidayModal(currentDateStr)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202020] hover:bg-amber-50 dark:hover:bg-amber-500/10 text-xs font-bold text-slate-700 dark:text-gray-200 flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Set Public Holiday (Day Off) or Important Day on this date"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              <span>Mark Date</span>
            </button>
          )}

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

      {/* Friday Midday / Siang Warning Banner for Muslim Male Employees */}
      {(() => {
        const activeDateSet = new Set<string>(
          viewMode === 'daily'
            ? [currentDateStr]
            : viewMode === 'weekly'
              ? weeklyDays.map((d) => d.iso)
              : monthlyDays.map((d) => d.iso)
        );
        const conflicts = visibleSchedules
          .filter((s) => activeDateSet.has(s.date))
          .map((s) => {
            const emp = employees.find(
              (e) =>
                e.id === s.employeeId ||
                e.employeeNo === s.employeeId ||
                e.employeeNo === s.employeeCode
            );
            const warn = getFridayMiddayWarning(s.date, s.shiftCode, emp, shifts);
            return warn ? { schedule: s, emp, warn } : null;
          })
          .filter((x): x is { schedule: ScheduleAssignment; emp: any; warn: string } => Boolean(x));

        if (conflicts.length === 0) return null;

        return (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-2xl p-3.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <div className="font-bold">
                Friday Warning: Muslim male CTSO staff detected
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-amber-800 dark:text-amber-300 mt-1">
                {conflicts.map((c) => (
                  <span key={c.schedule.id} className="inline-flex items-center gap-1">
                    <span aria-hidden="true">&bull;</span>
                    <span>
                      {c.schedule.employeeName} ({formatDateDMY(c.schedule.date)})
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fatigue / Clopening (< 9h rest) Warning Banner (Admin & SPV only) */}
      {canManageSchedule && (() => {
        const activeDateSet = new Set<string>(
          viewMode === 'daily'
            ? [currentDateStr]
            : viewMode === 'weekly'
              ? weeklyDays.map((d) => d.iso)
              : monthlyDays.map((d) => d.iso)
        );
        const clopenings = detectClopeningConflicts(visibleSchedules, shifts, activeDateSet, 9);
        const activeDatesArr = Array.from(activeDateSet);
        const streaks = detectConsecutiveWorkStreaks(visibleSchedules, shifts, 7).filter((s) =>
          activeDatesArr.some((d) => d >= s.startDate && d <= s.endDate)
        );
        if (clopenings.length === 0 && streaks.length === 0) return null;

        return (
          <div className="space-y-2.5">
            {clopenings.length > 0 && (
              <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-2xl p-3.5 flex items-start gap-2.5 text-rose-900 dark:text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs leading-relaxed">
                  <div className="font-bold">
                    Fatigue Warning: Short rest turnaround (&lt; 9h) detected ({clopenings.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-rose-800 dark:text-rose-300 mt-1">
                    {clopenings.slice(0, 8).map((c) => (
                      <span key={`${c.employeeId}-${c.prevDate}-${c.nextDate}`} className="inline-flex items-center gap-1">
                        <span aria-hidden="true">&bull;</span>
                        <span>
                          {c.employeeName}: {c.prevShift} ({formatDateDMY(c.prevDate)}) → {c.nextShift} ({formatDateDMY(c.nextDate)}) [{c.restHours}h rest]
                        </span>
                      </span>
                    ))}
                    {clopenings.length > 8 && (
                      <span className="font-semibold">+{clopenings.length - 8} more</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {streaks.length > 0 && (
              <div className="bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800/60 rounded-2xl p-3.5 flex items-start gap-2.5 text-orange-900 dark:text-orange-200">
                <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs leading-relaxed">
                  <div className="font-bold">
                    Consecutive Work Streaks (&gt; 6 days) detected ({streaks.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-orange-800 dark:text-orange-300 mt-1">
                    {streaks.slice(0, 8).map((s) => (
                      <span key={`${s.employeeId}-${s.startDate}-${s.endDate}`} className="inline-flex items-center gap-1">
                        <span aria-hidden="true">&bull;</span>
                        <span>
                          {s.employeeName}: {s.streakDays}d ({formatDateDMY(s.startDate)} – {formatDateDMY(s.endDate)})
                        </span>
                      </span>
                    ))}
                    {streaks.length > 8 && (
                      <span className="font-semibold">+{streaks.length - 8} more</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Daily View Date Marker Banner (Hari Besar / Hari Penting visible to all employees) */}
      {viewMode === 'daily' && (() => {
        const dailyHoliday = holidays[currentDateStr];
        const dailyImportant = !dailyHoliday ? importantDays[currentDateStr] : undefined;
        if (!dailyHoliday && !dailyImportant) return null;

        const isHoliday = Boolean(dailyHoliday);
        return (
          <div
            onClick={() => handleDateHeaderClick(currentDateStr)}
            className={`rounded-2xl px-4 py-2.5 border flex items-center justify-between gap-3 text-xs cursor-pointer hover:opacity-95 transition-opacity ${
              isHoliday
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/50 text-rose-900 dark:text-rose-200'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Bookmark
                className={`w-4 h-4 shrink-0 ${
                  isHoliday ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
                }`}
                aria-hidden="true"
              />
              <span className="font-bold shrink-0">
                {isHoliday ? 'Public Holiday (Day Off):' : 'Important Day:'}
              </span>
              <span className="font-semibold truncate">{dailyHoliday || dailyImportant}</span>
            </div>
            {canManageSchedule && (
              <span className="text-[10px] font-bold uppercase tracking-wider opacity-75 shrink-0">Edit</span>
            )}
          </div>
        );
      })()}

      {/* VIEW 1: DAILY KANBAN VIEW (PRD Section 5.2) */}
      {viewMode === 'daily' && (() => {
        const getDailyShiftOrderRank = (code: string): number => {
          const c = (code || '').trim().toLowerCase();
          if (c === 'pagi 7' || c === 'pagi7') return 1;
          if (c === 'pagi 8' || c === 'pagi8') return 2;
          if (c === 'siang') return 3;
          if (c === 'sore') return 4;
          if (c === 'malam') return 5;
          if (c === 'off' || c === 'day off' || c === 'libur') return 6;
          if (c.includes('cuti')) return 7;
          if (c.includes('ijin') || c.includes('izin')) return 8;
          if (c.includes('sakit')) return 9;
          return 100;
        };

        const orderedDailyShifts = [...shifts].sort((a, b) => {
          const rankDiff = getDailyShiftOrderRank(a.code) - getDailyShiftOrderRank(b.code);
          if (rankDiff !== 0) return rankDiff;
          return (a.code || '').localeCompare(b.code || '', 'id', { numeric: true, sensitivity: 'base' });
        });

        const isDailyAutoOffDay =
          parseLocalDate(currentDateStr).getDay() === 0 || Boolean(holidays[currentDateStr]);
        const explicitDailySchedules = visibleSchedules.filter((s) => s.date === currentDateStr);
        const noShiftEmployees = !isDailyAutoOffDay
          ? filteredEmployees.filter(
              (emp) =>
                emp.status !== 'inactive' &&
                !explicitDailySchedules.some(
                  (s) =>
                    s.employeeId === emp.id ||
                    s.employeeId === emp.employeeNo ||
                    s.employeeCode === emp.employeeNo
                )
            )
          : [];

        return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 items-start">
          {orderedDailyShifts.map((sh) => {
            const shIsOff = isOffShiftCode(sh.code, shifts);
            const hasEmpFilter = selectedEmployeeIds.length > 0;
            const explicitItems = explicitDailySchedules.filter((s) => {
              if (s.shiftCode !== sh.code) return false;
              if (!hasEmpFilter) return true;
              return filteredEmployees.some(
                (emp) =>
                  s.employeeId === emp.id ||
                  s.employeeId === emp.employeeNo ||
                  s.employeeCode === emp.employeeNo
              );
            });

            // Auto-assign OFF on Sundays & Public Holidays for active employees without an explicit schedule
            const autoOffItems: ScheduleAssignment[] =
              sh.code === 'OFF' && isDailyAutoOffDay
                ? filteredEmployees
                    .filter(
                      (emp) =>
                        emp.status !== 'inactive' &&
                        !explicitDailySchedules.some(
                          (s) =>
                            s.employeeId === emp.id ||
                            s.employeeId === emp.employeeNo ||
                            s.employeeCode === emp.employeeNo
                        )
                    )
                    .map((emp) => ({
                      id: `auto_off_${currentDateStr}_${emp.id}`,
                      employeeId: emp.id,
                      employeeName: emp.name,
                      employeeCode: emp.employeeNo,
                      date: currentDateStr,
                      shiftCode: 'OFF',
                      location: emp.defaultLocation,
                      publicationStatus: 'Published' as const
                    }))
                : [];

            const items = [...explicitItems, ...autoOffItems];

            const pendingItems = pendingGhostList.filter((g) => {
              if (g.date !== currentDateStr) return false;
              if (!matchesShiftColumnCode(g.targetShiftCode, sh.code, sh.name)) return false;
              if (items.some((it) => it.employeeId === g.employeeId || it.employeeCode === g.employeeCode)) {
                return false;
              }
              if (!hasEmpFilter) return true;
              return filteredEmployees.some(
                (emp) =>
                  emp.id === g.employeeId ||
                  emp.employeeNo === g.employeeCode ||
                  emp.name.trim().toLowerCase() === g.employeeName.trim().toLowerCase()
              );
            });

            const isDropTarget = canManageSchedule && dragOverShiftCode === sh.code;

            return (
              <div
                key={sh.id}
                onDragOver={(e) => {
                  if (!canManageSchedule) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverShiftCode !== sh.code) setDragOverShiftCode(sh.code);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverShiftCode((prev) => (prev === sh.code ? null : prev));
                  }
                }}
                onDrop={(e) => handleDropToShift(sh.code, e)}
                className={`bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col transition-all ${
                  isDropTarget ? 'ring-2 ring-[#F9C900] bg-amber-50/40 dark:bg-amber-500/[0.06]' : ''
                }`}
              >
                {/* Dynamic Shift Column Header */}
                <div
                  className="px-3.5 py-2.5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between bg-white dark:bg-[#18181A]"
                >
                  <div>
                    <span
                      style={{
                        backgroundColor: sh.color || '#0284C7',
                        color: sh.textColor || getContrastTextColor(sh.color || '#0284C7')
                      }}
                      className="text-xs font-black font-mono px-2.5 py-0.5 rounded-lg shadow-2xs inline-block"
                    >
                      {sh.code}
                    </span>
                    <div className="text-[10px] text-slate-500 dark:text-gray-400 font-mono mt-1">
                      {shIsOff ? 'Off' : `${sh.startTime} - ${sh.endTime}`}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-gray-200 border border-slate-200 dark:border-white/10 font-mono">
                    {items.length}
                  </span>
                </div>

                {/* Column Cards */}
                <div className="p-2.5 flex flex-col gap-2 bg-slate-50/50 dark:bg-white/[0.02]">
                  {items.length === 0 && pendingItems.length === 0 ? (
                    <div className="min-h-[72px] flex items-center justify-center text-center text-[11px] text-slate-400 dark:text-gray-500">Empty</div>
                  ) : (
                    <div className="space-y-2">
                      {items.map((item) => {
                        const noteBadge = getScheduleNoteBadge(item.note);
                        return (
                          <EmployeeAssignmentCard
                            key={item.id}
                            employeeId={item.employeeId}
                            employeeCode={item.employeeCode}
                            employeeName={item.employeeName}
                            shiftCode={item.shiftCode || sh.code}
                            jobdeskCode={!shIsOff ? item.jobdeskCode : undefined}
                            location={!shIsOff ? (item.location || 'Badung') : undefined}
                            cardClassName={getShiftBadgeStyle(sh.code).card}
                            isDraft={item.publicationStatus === 'Draft'}
                            noteBadge={noteBadge}
                            employees={employees}
                            draggable={canManageSchedule}
                            isDragging={draggedAssignmentId === item.id}
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', item.id);
                              e.dataTransfer.effectAllowed = 'move';
                              setDraggedAssignmentId(item.id);
                            }}
                            onDragEnd={() => {
                              setDraggedAssignmentId(null);
                              setDragOverShiftCode(null);
                            }}
                            onClick={() => {
                              if (item.id.startsWith('auto_off_')) {
                                if (canManageSchedule) {
                                  handleOpenAdd(item.employeeId, currentDateStr);
                                } else {
                                  setViewingAssignment(item);
                                }
                              } else {
                                handleOpenEdit(item);
                              }
                            }}
                          />
                        );
                      })}

                      {pendingItems.map((ghost) => (
                        <button
                          key={`ghost-${ghost.key}-${ghost.targetShiftCode}`}
                          type="button"
                          onClick={() => {
                            if (canManageSchedule) setDetailPreviewTarget(ghost.target);
                          }}
                          title={ghost.tooltip}
                          className={`relative w-full text-left p-3 rounded-xl border border-dashed border-slate-300/85 dark:border-white/20 bg-slate-50/75 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 opacity-75 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 transition-all space-y-1.5 ${
                            canManageSchedule ? 'cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-white/10">
                            <span className="text-xs font-semibold truncate">
                              {ghost.employeeName}
                            </span>
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-slate-300 shrink-0 ml-2">
                              Pending
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-[10px] opacity-80 font-mono truncate">
                              {ghost.employeeCode}
                            </span>
                            {!shIsOff && (
                              <span className="text-[10px] font-semibold opacity-85 shrink-0">
                                {ghost.location}
                              </span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {canManageSchedule && (
                    <button
                      type="button"
                      onClick={() => handleOpenAdd(undefined, currentDateStr, sh.code)}
                      className="w-full py-2 border border-dashed border-slate-300 dark:border-white/15 hover:border-[#F9C900] dark:hover:border-[#F9C900] bg-white/60 dark:bg-white/[0.02] hover:bg-[#F9C900]/10 rounded-xl text-[11px] font-bold text-slate-500 dark:text-gray-300 hover:text-[#111111] dark:hover:text-white flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />Add</button>
                  )}
                </div>
              </div>
            );
          })}

          {/* No Shift Pipeline Column */}
          <div
            onDragOver={(e) => {
              if (!canManageSchedule) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dragOverShiftCode !== '__NO_SHIFT__') setDragOverShiftCode('__NO_SHIFT__');
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverShiftCode((prev) => (prev === '__NO_SHIFT__' ? null : prev));
              }
            }}
            onDrop={(e) => handleDropToShift(null, e)}
            className={`bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.03)] overflow-hidden flex flex-col transition-all ${
              canManageSchedule && dragOverShiftCode === '__NO_SHIFT__'
                ? 'ring-2 ring-[#F9C900] bg-amber-50/40 dark:bg-amber-500/[0.06]'
                : ''
            }`}
          >
            <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between bg-white dark:bg-[#18181A]">
              <div>
                <span className="text-xs font-black font-mono px-2.5 py-0.5 rounded-lg shadow-2xs inline-block bg-slate-200 dark:bg-white/15 text-slate-700 dark:text-slate-200">
                  No Shift
                </span>
                <div className="text-[10px] text-slate-500 dark:text-gray-400 font-mono mt-1">
                  Unscheduled
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-gray-200 border border-slate-200 dark:border-white/10 font-mono">
                {noShiftEmployees.length}
              </span>
            </div>

            <div
              className={`p-2.5 flex flex-col gap-2 bg-slate-50/50 dark:bg-white/[0.02] ${
                canManageSchedule ? 'min-h-[132px]' : 'min-h-[92px]'
              }`}
            >
              {noShiftEmployees.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-center text-[11px] text-slate-400 dark:text-gray-500">
                  All employees scheduled
                </div>
              ) : (
                <div className="space-y-2">
                  {noShiftEmployees.map((emp) => {
                    const virtualId = `no_shift_${currentDateStr}_${emp.id}`;
                    return (
                      <EmployeeAssignmentCard
                        key={virtualId}
                        employeeId={emp.id}
                        employeeCode={emp.employeeNo}
                        employeeEmail={emp.email}
                        employeeName={emp.name}
                        location={emp.defaultLocation || 'Badung'}
                        dashed
                        employees={employees}
                        draggable={canManageSchedule}
                        isDragging={draggedAssignmentId === virtualId}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', virtualId);
                          e.dataTransfer.effectAllowed = 'move';
                          setDraggedAssignmentId(virtualId);
                        }}
                        onDragEnd={() => {
                          setDraggedAssignmentId(null);
                          setDragOverShiftCode(null);
                        }}
                        title={canManageSchedule ? 'Click or drag to assign shift' : undefined}
                        onClick={() => {
                          if (canManageSchedule) {
                            handleOpenAdd(emp.id, currentDateStr);
                          }
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {/* VIEW 2: WEEKLY TABLE VIEW (PRD Section 5.3) */}
      {viewMode === 'weekly' && (
        <div className="bg-white dark:bg-[#18181A] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-auto max-h-[calc(100vh-230px)] min-h-[360px]">
            <table className="w-full text-left border-separate border-spacing-0 text-xs">
              <thead className="text-slate-700 dark:text-gray-300 font-bold">
                <tr>
                  <th className="py-3 px-4 min-w-[200px] sticky left-0 top-0 bg-slate-50 dark:bg-[#1E1E22] z-30 border-r border-b border-slate-200 dark:border-white/10 text-slate-900 dark:text-white shadow-[2px_2px_6px_-2px_rgba(15,23,42,0.08)]">
                    CTSO Employees ({filteredEmployees.length})
                  </th>
                  {weeklyDays.map((d) => {
                    const isSunday = d.dayName === 'Sun';
                    const holidayName = holidays[d.iso];
                    const importantName = !holidayName ? importantDays[d.iso] : undefined;

                    return (
                      <th
                        key={d.iso}
                        onClick={() => handleDateHeaderClick(d.iso)}
                        className={`py-3 px-3 text-center min-w-[120px] sticky top-0 z-20 border-b border-slate-200 dark:border-white/10 transition-colors ${
                          canManageSchedule || holidayName || importantName ? 'cursor-pointer hover:opacity-95' : ''
                        } ${
                          d.isToday
                            ? 'bg-orange-50 dark:bg-[#2B2214] text-orange-800 dark:text-amber-400 border-x border-[#CBD5E1] dark:border-white/10'
                            : holidayName
                            ? 'bg-rose-100 dark:bg-[#3A1620] text-rose-950 dark:text-rose-100 border-x border-rose-200 dark:border-rose-900/50'
                            : importantName
                            ? 'bg-amber-50 dark:bg-[#2E2510] text-amber-950 dark:text-amber-100 border-x border-amber-300/80 dark:border-amber-700/50'
                            : isSunday
                            ? 'bg-rose-50 dark:bg-[#2A161D] text-rose-800 dark:text-rose-300 border-x border-rose-200/80 dark:border-rose-900/40'
                            : 'bg-slate-50 dark:bg-[#1E1E22] hover:bg-slate-100 dark:hover:bg-[#26262B]'
                        }`}
                        title={
                          importantName
                            ? `Important Day: ${importantName}${canManageSchedule ? ' (Click to edit)' : ''}`
                            : holidayName
                            ? `Public Holiday: ${holidayName}${canManageSchedule ? ' (Click to edit)' : ''}`
                            : canManageSchedule
                            ? 'Click to set Public Holiday / Important Day'
                            : undefined
                        }
                      >
                        <div
                          className={`text-[10px] uppercase font-bold ${
                            isSunday || holidayName
                              ? 'text-rose-600 dark:text-rose-400 font-extrabold'
                              : importantName
                              ? 'text-amber-700 dark:text-amber-400 font-extrabold'
                              : 'text-slate-400 dark:text-gray-400'
                          }`}
                        >
                          {d.dayName}
                        </div>
                        <div
                          className={`text-sm font-extrabold font-mono ${
                            isSunday || holidayName
                              ? 'text-rose-700 dark:text-rose-300 font-black'
                              : importantName
                              ? 'text-amber-900 dark:text-amber-200 font-black'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {d.dayNumber} {d.monthName}
                        </div>
                        {holidayName && (
                          <div
                            className="mt-1 px-1.5 py-0.5 rounded-md bg-rose-600 text-white font-extrabold text-[9px] uppercase tracking-wide truncate shadow-2xs"
                            title={holidayName}
                          >
                            {holidayName}
                          </div>
                        )}
                        {importantName && (
                          <div
                            className="mt-1 px-1.5 py-0.5 rounded-md bg-amber-400 text-[#111111] font-extrabold text-[9px] uppercase tracking-wide truncate shadow-2xs inline-flex items-center justify-center gap-1 max-w-full"
                            title={`Important Day: ${importantName}`}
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
                    {/* Sticky Employee Name Column (No Job Area under name) */}
                    <td className="py-2.5 px-4 sticky left-0 bg-white dark:bg-[#18181A] group-hover:bg-slate-50 dark:group-hover:bg-[#202024] z-10 border-r border-b border-slate-200 dark:border-white/10 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)] transition-colors">
                      <div className="font-bold text-slate-900 dark:text-white">{emp.name}</div>
                      <div className="text-[10px] text-slate-400 dark:text-gray-400 font-mono">
                        {emp.employeeNo}
                      </div>
                    </td>

                    {/* 7 Days Grid Cells */}
                    {weeklyDays.map((day) => {
                      const assignment = visibleSchedules.find(
                        (s) =>
                          (s.employeeId === emp.id ||
                            s.employeeId === emp.employeeNo ||
                            s.employeeCode === emp.employeeNo) &&
                          s.date === day.iso
                      );
                      const isSunday = day.dayName === 'Sun';
                      const holidayName = holidays[day.iso];
                      const importantName = !holidayName ? importantDays[day.iso] : undefined;
                      const pendingGhost = getPendingGhostForCell(emp, day.iso);

                      const noteBadge = assignment ? getScheduleNoteBadge(assignment.note) : null;

                      return (
                        <td
                          key={day.iso}
                          onClick={() => {
                            if (pendingGhost && canManageSchedule) {
                              setDetailPreviewTarget(pendingGhost.target);
                            } else if (assignment) {
                              handleOpenEdit(assignment);
                            } else if (canManageSchedule) {
                              handleOpenAdd(emp.id, day.iso);
                            }
                          }}
                          className={`relative py-2 px-2 text-center align-middle border-b border-slate-100 dark:border-white/5 cursor-pointer hover:bg-slate-100/60 dark:hover:bg-white/[0.05] transition-colors ${
                            day.isToday
                              ? 'bg-orange-50/20 dark:bg-amber-500/5'
                              : holidayName
                              ? 'bg-rose-50/50 dark:bg-rose-950/20 border-x border-rose-200/40 dark:border-rose-900/30'
                              : importantName
                              ? 'bg-amber-50/35 dark:bg-amber-500/[0.04] border-x border-amber-200/40 dark:border-amber-800/30'
                              : isSunday
                              ? 'bg-rose-50/30 dark:bg-rose-950/10 border-x border-rose-200/30 dark:border-rose-900/20'
                              : ''
                          }`}
                        >
                          {noteBadge && !pendingGhost && (
                            <span
                              className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full z-[1] ${noteBadge.dotClass}`}
                              title={noteBadge.cleanText}
                              aria-label={noteBadge.cleanText}
                            />
                          )}
                          {pendingGhost ? (
                            <div
                              className="py-2 px-2 rounded-xl border border-dashed border-slate-300/85 dark:border-white/20 bg-slate-50/70 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 opacity-75 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 flex flex-col items-center justify-center text-center transition-all"
                              title={pendingGhost.tooltip}
                            >
                              <div className="font-mono font-black text-[10px] uppercase tracking-tight leading-tight">
                                {pendingGhost.targetShiftCode === 'OFF' ? 'DAY OFF' : pendingGhost.targetShiftCode}
                              </div>
                              {pendingGhost.beforeShiftCode && (
                                <div className="text-[8px] font-semibold mt-0.5 opacity-80 leading-tight">
                                  {pendingGhost.beforeShiftCode} &rarr;
                                </div>
                              )}
                            </div>
                          ) : assignment ? (
                            isOffShiftCode(assignment.shiftCode, shifts) ? (
                              <div
                                className={`py-2 px-1.5 rounded-xl border-0 flex flex-col items-center justify-center text-center font-black text-[10px] tracking-wider uppercase transition-all ${
                                  getShiftBadgeStyle(assignment.shiftCode).card
                                } ${
                                  assignment.publicationStatus === 'Draft'
                                    ? 'ring-2 ring-amber-400/90 ring-offset-1'
                                    : ''
                                }`}
                              >
                                <div className="font-mono font-black text-[9px] text-center w-full leading-tight">
                                  {assignment.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : assignment.shiftCode}
                                </div>
                              </div>
                            ) : (
                              <div
                                className={`py-1.5 px-1.5 rounded-xl border-0 flex flex-col items-center justify-center text-center transition-all ${
                                  getShiftBadgeStyle(assignment.shiftCode).card
                                } ${
                                  assignment.publicationStatus === 'Draft'
                                    ? 'ring-2 ring-amber-400/90 ring-offset-1'
                                    : ''
                                }`}
                              >
                                <div className="font-mono font-black text-[10px] text-center w-full uppercase tracking-tight leading-tight">
                                  {assignment.shiftCode}
                                </div>
                                <div className="text-[8.5px] font-mono font-bold text-center mt-0.5 opacity-90 leading-tight">
                                  {getShiftHours(assignment.shiftCode)}
                                </div>
                                <div className="text-[8px] font-semibold text-center mt-0.5 opacity-75 truncate max-w-full leading-tight">
                                  {assignment.location || 'Badung'}
                                </div>
                              </div>
                            )
                          ) : isSunday || holidayName ? (
                            <div
                              className={`py-2 px-1.5 rounded-xl border-0 flex flex-col items-center justify-center text-center font-black text-[10px] tracking-wider uppercase transition-all opacity-90 ${
                                getShiftBadgeStyle('OFF').card
                              }`}
                              title={holidayName ? `Public Holiday: ${holidayName} (Click to edit)` : 'Sunday — automatic Weekly Day Off (Click to edit)'}
                            >
                              <div className="font-mono font-black text-[9px] text-center w-full leading-tight">
                                WEEKLY DAY OFF
                              </div>
                            </div>
                          ) : (
                            <div
                              className="w-6 h-6 rounded-full bg-slate-200/80 dark:bg-white/10 hover:bg-[#F9C900] hover:text-[#111111] text-slate-500 dark:text-gray-400 font-extrabold text-xs flex items-center justify-center mx-auto transition-all"
                              title="Add Shift"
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

      {/* VIEW 3: MONTHLY TABLE VIEW (PRD Section 5.4) */}
      {viewMode === 'monthly' && (
        <div className="bg-white dark:bg-[#18181A] rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.03)] overflow-hidden">
          <div className="overflow-auto max-h-[calc(100vh-230px)] min-h-[360px]">
            <table className="w-full text-left border-separate border-spacing-0 text-xs">
              <thead className="text-slate-700 dark:text-gray-300 font-bold">
                <tr>
                  <th className="py-2 px-3 min-w-[210px] max-w-[260px] sticky left-0 top-0 bg-slate-50 dark:bg-[#1E1E22] z-30 border-r border-b border-slate-200 dark:border-white/10 text-slate-900 dark:text-white font-bold shadow-[2px_2px_6px_-2px_rgba(15,23,42,0.08)]">
                    CTSO Employees ({filteredEmployees.length})
                  </th>
                  {monthlyDays.map((d) => {
                    const isSunday = d.dayName === 'Sun' || d.dayName === 'Sunday';
                    const holidayName = holidays[d.iso];
                    const importantName = !holidayName ? importantDays[d.iso] : undefined;
                    return (
                      <th
                        key={d.iso}
                        onClick={() => handleDateHeaderClick(d.iso)}
                        className={`py-1.5 px-0.5 text-center min-w-[56px] sticky top-0 z-20 border-b border-slate-200 dark:border-white/10 transition-colors ${
                          canManageSchedule || holidayName || importantName ? 'cursor-pointer hover:opacity-95' : ''
                        } ${
                          d.isToday
                            ? 'bg-orange-50 dark:bg-[#2B2214] text-orange-800 dark:text-amber-400 border-x border-[#CBD5E1] dark:border-white/10'
                            : holidayName
                            ? 'bg-rose-100 dark:bg-[#3A1620] text-rose-950 dark:text-rose-100 border-x border-rose-200 dark:border-rose-900/50'
                            : importantName
                            ? 'bg-amber-50 dark:bg-[#2E2510] text-amber-950 dark:text-amber-100 border-x border-amber-300/80 dark:border-amber-700/50'
                            : isSunday
                            ? 'bg-rose-50 dark:bg-[#2A161D] text-rose-800 dark:text-rose-300 border-x border-rose-200/80 dark:border-rose-900/40'
                            : 'bg-slate-50 dark:bg-[#1E1E22] hover:bg-slate-100 dark:hover:bg-[#26262B]'
                        }`}
                        title={
                          holidayName
                            ? `${d.dayNumber} ${d.monthName} • Public Holiday: ${holidayName}`
                            : importantName
                            ? `${d.dayNumber} ${d.monthName} • Important Day: ${importantName}`
                            : canManageSchedule
                            ? `${d.dayNumber} ${d.monthName} — Click to set Public Holiday / Important Day`
                            : `${d.dayNumber} ${d.monthName}`
                        }
                      >
                        <div
                          className={`text-[8.5px] uppercase font-bold leading-none ${
                            isSunday || holidayName
                              ? 'text-rose-600 dark:text-rose-400 font-extrabold'
                              : importantName
                              ? 'text-amber-700 dark:text-amber-400 font-extrabold'
                              : 'text-slate-400 dark:text-gray-400'
                          }`}
                        >
                          {d.dayName}
                        </div>
                        <div
                          className={`text-[11px] font-black font-mono leading-tight mt-0.5 ${
                            isSunday || holidayName
                              ? 'text-rose-900 dark:text-rose-300'
                              : importantName
                              ? 'text-amber-900 dark:text-amber-200'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {d.dayNumber}
                        </div>
                        {holidayName && (
                          <div className="mt-0.5 px-1 py-0.2 rounded text-[7.5px] font-bold bg-rose-600 text-white truncate max-w-[50px] mx-auto shadow-2xs">
                            {holidayName}
                          </div>
                        )}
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
                    <td className="py-1 px-3 sticky left-0 bg-white dark:bg-[#18181A] group-hover:bg-slate-50 dark:group-hover:bg-[#202024] z-10 border-r border-b border-slate-200 dark:border-white/10 font-bold text-slate-900 dark:text-white shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)] transition-colors min-w-[210px] max-w-[260px]">
                      <div className="text-[11px] leading-tight truncate" title={emp.name}>{emp.name}</div>
                      <div className="text-[9px] text-slate-400 font-mono font-normal truncate">{emp.employeeNo}</div>
                    </td>
                    {monthlyDays.map((d) => {
                      const assignment = visibleSchedules.find(
                        (s) =>
                          (s.employeeId === emp.id ||
                            s.employeeId === emp.employeeNo ||
                            s.employeeCode === emp.employeeNo) &&
                          s.date === d.iso
                      );
                      const isSunday = d.dayName === 'Sun' || d.dayName === 'Sunday';
                      const hasHoliday = !!holidays[d.iso];
                      const hasImportant = !hasHoliday && !!importantDays[d.iso];
                      const pendingGhost = getPendingGhostForCell(emp, d.iso);

                      const noteBadge = assignment ? getScheduleNoteBadge(assignment.note) : null;

                      return (
                        <td
                          key={d.iso}
                          onClick={() => {
                            if (pendingGhost && canManageSchedule) {
                              setDetailPreviewTarget(pendingGhost.target);
                            } else if (assignment) {
                              handleOpenEdit(assignment);
                            } else if (canManageSchedule) {
                              handleOpenAdd(emp.id, d.iso);
                            }
                          }}
                          className={`relative p-[1.5px] text-center align-middle border-b border-slate-100 dark:border-white/5 cursor-pointer hover:bg-slate-100/60 dark:hover:bg-white/[0.05] transition-colors ${
                            d.isToday
                              ? 'bg-orange-50/20 dark:bg-amber-500/5'
                              : hasHoliday
                              ? 'bg-rose-50/35 dark:bg-rose-950/25'
                              : hasImportant
                              ? 'bg-amber-50/25 dark:bg-amber-500/[0.04]'
                              : isSunday
                              ? 'bg-rose-50/25 dark:bg-rose-950/15'
                              : ''
                          }`}
                        >
                          {noteBadge && !pendingGhost && (
                            <span
                              className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full z-[1] ${noteBadge.dotClass}`}
                              title={noteBadge.cleanText}
                              aria-label={noteBadge.cleanText}
                            />
                          )}
                          {pendingGhost ? (
                            <div
                              title={pendingGhost.tooltip}
                              className="h-8 w-full px-1 rounded-[5px] border border-dashed border-slate-300/85 dark:border-white/20 bg-slate-50/70 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 opacity-75 hover:opacity-100 hover:border-[#F9C900] dark:hover:border-[#F9C900]/60 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center text-center transition-all"
                            >
                              <span className="font-mono font-black text-[8.5px] uppercase tracking-tight leading-none whitespace-nowrap truncate">
                                {pendingGhost.targetShiftCode === 'OFF' ? 'DAY OFF' : pendingGhost.targetShiftCode}
                              </span>
                            </div>
                          ) : assignment ? (
                            isOffShiftCode(assignment.shiftCode, shifts) ? (
                              <div
                                title={assignment.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : assignment.shiftCode}
                                className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center font-black uppercase transition-all ${
                                  getShiftBadgeStyle(assignment.shiftCode).card
                                } ${
                                  assignment.publicationStatus === 'Draft'
                                    ? 'ring-2 ring-amber-400/90 ring-inset'
                                    : ''
                                }`}
                              >
                                <div className="font-mono font-black text-[8.5px] tracking-tighter text-center w-full leading-none whitespace-nowrap truncate">
                                  {assignment.shiftCode === 'OFF' ? 'DAY OFF' : assignment.shiftCode}
                                </div>
                              </div>
                            ) : (
                              <div
                                title={`${assignment.shiftCode} (${getShiftHours(assignment.shiftCode)}) • ${assignment.location || 'Badung'}`}
                                className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center transition-all ${
                                  getShiftBadgeStyle(assignment.shiftCode).card
                                } ${
                                  assignment.publicationStatus === 'Draft'
                                    ? 'ring-2 ring-amber-400/90 ring-inset'
                                    : ''
                                }`}
                              >
                                <div className="font-mono font-black text-[9px] text-center w-full uppercase tracking-tight leading-none whitespace-nowrap truncate">
                                  {assignment.shiftCode}
                                </div>
                              </div>
                            )
                          ) : isSunday || hasHoliday ? (
                            <div
                              className={`h-8 w-full px-1 rounded-[5px] border-0 flex items-center justify-center text-center font-black uppercase transition-all opacity-90 ${
                                getShiftBadgeStyle('OFF').card
                              }`}
                              title={hasHoliday ? `Public Holiday: ${holidays[d.iso]} (Click to edit)` : 'Sunday — automatic Weekly Day Off (Click to edit)'}
                            >
                              <div className="font-mono font-black text-[8.5px] tracking-tighter text-center w-full leading-none whitespace-nowrap">
                                DAY OFF
                              </div>
                            </div>
                          ) : (
                            <div
                              className="h-8 w-full flex items-center justify-center"
                              title="Add Shift"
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

      {/* MODAL 1: MANUAL ASSIGNMENT / EDIT (PRD 5.6 & 5.7) */}
      <Modal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        title={editingId ? 'Edit Schedule Assignment' : 'Add Manual Schedule Assignment'}
        size="md"
      >
        <form onSubmit={handleSaveManual} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">Employee</label>
            <select
              value={formEmployeeId}
              onChange={(e) => setFormEmployeeId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-white bg-white dark:bg-[#202023] focus:outline-none focus:border-[#F9C900]"
              required
            >
              {[...activeEmployees]
                .sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }))
                .map((e) => (
                <option key={e.id} value={e.id} className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white">
                  {e.name} ({e.employeeNo})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <ModernDatePicker
                value={formDate}
                onChange={(d) => setFormDate(d)}
                label="Assignment Date"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1.5">Shift Code</label>
              <select
                value={formShiftCode}
                onChange={(e) => setFormShiftCode(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-white bg-white dark:bg-[#202020] focus:outline-none focus:border-[#FFD416]"
                required
              >
                {orderedShifts.map((s) => (
                  <option key={s.id} value={s.code} className="bg-white dark:bg-[#202020] text-slate-800 dark:text-white">
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!isOffShiftCode(formShiftCode, shifts) && (
            <div className="p-3 bg-[#F4F4F4] dark:bg-white/5 rounded-xl border border-slate-200/60 dark:border-white/10">
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">Work Location</label>
              <select
                value={formLocation}
                onChange={(e) => setFormLocation(e.target.value as WorkLocation)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-white bg-white dark:bg-[#202020] focus:outline-none focus:border-[#FFD416]"
              >
                <option value="Badung">Badung</option>
                <option value="Bangli">Bangli</option>
                <option value="Buleleng">Buleleng</option>
                <option value="Denpasar">Denpasar</option>
                <option value="Gianyar">Gianyar</option>
                <option value="Jembrana">Jembrana</option>
                <option value="Karangasem">Karangasem</option>
                <option value="Klungkung">Klungkung</option>
                <option value="Tabanan">Tabanan</option>
              </select>
            </div>
          )}

          {/* Note Input (PRD Note on Block) */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1 flex items-center justify-between gap-2 flex-wrap">
              <span className="flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-amber-500" />
                <span>Roster Notes</span>
                {getScheduleNoteBadge(formNote)?.isFromRequest && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40">
                    From Employee Request / Leave
                  </span>
                )}
              </span>
              <span className="text-[10px] text-slate-400 font-normal">Readable by viewers</span>
            </label>
            <textarea
              value={formNote}
              onChange={(e) => setFormNote(e.target.value)}
              rows={2}
              placeholder="Handover notes, shift instructions, special notes..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202020] text-xs text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FFD416]/30 resize-none"
            />
          </div>

          {(() => {
            const selectedEmp = employees.find((e) => e.id === formEmployeeId);
            const fridayWarn = getFridayMiddayWarning(formDate, formShiftCode, selectedEmp, shifts);
            if (!fridayWarn) return null;
            return (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="font-semibold leading-relaxed">{fridayWarn}</div>
              </div>
            );
          })()}

          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-white/10">
            {editingId ? (
              <button
                type="button"
                onClick={() => handleDelete(editingId)}
                className="px-3 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />Delete</button>
            ) : <div />}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
              >Cancel</button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#FFD416] hover:bg-[#FFE160] text-[#202020] border border-[#FFD416] text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >Save & Publish</button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL: VIEW DETAIL & NOTE (VIEWER / EMPLOYEE) */}
      <Modal
        isOpen={!!viewingAssignment}
        onClose={() => setViewingAssignment(null)}
        title="Schedule Details & Roster Notes"
        size="md"
      >
        {viewingAssignment && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {viewingAssignment.employeeName}
                  </h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                    {viewingAssignment.employeeCode}
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-xl text-xs font-black font-mono shadow-2xs ${
                    getShiftBadgeStyle(viewingAssignment.shiftCode).card
                  }`}
                >
                  {viewingAssignment.shiftCode === 'OFF' ? 'WEEKLY DAY OFF' : viewingAssignment.shiftCode}
                </span>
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
                              getShiftBadgeStyle(viewingAssignment.shiftCode).badge
                            }`}
                          >
                            {viewingAssignment.shiftCode}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                            {getShiftHours(viewingAssignment.shiftCode)}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {!isOffShiftCode(viewingAssignment.shiftCode, shifts) && viewingAssignment.jobdeskCode ? (
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${
                              getJobdeskBadgeStyle(viewingAssignment.jobdeskCode).badge
                            }`}
                          >
                            {viewingAssignment.jobdeskCode}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {!isOffShiftCode(viewingAssignment.shiftCode, shifts) && viewingAssignment.agent ? (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-black font-mono inline-flex items-center gap-1.5 ${
                              getAgentPillStyle(viewingAssignment.agent).bg
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                getAgentPillStyle(viewingAssignment.agent).dot
                              }`}
                            />
                            <span>{viewingAssignment.agent}</span>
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
                  Date: <strong className="font-mono text-slate-800 dark:text-white">{viewingAssignment.date}</strong>
                </span>
                {!isOffShiftCode(viewingAssignment.shiftCode, shifts) && (
                  <span>
                    Hub Location:{' '}
                    <strong className="text-slate-800 dark:text-white">
                      {viewingAssignment.location || '-'}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            {/* Note Section */}
            <div className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-950/20 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Roster Notes</span>
              </div>
              {viewingAssignment.note ? (
                <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {viewingAssignment.note}
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-gray-400 italic">
                  No special notes for this schedule.
                </p>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setViewingAssignment(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold shadow-xs hover:opacity-90 transition-all"
              >Close</button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL 2: BULK DEPLOY (PRD 5.6) */}
      <Modal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        title="Bulk Deploy"
        size="lg"
      >
        <form onSubmit={handleApplyBulk} className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-gray-300 leading-relaxed">
            Assign shifts for multiple employees at once across the selected date range and days.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <ModernDatePicker
                value={bulkStartDate}
                onChange={setBulkStartDate}
                label="Start Date"
                required
              />
            </div>
            <div>
              <ModernDatePicker
                value={bulkEndDate}
                onChange={setBulkEndDate}
                label="End Date"
                required
              />
            </div>
          </div>

          {/* Day-of-Week Selector */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-bold text-slate-700 dark:text-gray-200">Select Days</label>
              <div className="flex items-center gap-1 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setBulkDaysOfWeek([1, 2, 3, 4, 5, 6, 0])}
                  className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:border-[#F9C900] cursor-pointer"
                >All</button>
                <button
                  type="button"
                  onClick={() => setBulkDaysOfWeek([1, 2, 3, 4, 5])}
                  className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:border-[#F9C900] cursor-pointer"
                >
                  Mon–Fri
                </button>
                <button
                  type="button"
                  onClick={() => setBulkDaysOfWeek([1, 2, 3, 4, 5, 6])}
                  className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:border-[#F9C900] cursor-pointer"
                >
                  Mon–Sat
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {BULK_DAY_OPTIONS.map((day) => {
                const isSelected = bulkDaysOfWeek.includes(day.value);
                const isSun = day.value === 0;
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setBulkDaysOfWeek((prev) =>
                        prev.includes(day.value)
                          ? prev.filter((d) => d !== day.value)
                          : [...prev, day.value]
                      );
                    }}
                    className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      isSelected
                        ? isSun
                          ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                          : 'bg-[#0F172A] text-[#F9C900] border-[#0F172A] dark:bg-[#F9C900] dark:text-[#111111] dark:border-[#F9C900] shadow-2xs'
                        : 'bg-white dark:bg-[#202023] text-slate-600 dark:text-gray-300 border-slate-200 dark:border-white/10 hover:border-slate-400'
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">Shift Code</label>
              <select
                value={bulkShiftCode}
                onChange={(e) => setBulkShiftCode(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs text-slate-800 dark:text-white"
              >
                {orderedShifts.map((s) => (
                  <option key={s.id} value={s.code} className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white">
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">
                Hub / Branch
              </label>
              <select
                value={bulkLocation}
                onChange={(e) => setBulkLocation(e.target.value as WorkLocation)}
                disabled={isOffShiftCode(bulkShiftCode, shifts)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs text-slate-800 dark:text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <option value="Badung" className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white">
                  Badung
                </option>
                <option value="Denpasar" className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white">
                  Denpasar
                </option>
              </select>
            </div>
          </div>

          {(() => {
            const activeEmployeesSorted = employees
              .filter((e) => e.status === 'active')
              .sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));
            const allActiveIds = activeEmployeesSorted.map((e) => e.id);
            const selectedValue =
              bulkEmployeeIds.length === 0
                ? ''
                : bulkEmployeeIds.length === allActiveIds.length && allActiveIds.length > 1
                ? '__ALL__'
                : bulkEmployeeIds[0];

            return (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">
                  Select Employee
                </label>
                <select
                  value={selectedValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setBulkEmployeeIds([]);
                    } else if (val === '__ALL__') {
                      setBulkEmployeeIds(allActiveIds);
                    } else {
                      setBulkEmployeeIds([val]);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs text-slate-800 dark:text-white"
                  required
                >
                  <option value="" className="bg-white dark:bg-[#202023] text-slate-500 dark:text-gray-400">
                    -- Select Employee --
                  </option>
                  {activeEmployeesSorted.length > 1 && (
                    <option value="__ALL__" className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white font-bold">
                      All Active Employees ({activeEmployeesSorted.length})
                    </option>
                  )}
                  {activeEmployeesSorted.map((e) => (
                    <option key={e.id} value={e.id} className="bg-white dark:bg-[#202023] text-slate-800 dark:text-white">
                      {e.name}
                    </option>
                  ))}
                </select>
              </div>
            );
          })()}

          {bulkExistingConflictSummary.slotCount > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-bold">Schedule Already Filled ({bulkExistingConflictSummary.slotCount} slots):</span>{' '}
                {bulkExistingConflictSummary.employeeNames.length > 3
                  ? `${bulkExistingConflictSummary.employeeNames.slice(0, 3).join(', ')} +${bulkExistingConflictSummary.employeeNames.length - 3} more`
                  : bulkExistingConflictSummary.employeeNames.join(', ')}{' '}
                already have schedules in this date range. Bulk Deploy can still run and will overwrite existing schedules.
              </div>
            </div>
          )}

          {(() => {
            if (!bulkDaysOfWeek.includes(5) || !isMiddayOrSiangShift(bulkShiftCode, shifts) || bulkEmployeeIds.length === 0) {
              return null;
            }
            const affected = employees.filter(
              (emp) => bulkEmployeeIds.includes(emp.id) && isMuslimMaleEmployee(emp)
            );
            if (affected.length === 0) return null;
            return (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-bold">Friday Warning:</span> Midday / Siang shift is not permitted for Muslim male employees on Fridays ({affected.map((e) => e.name).join(', ')}).
                </div>
              </div>
            );
          })()}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsBulkModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >Cancel</button>
            <button
              type="submit"
              disabled={bulkMatchedDatesCount === 0 || bulkEmployeeIds.length === 0}
              className="px-5 py-2 rounded-xl bg-[#FFD416] hover:bg-[#FFE160] disabled:opacity-40 disabled:cursor-not-allowed text-[#202020] border border-[#FFD416] text-xs font-bold transition-colors shadow-sm cursor-pointer"
            >
              Bulk Deploy
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL 6: DATE MARKER (PUBLIC HOLIDAY / IMPORTANT DAY) */}
      <Modal
        isOpen={isHolidayModalOpen}
        onClose={() => setIsHolidayModalOpen(false)}
        title="Set Public Holiday / Important Day"
        size="sm"
      >
        <form onSubmit={handleSaveHoliday} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">
              Selected Date
            </label>
            <input
              type="text"
              value={formatDateDMY(holidayDate)}
              readOnly
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#202023] text-xs font-mono font-bold text-slate-700 dark:text-gray-300 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1.5">
              Date Marker Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setHolidayTypeInput('holiday')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  holidayTypeInput === 'holiday'
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200 ring-1 ring-rose-500/40'
                    : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5'
                }`}
              >
                <div className="text-xs font-extrabold">Public Holiday</div>
                <div className="text-[10px] opacity-80 mt-0.5 leading-snug">
                  Marks the date as a Day Off (like Sunday).
                </div>
              </button>

              <button
                type="button"
                onClick={() => setHolidayTypeInput('important')}
                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  holidayTypeInput === 'important'
                    ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 ring-1 ring-amber-400/50'
                    : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5'
                }`}
              >
                <div className="text-xs font-extrabold flex items-center gap-1">
                  <Bookmark className="w-3 h-3 text-amber-500 shrink-0" />
                  <span>Important Day</span>
                </div>
                <div className="text-[10px] opacity-80 mt-0.5 leading-snug">
                  Show an informational badge only (remains a workday).
                </div>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-200 mb-1">
              {holidayTypeInput === 'holiday' ? 'Public Holiday Name' : 'Important Day Note'}
            </label>
            <input
              type="text"
              placeholder={
                holidayTypeInput === 'holiday'
                  ? 'e.g. Nyepi Day, Eid al-Fitr'
                  : 'e.g. Operational Audit, All-Hands Briefing, Maintenance'
              }
              value={holidayNameInput}
              onChange={(e) => setHolidayNameInput(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#202023] text-xs text-slate-800 dark:text-white focus:outline-none focus:border-amber-400"
              autoFocus
            />
            <p className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
              Leave empty or click Delete Marker to remove the marker on this date.
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            {holidays[holidayDate] || importantDays[holidayDate] ? (
              <button
                type="button"
                onClick={() => deleteDateMarker(holidayDate)}
                className="px-3 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Marker</span>
              </button>
            ) : <div />}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsHolidayModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
              >Cancel</button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shadow-xs"
              >
                Save Note
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Read-only Date Marker Note Modal (Employee click on Hari Besar / Hari Penting) */}
      <DateMarkerModal
        marker={viewingDateMarker}
        onClose={() => setViewingDateMarker(null)}
      />

      {/* Detail & Approval Preview Modal directly from Schedule */}
      <Modal
        isOpen={Boolean(detailPreviewTarget)}
        onClose={() => {
          resetPreviewReject();
          setDetailPreviewTarget(null);
        }}
        title={
          detailPreviewTarget?.mode === 'shift'
            ? `Preview & Approve — ${detailPreviewTarget.item.requestType}`
            : `Preview & Approve — ${detailPreviewTarget?.item.type || 'Leave'}`
        }
        maxWidth="max-w-2xl"
      >
        {detailPreviewTarget && (
          <div className="space-y-4">
            <ScheduleApprovalPreview
              mode={detailPreviewTarget.mode}
              request={detailPreviewTarget.mode === 'shift' ? detailPreviewTarget.item : undefined}
              leave={detailPreviewTarget.mode === 'leave' ? detailPreviewTarget.item : undefined}
              schedules={schedules}
              shifts={shifts}
              employees={employees}
            />

            {isRejectingPreview && (
              <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/15 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="preview-reject-reason" className="font-bold text-rose-700 dark:text-rose-300">
                    Rejection Reason
                  </label>
                  <span className="text-[10px] font-bold text-rose-600 dark:text-rose-300">*Required</span>
                </div>
                <textarea
                  id="preview-reject-reason"
                  rows={3}
                  value={previewRejectReason}
                  onChange={(e) => {
                    setPreviewRejectReason(e.target.value);
                    if (previewRejectError) setPreviewRejectError('');
                  }}
                  placeholder="Write the reason for rejecting this request..."
                  className="w-full rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#111111] px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F9C900]/60 resize-none"
                />
                {previewRejectError && (
                  <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                    {previewRejectError}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetPreviewReject}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                  >Cancel</button>
                  <button
                    type="button"
                    onClick={() => handleRejectPreviewTarget(detailPreviewTarget)}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    Confirm Reject
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setIsRejectingPreview(true);
                  setPreviewRejectReason('');
                  setPreviewRejectError('');
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/50 dark:bg-rose-500/10 dark:text-rose-300 text-xs font-bold cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reject</span>
              </button>
              <button
                type="button"
                onClick={() => handleApprovePreviewTarget(detailPreviewTarget)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] text-[#F9C900] hover:bg-black dark:bg-[#F9C900] dark:text-[#111111] dark:hover:bg-[#E5B800] text-xs font-bold cursor-pointer transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm &amp; Approve</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

    </div>
  );
};
