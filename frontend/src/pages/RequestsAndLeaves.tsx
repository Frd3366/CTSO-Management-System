import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiClient } from '../api/client';
import { RosterChangeRequest, LeaveRecord, RequestType, LeaveType } from '../types';
import { getShiftBadgeStyle, getJobdeskBadgeStyle } from '../utils/codeStyles';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import { ScheduleApprovalPreview } from '../components/requests/ScheduleApprovalPreview';
import { RequestLeaveCalendar } from '../components/requests/RequestLeaveCalendar';
import { getTodayIso, expandDateRangeIso, formatDaysOfWeekIndo } from '../utils/dateUtils';
import {
  getTelegramConfig,
  saveTelegramConfig,
  sendTelegramAlert,
  TelegramConfig
} from '../utils/telegram';
import { sortByEmployeeOrder } from '../utils/employeeSort';
import { sortShiftsByOperationalOrder } from '../utils/scheduleRules';
import { getAvatarInitials, getEmployeeAvatarColor } from '../utils/avatarColors';
import {
  ArrowLeftRight,
  CalendarOff,
  Plus,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  FileText,
  User,
  Shield,
  Search,
  Filter,
  Check,
  X,
  Layers,
  Thermometer,
  Calendar,
  Send,
  Key,
  Hash,
  Eye,
  Trash2,
  RotateCcw,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

const PAGE_SIZE = 50;

const isLeaveOnlyShiftOption = (code?: string | null, name?: string | null): boolean =>
  /\b(cuti|leave|ijin|izin|permit|sakit|sick)\b/i.test(`${code || ''} ${name || ''}`);

const ID_MONTH_MAP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5,
  jul: 6, agu: 7, agt: 7, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11
};

const isPendingStatus = (status?: string): boolean => {
  const s = (status || '').trim().toLowerCase();
  return s === 'pending approval' || s === 'pending replacement' || s === 'pending';
};

const getRequestCreatedTimestamp = (createdAt?: string, id?: string, fallbackDate?: string): number => {
  const raw = (createdAt || '').trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(raw)) {
    const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`;
    const ts = Date.parse(normalized);
    if (!Number.isNaN(ts)) return ts;
  }
  const witaMatch = raw.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4}),?\s+(\d{2})[.:](\d{2})[.:](\d{2})/);
  if (witaMatch) {
    const [, dd, monStr, yyyy, hh, mm, ss] = witaMatch;
    const monthIdx = ID_MONTH_MAP[monStr.slice(0, 3).toLowerCase()];
    if (monthIdx !== undefined) {
      return Date.UTC(Number(yyyy), monthIdx, Number(dd), Number(hh) - 8, Number(mm), Number(ss));
    }
  }
  const parsed = raw ? Date.parse(raw) : NaN;
  if (!Number.isNaN(parsed)) return parsed;
  const idMatch = (id || '').match(/_(\d{13})(?:_|$)/);
  if (idMatch) return Number(idMatch[1]);
  if (fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)) {
    return Date.parse(`${fallbackDate}T00:00:00Z`) || 0;
  }
  return 0;
};

const sortPendingFirstByRequestDate = <T extends { status: string; createdAt?: string; id: string }>(
  items: T[],
  getFallbackDate: (item: T) => string | undefined
): T[] =>
  [...items].sort((a, b) => {
    const pendingDiff = Number(isPendingStatus(b.status)) - Number(isPendingStatus(a.status));
    if (pendingDiff !== 0) return pendingDiff;
    const tsA = getRequestCreatedTimestamp(a.createdAt, a.id, getFallbackDate(a));
    const tsB = getRequestCreatedTimestamp(b.createdAt, b.id, getFallbackDate(b));
    if (tsB !== tsA) return tsB - tsA;
    return (getFallbackDate(b) || '').localeCompare(getFallbackDate(a) || '');
  });

export const RequestsAndLeaves: React.FC = () => {
  const {
    currentUser,
    requests,
    leaves,
    employees,
    shifts,
    jobdesks,
    schedules,
    createRequest,
    respondReplacementConsent,
    approveRequest,
    cancelApproveRequest,
    rejectRequest,
    cancelRequest,
    deleteRequest,
    createLeave,
    approveLeave,
    cancelApproveLeave,
    rejectLeave,
    cancelLeave,
    deleteLeave
  } = useAuth();
  const { showToast } = useToast();

  // Active Main Section: 'shifts', 'leaves', or 'calendar'
  const [activeSection, setActiveSection] = useState<'shifts' | 'leaves' | 'calendar'>('shifts');

  // Sub-filters for Shifts: 'all' | RequestType
  const [shiftFilter, setShiftFilter] = useState<'all' | RequestType>('all');

  // Sub-filters for Leaves: 'all' | 'Cuti Tahunan' | 'Izin Sakit' | 'Izin Khusus'
  const [leaveFilter, setLeaveFilter] = useState<'all' | LeaveType>('all');

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
  const [selectedLeaveIds, setSelectedLeaveIds] = useState<string[]>([]);

  // Modals
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [selectedShiftReview, setSelectedShiftReview] = useState<RosterChangeRequest | null>(null);
  const [selectedLeaveReview, setSelectedLeaveReview] = useState<LeaveRecord | null>(null);
  const [pendingReviewAction, setPendingReviewAction] = useState<'reject' | 'need_review' | null>(null);
  const [actionReasonInput, setActionReasonInput] = useState('');
  const [actionReasonError, setActionReasonError] = useState('');

  const resetReviewAction = () => {
    setPendingReviewAction(null);
    setActionReasonInput('');
    setActionReasonError('');
  };

  useEffect(() => {
    resetReviewAction();
  }, [selectedShiftReview?.id, selectedLeaveReview?.id]);

  // Shift Request Form State (Location change removed as requested)
  const [newShiftReqType, setNewShiftReqType] = useState<RequestType>('Shift Exchange');
  const [shiftDate, setShiftDate] = useState(() => getTodayIso());
  const [shiftEndDate, setShiftEndDate] = useState(() => getTodayIso());
  const [shiftDaysOfWeek, setShiftDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]);
  const SHIFT_DAY_OPTIONS = [
    { value: 1, label: 'Sen' },
    { value: 2, label: 'Sel' },
    { value: 3, label: 'Rab' },
    { value: 4, label: 'Kam' },
    { value: 5, label: 'Jum' },
    { value: 6, label: 'Sab' },
    { value: 0, label: 'Min' }
  ];
  const [isCrossDaySwap, setIsCrossDaySwap] = useState(false);
  const [swapDate, setSwapDate] = useState(() => getTodayIso());
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [requestedShift, setRequestedShift] = useState('Pagi 8');
  const requestableShifts = sortShiftsByOperationalOrder(
    shifts.filter((sh) => !isLeaveOnlyShiftOption(sh.code, sh.name))
  );

  useEffect(() => {
    if (requestableShifts.length > 0 && !requestableShifts.some((s) => s.code === requestedShift)) {
      setRequestedShift(requestableShifts[0].code);
    }
  }, [requestableShifts, requestedShift]);
  const [requestedJobdesk, setRequestedJobdesk] = useState('CT2');
  const [shiftReason, setShiftReason] = useState('');

  // Leave Request Form State (Cuti, Izin Sakit, Izin Khusus)
  const [newLeaveType, setNewLeaveType] = useState<LeaveType>('Cuti Tahunan');
  const [leaveStartDate, setLeaveStartDate] = useState(() => getTodayIso());
  const [leaveEndDate, setLeaveEndDate] = useState(() => getTodayIso());
  const [leaveReason, setLeaveReason] = useState('');

  // Telegram Notification Modal & Config State
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState(false);
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfig>(getTelegramConfig);
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);

  // Sync Telegram config with backend on load (using authenticated apiClient)
  useEffect(() => {
    apiClient
      .get<TelegramConfig | null>('/telegram/config', null)
      .then((data) => {
        if (data && typeof data.enabled === 'boolean') {
          setTelegramConfig((prev) => {
            const merged: TelegramConfig = {
              ...prev,
              ...data,
              botToken: data.botToken || prev.botToken,
              chatId: data.chatId || prev.chatId
            };
            if (data.botToken || data.chatId) {
              saveTelegramConfig(merged);
            }
            return merged;
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isShiftModalOpen && !isLeaveModalOpen && !isTelegramModalOpen && !selectedShiftReview && !selectedLeaveReview) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsShiftModalOpen(false);
        setIsLeaveModalOpen(false);
        setIsTelegramModalOpen(false);
        setSelectedShiftReview(null);
        setSelectedLeaveReview(null);
        resetReviewAction();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isShiftModalOpen, isLeaveModalOpen, isTelegramModalOpen, selectedShiftReview, selectedLeaveReview]);

  const formatDateDMY = (isoDate: string) => {
    if (!isoDate) return '-';
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return isoDate;
  };

  const formatLeaveTypeLabel = (type: string) => {
    if (type === 'Cuti Tahunan' || type === 'Cuti (Leave)') return 'Cuti (Leave)';
    if (type === 'Izin Sakit' || type === 'Sakit (Sick)') return 'Sakit (Sick)';
    if (type === 'Izin Khusus' || type === 'Ijin (Personal)') return 'Ijin (Personal)';
    return type;
  };

  const formatRequestTypeLabel = (type: string) => {
    if (type === 'Change Shift') return 'Request Shift';
    return type.replace('_', ' ');
  };

  const getStatusBadgeClass = (status: string) => {
    if (status === 'Approved') {
      return 'bg-[#E6F4EC] text-[#11713F] dark:bg-emerald-500/20 dark:text-emerald-300';
    }
    if (status === 'Rejected') {
      return 'bg-[#FCEBEA] text-[#A63F05] dark:bg-rose-500/20 dark:text-rose-300';
    }
    if (status === 'Cancelled') {
      return 'bg-[#EEEDE8] text-[#62615C] dark:bg-white/10 dark:text-slate-300';
    }
    return 'bg-[#FFF8D9] text-[#7A5E00] dark:bg-amber-500/20 dark:text-amber-300';
  };

  const countLeaveDays = (startIso: string, endIso: string) => {
    if (!startIso || !endIso) return 1;
    const s = new Date(startIso);
    const e = new Date(endIso);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1;
    const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diff);
  };

  const formatDateWithDay = (isoDate: string) => {
    if (!isoDate) return '-';
    try {
      const parts = isoDate.split('-');
      if (parts.length === 3) {
        const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        const dayName = days[d.getDay()];
        return `${dayName}, ${parts[2]}/${parts[1]}/${parts[0]}`;
      }
    } catch {
      // fallback
    }
    return formatDateDMY(isoDate);
  };

  const formatWitaNow = () => {
    return (
      new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Makassar'
      })
        .format(new Date())
        .replace(/\./g, ':') + ' WITA'
    );
  };

  const handleSaveTelegramConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    saveTelegramConfig(telegramConfig);
    try {
      const res = await apiClient.post('/telegram/config', telegramConfig);
      if (!res.success) {
        showToast(res.error || 'Gagal menyimpan pengaturan Telegram ke server.', 'error');
        return;
      }
    } catch {
      showToast('Gagal menghubungi server untuk menyimpan pengaturan Telegram.', 'error');
      return;
    }
    showToast('Pengaturan notifikasi Telegram berhasil disimpan.', 'success');
    setIsTelegramModalOpen(false);
  };

  const handleTestTelegramAlert = async () => {
    if (!telegramConfig.botToken.trim() || !telegramConfig.chatId.trim()) {
      showToast('Masukkan Bot Token dan Chat ID terlebih dahulu.', 'warning');
      return;
    }
    setIsTestingTelegram(true);
    try {
      const todayIso = getTodayIso();
      const res = await sendTelegramAlert(
        {
          nama: currentUser?.name || 'I Putu Wijaya',
          waktu: formatWitaNow(),
          jenis: 'Tukar Shift (Swap)',
          hub: currentUser?.hubLocation || 'Badung Hub',
          date: formatDateWithDay(todayIso),
          detail:
            `• Rekan Pengganti : Kadek Surya (CTSO-0102)\n` +
            `• Perubahan Shift : Pagi 7 (07:00) ➔ Siang (13:00)\n` +
            `• Keterangan : Keperluan keluarga mendesak`
        },
        telegramConfig
      );
      if (res.success) {
        showToast('Pesan uji coba berhasil terkirim ke Telegram!', 'success');
      } else {
        showToast(res.message || 'Gagal mengirim ke Telegram.', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Gagal mengirim pesan uji coba.', 'error');
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const isAdminOrSpv =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'SPV' ||
    (currentUser?.role as string) === 'Administrator';

  const currentUserLinkedEmployee = employees.find(
    (e) =>
      (currentUser?.employeeId &&
        (e.id === currentUser.employeeId || e.employeeNo === currentUser.employeeId)) ||
      (currentUser?.name && e.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
  );

  const isCurrentUserEmployee = (empId?: string, empName?: string): boolean => {
    if (!currentUser) return false;
    const idSet = new Set<string>();
    if (currentUser.employeeId) idSet.add(currentUser.employeeId);
    if (currentUserLinkedEmployee?.id) idSet.add(currentUserLinkedEmployee.id);
    if (currentUserLinkedEmployee?.employeeNo) idSet.add(currentUserLinkedEmployee.employeeNo);
    if (empId && idSet.has(empId)) return true;
    const normalizedCurrentName = (currentUserLinkedEmployee?.name || currentUser.name || '')
      .trim()
      .toLowerCase();
    if (empName && normalizedCurrentName && empName.trim().toLowerCase() === normalizedCurrentName) {
      return true;
    }
    return false;
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [activeSection, shiftFilter, leaveFilter, statusFilter, searchQuery]);

  // Filter & sort Shift Requests (pending pinned to top; resolved ordered by request date desc)
  const filteredShiftRequests = sortPendingFirstByRequestDate(
    requests.filter((r) => {
      // Role filter: Employee sees only their own requests or where they are replacement
      if (currentUser?.role === 'Employee') {
        const isOwner = isCurrentUserEmployee(r.requesterEmployeeId, r.requesterName);
        const isReplacement = isCurrentUserEmployee(r.replacementEmployeeId, r.replacementName);
        if (!isOwner && !isReplacement) return false;
      }

      if (shiftFilter !== 'all' && r.requestType !== shiftFilter) return false;
      if (statusFilter !== 'all') {
        const matchesStatus =
          statusFilter === 'Pending Approval'
            ? r.status === 'Pending Approval' || (r.status as string) === 'Pending'
            : r.status === statusFilter;
        if (!matchesStatus) return false;
      }

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchName = r.requesterName.toLowerCase().includes(q);
        const matchReason = r.reason.toLowerCase().includes(q);
        const matchRepl = r.replacementName ? r.replacementName.toLowerCase().includes(q) : false;
        if (!matchName && !matchReason && !matchRepl) return false;
      }

      return true;
    }),
    (r) => r.workDate
  );

  // Filter & sort Leave Requests (pending pinned to top; resolved ordered by request date desc)
  const filteredLeaves = sortPendingFirstByRequestDate(
    leaves.filter((l) => {
      if (currentUser?.role === 'Employee' && !isCurrentUserEmployee(l.employeeId, l.employeeName)) {
        return false;
      }

      if (leaveFilter !== 'all' && l.type !== leaveFilter) return false;
      if (statusFilter !== 'all') {
        const matchesStatus =
          statusFilter === 'Pending Approval'
            ? l.status === 'Pending' || (l.status as string) === 'Pending Approval'
            : l.status === statusFilter;
        if (!matchesStatus) return false;
      }

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const matchName = l.employeeName.toLowerCase().includes(q);
        const matchReason = l.reason.toLowerCase().includes(q);
        if (!matchName && !matchReason) return false;
      }

      return true;
    }),
    (l) => l.startDate
  );

  const activeTotalCount = activeSection === 'shifts' ? filteredShiftRequests.length : filteredLeaves.length;
  const pendingShiftTotalCount = filteredShiftRequests.filter((r) => isPendingStatus(r.status)).length;
  const pendingLeaveTotalCount = filteredLeaves.filter((l) => l.status === 'Pending').length;
  const totalPages = Math.max(1, Math.ceil(activeTotalCount / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedShiftRequests = filteredShiftRequests.slice(startIndex, startIndex + PAGE_SIZE);
  const paginatedLeaves = filteredLeaves.slice(startIndex, startIndex + PAGE_SIZE);

  const pendingShiftIdsOnPage = paginatedShiftRequests
    .filter((r) => isPendingStatus(r.status))
    .map((r) => r.id);
  const pendingLeaveIdsOnPage = paginatedLeaves
    .filter((l) => l.status === 'Pending')
    .map((l) => l.id);

  const activeSelectedShiftIds = selectedShiftIds.filter((id) => pendingShiftIdsOnPage.includes(id));
  const activeSelectedLeaveIds = selectedLeaveIds.filter((id) => pendingLeaveIdsOnPage.includes(id));

  const toggleShiftSelect = (id: string) => {
    setSelectedShiftIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleAllShiftsOnPage = () => {
    const allSelected =
      pendingShiftIdsOnPage.length > 0 &&
      pendingShiftIdsOnPage.every((id) => activeSelectedShiftIds.includes(id));
    setSelectedShiftIds(allSelected ? [] : pendingShiftIdsOnPage);
  };

  const handleBulkApproveShifts = () => {
    if (!isAdminOrSpv || activeSelectedShiftIds.length === 0) return;
    let approved = 0;
    let failed = 0;
    activeSelectedShiftIds.forEach((id) => {
      const res = approveRequest(id);
      if (res.success) approved++;
      else failed++;
    });
    setSelectedShiftIds([]);
    if (approved > 0) {
      showToast(
        failed > 0
          ? `${approved} pengajuan shift disetujui, ${failed} gagal diproses.`
          : `${approved} pengajuan shift berhasil disetujui.`,
        failed > 0 ? 'warning' : 'success'
      );
    } else if (failed > 0) {
      showToast(`Gagal menyetujui ${failed} pengajuan shift.`, 'error');
    }
  };

  const toggleLeaveSelect = (id: string) => {
    setSelectedLeaveIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleAllLeavesOnPage = () => {
    const allSelected =
      pendingLeaveIdsOnPage.length > 0 &&
      pendingLeaveIdsOnPage.every((id) => activeSelectedLeaveIds.includes(id));
    setSelectedLeaveIds(allSelected ? [] : pendingLeaveIdsOnPage);
  };

  const handleBulkApproveLeaves = () => {
    if (!isAdminOrSpv || activeSelectedLeaveIds.length === 0) return;
    let approved = 0;
    activeSelectedLeaveIds.forEach((id) => {
      approveLeave(id);
      approved++;
    });
    setSelectedLeaveIds([]);
    if (approved > 0) {
      showToast(`${approved} pengajuan cuti/izin berhasil disetujui.`, 'success');
    }
  };

  // Helper: format createdAt to DD/MM/YYYY HH:mm (date + hour & minute only)
  const formatSubmittedDateTime = (raw?: string): string => {
    if (!raw) return '-';
    const trimmed = raw.trim();
    // Handle ISO format like "2026-12-03T23:15:01.005443" or "2026-12-03 23:15:01 WITA"
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
    if (match) {
      const [, y, m, d, hh, mm] = match;
      return `${d}/${m}/${y} ${hh}:${mm}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const dd = String(parsed.getDate()).padStart(2, '0');
      const mm = String(parsed.getMonth() + 1).padStart(2, '0');
      const yyyy = parsed.getFullYear();
      const hh = String(parsed.getHours()).padStart(2, '0');
      const min = String(parsed.getMinutes()).padStart(2, '0');
      return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    }
    return trimmed;
  };

  // Helper: find an employee's schedule on a specific date matching id, employeeNo, or name
  const findScheduleForEmployeeOnDate = (
    empId?: string,
    empName?: string,
    dateIso?: string
  ) => {
    if (!dateIso) return undefined;
    const matchedEmp = employees.find(
      (e) =>
        (empId && (e.id === empId || e.employeeNo === empId)) ||
        (empName && e.name.trim().toLowerCase() === empName.trim().toLowerCase())
    );
    const idSet = new Set<string>();
    if (empId) idSet.add(empId);
    if (matchedEmp?.id) idSet.add(matchedEmp.id);
    if (matchedEmp?.employeeNo) idSet.add(matchedEmp.employeeNo);
    const nameLower = (matchedEmp?.name || empName || '').trim().toLowerCase();

    return schedules.find(
      (s) =>
        s.date === dateIso &&
        (idSet.has(s.employeeId) ||
          (s.employeeCode && idSet.has(s.employeeCode)) ||
          (nameLower && (s.employeeName || '').trim().toLowerCase() === nameLower))
    );
  };

  // Handlers
  const handleCreateShiftRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.employeeId) {
      showToast('Profil karyawan tidak ditemukan.', 'error');
      return;
    }

    // Find current shift for workDate from actual schedule
    const existingAssignment = findScheduleForEmployeeOnDate(
      currentUser.employeeId,
      currentUser.name,
      shiftDate
    );
    const currentShift = existingAssignment ? existingAssignment.shiftCode : '-';
    const currentJobdesk = existingAssignment?.jobdeskCode;
    const currentLocation = existingAssignment?.location;

    const payload: Omit<RosterChangeRequest, 'id' | 'createdAt' | 'status' | 'replacementConsentStatus'> = {
      requestType: newShiftReqType,
      requesterEmployeeId: currentUser.employeeId,
      requesterName: currentUser.name,
      workDate: shiftDate,
      currentShift,
      currentJobdesk,
      currentLocation,
      reason: shiftReason || 'Operational adjustment'
    };

    let matchedRangeCount = 1;
    if (newShiftReqType === 'Shift Exchange') {
      const targetEmp = employees.find((e) => e.id === targetEmployeeId);
      if (!targetEmp) {
        showToast('Pilih rekan pengganti untuk tukar shift.', 'warning');
        return;
      }
      if (isCrossDaySwap && (!swapDate || swapDate === shiftDate)) {
        showToast('Pilih tanggal ke-2 yang berbeda untuk tukar jadwal lintas hari.', 'warning');
        return;
      }
      payload.replacementEmployeeId = targetEmp.id;
      payload.replacementName = targetEmp.name;
      const targetSched = findScheduleForEmployeeOnDate(targetEmp.id, targetEmp.name, shiftDate);
      payload.replacementCurrentShift = targetSched ? targetSched.shiftCode : '-';

      if (isCrossDaySwap && swapDate && swapDate !== shiftDate) {
        payload.swapDate = swapDate;
        const reqDay2 = findScheduleForEmployeeOnDate(currentUser.employeeId, currentUser.name, swapDate);
        const repDay2 = findScheduleForEmployeeOnDate(targetEmp.id, targetEmp.name, swapDate);
        payload.swapCurrentShift = reqDay2 ? reqDay2.shiftCode : '-';
        payload.swapReplacementCurrentShift = repDay2 ? repDay2.shiftCode : '-';
      }
    } else if (newShiftReqType === 'Change Shift' || newShiftReqType === 'Jobdesk Change') {
      if (shiftEndDate && shiftEndDate < shiftDate) {
        showToast('End Date tidak boleh lebih awal dari Start Date.', 'error');
        return;
      }
      if (shiftDaysOfWeek.length === 0) {
        showToast('Pilih minimal 1 hari.', 'warning');
        return;
      }
      const matchedDays = expandDateRangeIso(shiftDate, shiftEndDate, 63, shiftDaysOfWeek);
      if (matchedDays.length === 0) {
        showToast('Tidak ada tanggal yang cocok dengan pilihan hari pada rentang tersebut.', 'warning');
        return;
      }
      if (matchedDays.length > 62) {
        showToast('Rentang tanggal Request Shift maksimal 62 hari.', 'warning');
        return;
      }
      matchedRangeCount = matchedDays.length;
      if (shiftEndDate && shiftEndDate > shiftDate) {
        payload.endDate = shiftEndDate;
      }
      if (shiftDaysOfWeek.length < 7) {
        payload.daysOfWeek = [...shiftDaysOfWeek];
      }
      if (newShiftReqType === 'Change Shift') {
        if (isLeaveOnlyShiftOption(requestedShift)) {
          showToast('Pengajuan Cuti, Ijin, atau Sakit silakan melalui tab Time Off & Leaves.', 'warning');
          return;
        }
        payload.requestedShift = requestedShift;
      } else {
        payload.requestedJobdesk = requestedJobdesk;
      }
    }

    createRequest(payload);

    // Send Telegram Notification Alert (Format 2: Emoji Minimalis & Quick-Scan)
    const isCrossDay = newShiftReqType === 'Shift Exchange' && isCrossDaySwap && Boolean(swapDate && swapDate !== shiftDate);
    const isMultiDayReq = newShiftReqType !== 'Shift Exchange' && Boolean(shiftEndDate && shiftEndDate > shiftDate);
    const daysLabel = formatDaysOfWeekIndo(payload.daysOfWeek);
    sendTelegramAlert({
      nama: currentUser.name,
      waktu: formatWitaNow(),
      jenis:
        newShiftReqType === 'Shift Exchange'
          ? isCrossDay
            ? 'Tukar Shift Lintas Hari (Swap)'
            : 'Tukar Shift (Swap)'
          : newShiftReqType === 'Change Shift'
          ? 'Request Shift'
          : 'Ganti Alokasi Jobdesk',
      hub: currentUser.hubLocation || 'CTSO Bali Central Hub',
      date: isCrossDay
        ? `${formatDateWithDay(shiftDate)} ⇄ ${formatDateWithDay(swapDate)}`
        : isMultiDayReq
        ? `${formatDateWithDay(shiftDate)} s/d ${formatDateWithDay(shiftEndDate)}`
        : formatDateWithDay(shiftDate),
      detail:
        newShiftReqType === 'Shift Exchange'
          ? `• Rekan Pengganti : ${payload.replacementName || '-'}\n• Perubahan Shift : ${currentShift} ➔ ${payload.replacementCurrentShift || '-'}\n• Keterangan      : ${shiftReason || '-'}`
          : newShiftReqType === 'Change Shift'
          ? `• Perubahan Shift : ${currentShift} ➔ ${requestedShift}${isMultiDayReq || daysLabel ? `\n• Durasi          : ${matchedRangeCount} Hari${daysLabel ? ` (${daysLabel})` : ''}` : ''}\n• Keterangan      : ${shiftReason || '-'}`
          : `• Alokasi Jobdesk : ${requestedJobdesk}${isMultiDayReq || daysLabel ? `\n• Durasi          : ${matchedRangeCount} Hari${daysLabel ? ` (${daysLabel})` : ''}` : ''}\n• Keterangan      : ${shiftReason || '-'}`
    }).then((res) => {
      if (res.success) {
        showToast('Notifikasi alert terkirim ke Telegram.', 'info');
      }
    });

    showToast('Shift request submitted successfully.', 'success');
    setIsShiftModalOpen(false);
    setShiftEndDate(shiftDate);
    setShiftDaysOfWeek([1, 2, 3, 4, 5, 6, 0]);
    setShiftReason('');
  };

  const handleCreateLeaveRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.employeeId) {
      showToast('Employee profile not found.', 'error');
      return;
    }

    createLeave({
      employeeId: currentUser.employeeId,
      employeeName: currentUser.name,
      type: newLeaveType,
      startDate: leaveStartDate,
      endDate: leaveEndDate,
      reason: leaveReason || `${newLeaveType} request`
    });

    // Send Telegram Notification Alert (Format 2: Emoji Minimalis & Quick-Scan)
    sendTelegramAlert({
      nama: currentUser.name,
      waktu: formatWitaNow(),
      jenis: `Permohonan ${formatLeaveTypeLabel(newLeaveType)}`,
      hub: currentUser.hubLocation || 'CTSO Bali Central Hub',
      date:
        leaveStartDate === leaveEndDate
          ? formatDateWithDay(leaveStartDate)
          : `${formatDateWithDay(leaveStartDate)} s/d ${formatDateWithDay(leaveEndDate)}`,
      detail:
        `• Tipe Pengajuan  : ${formatLeaveTypeLabel(newLeaveType)}\n` +
        `• Durasi / Waktu  : ${leaveStartDate === leaveEndDate ? '1 Hari Kerja' : `${formatDateDMY(leaveStartDate)} s/d ${formatDateDMY(leaveEndDate)}`}\n` +
        `• Keterangan      : ${leaveReason || '-'}`
    }).then((res) => {
      if (res.success) {
        showToast('Notifikasi alert terkirim ke Telegram.', 'info');
      }
    });

    showToast(`${formatLeaveTypeLabel(newLeaveType)} request submitted successfully.`, 'success');
    setIsLeaveModalOpen(false);
    setLeaveReason('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
            Requests & Leaves
          </h1>
          <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
            Centralized hub for roster exchanges, shift changes, and leave approvals.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Telegram Alert Notification Button: Only for Admin/SPV */}
          {isAdminOrSpv && (
            <button
              type="button"
              onClick={() => setIsTelegramModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-slate-700 dark:text-gray-200 border border-slate-300 dark:border-white/15 text-xs font-bold flex items-center gap-2 transition-all shadow-2xs cursor-pointer"
              title="Pengaturan Notifikasi Alert Telegram"
            >
              <Send className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" />
              <span>Alert Telegram</span>
              {telegramConfig.enabled && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#18181A]" title="Telegram Alert Aktif" />
              )}
            </button>
          )}

          {activeSection === 'shifts' ? (
            <button
              type="button"
              onClick={() => setIsShiftModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs border border-[#E5B800] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Shift Request</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsLeaveModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs border border-[#E5B800] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Leave Request</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Section Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center p-1 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 w-fit max-w-full">
          <button
            type="button"
            onClick={() => setActiveSection('shifts')}
            className={`flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold transition-all ${
              activeSection === 'shifts'
                ? 'bg-[#111111] text-[#F9C900] shadow-2xs dark:bg-white dark:text-[#111111]'
                : 'text-[#647084] dark:text-gray-400 hover:text-[#111111] dark:hover:text-white'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Shift & Roster Changes</span>
            {pendingShiftTotalCount > 0 ? (
              <span
                title={`${pendingShiftTotalCount} pengajuan belum di-ACC`}
                className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-mono font-bold inline-flex items-center justify-center"
              >
                {pendingShiftTotalCount > 99 ? '99+' : pendingShiftTotalCount}
              </span>
            ) : (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  activeSection === 'shifts'
                    ? 'bg-white text-[#202020] dark:bg-[#202020] dark:text-[#FFD416]'
                    : 'bg-slate-200 text-[#202020] dark:bg-white/10 dark:text-gray-300'
                }`}
              >
                {filteredShiftRequests.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('leaves')}
            className={`flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold transition-all ${
              activeSection === 'leaves'
                ? 'bg-[#111111] text-[#F9C900] shadow-2xs dark:bg-white dark:text-[#111111]'
                : 'text-[#647084] dark:text-gray-400 hover:text-[#111111] dark:hover:text-white'
            }`}
          >
            <CalendarOff className="w-3.5 h-3.5" />
            <span>Time Off & Leaves</span>
            {pendingLeaveTotalCount > 0 ? (
              <span
                title={`${pendingLeaveTotalCount} pengajuan cuti/izin belum di-ACC`}
                className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-mono font-bold inline-flex items-center justify-center"
              >
                {pendingLeaveTotalCount > 99 ? '99+' : pendingLeaveTotalCount}
              </span>
            ) : (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  activeSection === 'leaves'
                    ? 'bg-white text-[#202020] dark:bg-[#202020] dark:text-[#FFD416]'
                    : 'bg-slate-200 text-[#202020] dark:bg-white/10 dark:text-gray-300'
                }`}
              >
                {filteredLeaves.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('calendar')}
            className={`flex items-center gap-2 px-5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeSection === 'calendar'
                ? 'bg-[#111111] text-[#F9C900] shadow-2xs dark:bg-white dark:text-[#111111]'
                : 'text-[#647084] dark:text-gray-400 hover:text-[#111111] dark:hover:text-white'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Calendar</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                activeSection === 'calendar'
                  ? 'bg-white text-[#202020] dark:bg-[#202020] dark:text-[#FFD416]'
                  : 'bg-slate-200 text-[#202020] dark:bg-white/10 dark:text-gray-300'
              }`}
            >
              {requests.filter((r) => r.status === 'Approved').length +
                leaves.filter((l) => l.status === 'Approved').length}
            </span>
          </button>
        </div>

        {/* Global Search and Status Filter (hidden on Calendar tab) */}
        {activeSection !== 'calendar' && (
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#647084] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search employee, reason..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/10 bg-[#E7F0FE]/50 dark:bg-white/5 text-xs text-[#111111] dark:text-white placeholder-[#647084] focus:outline-none focus:bg-white dark:focus:bg-[#18181A] focus:border-[#F9C900]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-[#E7F0FE]/50 dark:bg-[#18181A] text-xs font-semibold text-[#111111] dark:text-white focus:outline-none focus:border-[#F9C900]"
            >
              <option value="all" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">All Status</option>
              <option value="Pending Approval" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">Pending Approval</option>
              <option value="Pending Replacement" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">Pending Replacement</option>
              <option value="Approved" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">Approved</option>
              <option value="Rejected" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">Rejected</option>
              <option value="Cancelled" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">Cancelled</option>
            </select>
          </div>
        )}
      </div>

      {/* SECTION 3: 1-YEAR & MONTHLY APPROVED CALENDAR */}
      {activeSection === 'calendar' && (
        <RequestLeaveCalendar
          requests={requests}
          leaves={leaves}
          employees={employees}
          onSelectRequest={setSelectedShiftReview}
          onSelectLeave={setSelectedLeaveReview}
        />
      )}

      {/* SECTION 1: SHIFT & ROSTER CHANGES */}
      {activeSection === 'shifts' && (
        <div className="space-y-4">
          {/* Subfilter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            {[
              { id: 'all', label: 'All Requests' },
              { id: 'Shift Exchange', label: 'Shift Exchange' },
              { id: 'Change Shift', label: 'Request Shift' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setShiftFilter(tab.id as any)}
                className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                  shiftFilter === tab.id
                    ? 'bg-[#111111] text-[#F9C900] shadow-2xs dark:bg-[#F9C900] dark:text-[#111111]'
                    : 'bg-white dark:bg-[#18181A] text-[#647084] dark:text-slate-300 border border-slate-200 dark:border-white/15 hover:border-[#111111] dark:hover:border-white/40'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Bulk Approve Bar (Admin / SPV) */}
          {isAdminOrSpv && pendingShiftIdsOnPage.length > 0 && (
            <div className="bg-white dark:bg-[#18181A] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-bold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={
                    pendingShiftIdsOnPage.length > 0 &&
                    pendingShiftIdsOnPage.every((id) => activeSelectedShiftIds.includes(id))
                  }
                  onChange={toggleAllShiftsOnPage}
                  className="w-4 h-4 rounded border-slate-300 dark:border-white/25 accent-[#F9C900] cursor-pointer"
                />
                <span>
                  Pilih Semua Pending ({pendingShiftIdsOnPage.length})
                </span>
              </label>

              {activeSelectedShiftIds.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedShiftIds([])}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkApproveShifts}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-extrabold transition-colors shadow-2xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Approve Terpilih ({activeSelectedShiftIds.length})</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* List View */}
          {filteredShiftRequests.length === 0 ? (
            <div className="bg-white dark:bg-[#18181A] p-12 text-center rounded-2xl border border-slate-200 dark:border-white/10 text-[#647084] dark:text-slate-400">
              <ArrowLeftRight className="w-8 h-8 mx-auto mb-2 opacity-30 text-[#111111] dark:text-white" />
              <p className="text-xs font-semibold">No shift requests found matching current filter.</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10 overflow-hidden shadow-2xs">
              {paginatedShiftRequests.map((req) => {
                const canSelect = isAdminOrSpv && isPendingStatus(req.status);
                const isSelected = activeSelectedShiftIds.includes(req.id);
                return (
                  <div
                    key={req.id}
                    onClick={() => setSelectedShiftReview(req)}
                    title="Klik untuk melihat detail & aksi pengajuan"
                    className={`px-4 py-3 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-[#F9C900]/10 dark:bg-[#F9C900]/10'
                        : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    {/* Left & Center Info */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 min-w-0 flex-1">
                      <div className="flex items-center gap-2 shrink-0">
                        {canSelect && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleShiftSelect(req.id)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Pilih pengajuan ${req.requesterName}`}
                            className="w-4 h-4 rounded border-slate-300 dark:border-white/25 accent-[#F9C900] cursor-pointer shrink-0"
                          />
                        )}
                        <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[10px] font-bold uppercase tracking-wider border border-slate-200 dark:border-white/15">
                          {formatRequestTypeLabel(req.requestType)}
                        </span>
                        <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                          {req.swapDate && req.swapDate !== req.workDate
                            ? `${formatDateDMY(req.workDate)} ⇄ ${formatDateDMY(req.swapDate)}`
                            : req.endDate && req.endDate !== req.workDate
                            ? `${formatDateDMY(req.workDate)} → ${formatDateDMY(req.endDate)}`
                            : formatDateDMY(req.workDate)}
                        </span>
                        {formatDaysOfWeekIndo(req.daysOfWeek) && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-[10px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/15">
                            Hari: {formatDaysOfWeekIndo(req.daysOfWeek)}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] text-[#647084] dark:text-slate-400">Dari:</span>
                          {(() => {
                            const avReq = getEmployeeAvatarColor([req.requesterEmployeeId, req.requesterName], employees);
                            return (
                              <span
                                style={{ backgroundColor: avReq.bg, color: avReq.text }}
                                className="w-6 h-6 rounded-full text-[9px] font-black inline-flex items-center justify-center shrink-0"
                                title={req.requesterName}
                              >
                                {getAvatarInitials(req.requesterName, 'EM')}
                              </span>
                            );
                          })()}
                          <strong className="text-slate-900 dark:text-white">{req.requesterName}</strong>
                          {req.replacementName && (
                            <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                              <span>&rarr;</span>
                              {(() => {
                                const avRep = getEmployeeAvatarColor([req.replacementEmployeeId, req.replacementName], employees);
                                return (
                                  <span
                                    style={{ backgroundColor: avRep.bg, color: avRep.text }}
                                    className="w-6 h-6 rounded-full text-[9px] font-black inline-flex items-center justify-center shrink-0"
                                    title={req.replacementName}
                                  >
                                    {getAvatarInitials(req.replacementName, 'EM')}
                                  </span>
                                );
                              })()}
                              <strong className="text-slate-900 dark:text-white">{req.replacementName}</strong>
                            </span>
                          )}
                        </div>

                        {req.requestedShift && (
                          <span className="flex items-center gap-1 text-[11px]">
                            <span className="text-[#647084] dark:text-slate-400">Shift:</span>
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold font-mono ${getShiftBadgeStyle(req.requestedShift).badge}`}>
                              {req.requestedShift}
                            </span>
                          </span>
                        )}
                        {req.requestedJobdesk && (
                          <span className="flex items-center gap-1 text-[11px]">
                            <span className="text-[#647084] dark:text-slate-400">Jobdesk:</span>
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold font-mono ${getJobdeskBadgeStyle(req.requestedJobdesk).badge}`}>
                              {req.requestedJobdesk}
                            </span>
                          </span>
                        )}

                        <span className="text-[11px] text-[#647084] dark:text-slate-400 truncate max-w-xs" title={req.reason}>
                          <em>"{req.reason}"</em>
                        </span>
                      </div>
                    </div>

                    {/* Right Side: Status Badge */}
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${getStatusBadgeClass(req.status)}`}
                      >
                        {req.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: TIME OFF & LEAVES (Cuti (Leave), Sakit (Sick), Ijin (Personal)) */}
      {activeSection === 'leaves' && (
        <div className="space-y-4">
          {/* Subfilter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            {[
              { id: 'all', label: 'All Leaves' },
              { id: 'Cuti Tahunan', label: 'Cuti (Leave)' },
              { id: 'Izin Sakit', label: 'Sakit (Sick)' },
              { id: 'Izin Khusus', label: 'Ijin (Personal)' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setLeaveFilter(tab.id as any)}
                className={`px-3.5 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                  leaveFilter === tab.id
                    ? 'bg-[#111111] text-[#F9C900] shadow-2xs dark:bg-[#F9C900] dark:text-[#111111]'
                    : 'bg-white dark:bg-[#18181A] text-[#647084] dark:text-slate-300 border border-slate-200 dark:border-white/15 hover:border-[#111111] dark:hover:border-white/40'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Bulk Approve Bar (Admin / SPV) */}
          {isAdminOrSpv && pendingLeaveIdsOnPage.length > 0 && (
            <div className="bg-white dark:bg-[#18181A] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-bold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={
                    pendingLeaveIdsOnPage.length > 0 &&
                    pendingLeaveIdsOnPage.every((id) => activeSelectedLeaveIds.includes(id))
                  }
                  onChange={toggleAllLeavesOnPage}
                  className="w-4 h-4 rounded border-slate-300 dark:border-white/25 accent-[#F9C900] cursor-pointer"
                />
                <span>
                  Pilih Semua Pending ({pendingLeaveIdsOnPage.length})
                </span>
              </label>

              {activeSelectedLeaveIds.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedLeaveIds([])}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkApproveLeaves}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-extrabold transition-colors shadow-2xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Approve Terpilih ({activeSelectedLeaveIds.length})</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Leaves List */}
          {filteredLeaves.length === 0 ? (
            <div className="bg-white dark:bg-[#18181A] p-12 text-center rounded-2xl border border-slate-200 dark:border-white/10 text-[#647084] dark:text-slate-400">
              <CalendarOff className="w-8 h-8 mx-auto mb-2 opacity-30 text-[#111111] dark:text-white" />
              <p className="text-xs font-semibold">No leave applications found matching filter.</p>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10 overflow-hidden shadow-2xs">
              {paginatedLeaves.map((leave) => {
                const canSelect = isAdminOrSpv && leave.status === 'Pending';
                const isSelected = activeSelectedLeaveIds.includes(leave.id);
                return (
                  <div
                    key={leave.id}
                    onClick={() => setSelectedLeaveReview(leave)}
                    title="Klik untuk melihat detail & aksi pengajuan cuti/izin"
                    className={`px-4 py-3 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-[#F9C900]/10 dark:bg-[#F9C900]/10'
                        : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    {/* Left & Center Info */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 min-w-0 flex-1">
                      <div className="flex items-center gap-2 shrink-0">
                        {canSelect && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleLeaveSelect(leave.id)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Pilih pengajuan ${leave.employeeName}`}
                            className="w-4 h-4 rounded border-slate-300 dark:border-white/25 accent-[#F9C900] cursor-pointer shrink-0"
                          />
                        )}
                        <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[10px] font-bold border border-slate-200 dark:border-white/15">
                          {formatLeaveTypeLabel(leave.type)}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {formatDateDMY(leave.startDate)} &rarr; {formatDateDMY(leave.endDate)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-[#647084] dark:text-slate-400">Pemohon:</span>
                          {(() => {
                            const avLeave = getEmployeeAvatarColor([leave.employeeId, leave.employeeName], employees);
                            return (
                              <span
                                style={{ backgroundColor: avLeave.bg, color: avLeave.text }}
                                className="w-6 h-6 rounded-full text-[9px] font-black inline-flex items-center justify-center shrink-0"
                                title={leave.employeeName}
                              >
                                {getAvatarInitials(leave.employeeName, 'EM')}
                              </span>
                            );
                          })()}
                          <strong className="text-slate-900 dark:text-white">{leave.employeeName}</strong>
                        </div>

                        <span className="text-[11px] text-[#647084] dark:text-slate-400 truncate max-w-xs" title={leave.reason}>
                          Alasan: <em>"{leave.reason}"</em>
                        </span>

                        {leave.status === 'Approved' && (
                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Roster terupdate</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Right Side: Status Badge */}
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${getStatusBadgeClass(leave.status)}`}
                      >
                        {leave.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Pagination Bar (50 rows per page) */}
      {activeSection !== 'calendar' && totalPages > 1 && (
        <div className="bg-white dark:bg-[#18181A] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-gray-400 font-mono text-[11px]">
            Halaman <strong className="text-slate-900 dark:text-white">{safePage}</strong> / {totalPages}
            {' • '}Menampilkan{' '}
            <strong className="text-slate-900 dark:text-white">
              {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, activeTotalCount)}
            </strong>{' '}
            dari {activeTotalCount}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-700 dark:text-gray-200 font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-white/10 cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-700 dark:text-gray-200 font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 dark:hover:bg-white/10 cursor-pointer transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* MODAL 1: NEW SHIFT REQUEST (Exchange, Change Shift, Jobdesk Change) */}
      {isShiftModalOpen && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Shift or Roster Request"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
        >
          <div className="bg-white dark:bg-[#18181A] rounded-2xl max-w-lg w-full p-6 border border-slate-200 dark:border-white/10 shadow-xl space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-[#111111] dark:text-white">New Shift / Roster Request</h3>
                <p className="text-xs text-[#647084] dark:text-gray-400 mt-0.5">
                  Submit a request for shift exchange or shift adjustment.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setIsShiftModalOpen(false)}
                className="p-1.5 text-[#647084] hover:text-[#111111] dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateShiftRequest} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">Request Type</label>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {[
                    { id: 'Shift Exchange' as RequestType, label: 'Shift Exchange' },
                    { id: 'Change Shift' as RequestType, label: 'Request Shift' }
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setNewShiftReqType(t.id)}
                      className={`py-2 px-2 rounded-xl text-center font-bold transition-all cursor-pointer ${
                        newShiftReqType === t.id
                          ? 'bg-[#111111] text-[#F9C900] shadow-xs dark:bg-[#F9C900] dark:text-[#111111]'
                          : 'bg-[#F5F6F8] dark:bg-white/5 text-[#647084] dark:text-slate-300 border border-slate-200 dark:border-white/15'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {newShiftReqType === 'Shift Exchange' ? (
                <div className="space-y-3">
                  {/* Same-Day vs Cross-Day Toggle */}
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-gray-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isCrossDaySwap}
                      onChange={(e) => setIsCrossDaySwap(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#111111] focus:ring-[#F9C900] cursor-pointer"
                    />
                    <span>Tukar jadwal di 2 hari berbeda (lintas hari, misal Senin ⇄ Selasa)</span>
                  </label>

                  <div className={isCrossDaySwap ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                    <ModernDatePicker
                      label={isCrossDaySwap ? 'Tanggal 1' : 'Target Date'}
                      value={shiftDate}
                      onChange={setShiftDate}
                      required
                    />
                    {isCrossDaySwap && (
                      <ModernDatePicker
                        label="Tanggal 2"
                        value={swapDate}
                        onChange={setSwapDate}
                        required
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">
                      Replacement Peer (Rekan Pengganti)
                    </label>
                    <select
                      value={targetEmployeeId}
                      onChange={(e) => setTargetEmployeeId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-[#E7F0FE]/50 dark:bg-[#18181A] text-xs text-[#111111] dark:text-white focus:outline-none focus:border-[#F9C900]"
                      required
                    >
                      <option value="" className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">Select replacement employee...</option>
                      {sortByEmployeeOrder(
                        employees.filter((e) => e.id !== currentUser?.employeeId && e.status === 'active'),
                        (e) => e.name,
                        'az'
                      ).map((emp) => (
                        <option key={emp.id} value={emp.id} className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">
                          {emp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Live Schedule Swap Preview */}
                  {targetEmployeeId && (() => {
                    const targetEmp = employees.find((e) => e.id === targetEmployeeId);
                    if (!targetEmp) return null;
                    const myName = currentUser?.name || 'Anda';
                    const dates = isCrossDaySwap && swapDate && swapDate !== shiftDate ? [shiftDate, swapDate] : [shiftDate];
                    return (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 space-y-2 text-[11px]">
                        <div className="font-bold text-slate-700 dark:text-gray-200">
                          Preview Perubahan Jadwal (Sesudah Disetujui):
                        </div>
                        <div className="space-y-1.5">
                          {dates.map((dIso) => {
                            const sA = findScheduleForEmployeeOnDate(currentUser?.employeeId, myName, dIso)?.shiftCode || '-';
                            const sB = findScheduleForEmployeeOnDate(targetEmp.id, targetEmp.name, dIso)?.shiftCode || '-';
                            return (
                              <div key={dIso} className="p-2 rounded-lg bg-white dark:bg-[#18181A] border border-slate-200/70 dark:border-white/10 space-y-0.5">
                                <div className="font-mono font-bold text-slate-800 dark:text-white">
                                  {formatDateWithDay(dIso)}
                                </div>
                                <div className="text-slate-600 dark:text-gray-300">
                                  • <strong>{myName}</strong>: {sA} &rarr; <strong className="text-[#8C6700] dark:text-[#F9C900]">{sB}</strong>
                                </div>
                                <div className="text-slate-600 dark:text-gray-300">
                                  • <strong>{targetEmp.name}</strong>: {sB} &rarr; <strong className="text-[#8C6700] dark:text-[#F9C900]">{sA}</strong>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <ModernDatePicker
                      label="Start Date"
                      value={shiftDate}
                      onChange={(d) => {
                        setShiftDate(d);
                        if (!shiftEndDate || shiftEndDate < d) {
                          setShiftEndDate(d);
                        }
                      }}
                      required
                    />
                    <ModernDatePicker
                      label="End Date"
                      value={shiftEndDate}
                      onChange={setShiftEndDate}
                      required
                    />
                  </div>

                  {/* Pilihan Hari (Day-of-Week Selector) */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-xs font-bold text-slate-700 dark:text-gray-200">
                        Pilih Hari
                      </label>
                      <div className="flex items-center gap-1 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setShiftDaysOfWeek([1, 2, 3, 4, 5, 6, 0])}
                          className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:border-[#F9C900] cursor-pointer"
                        >
                          Semua
                        </button>
                        <button
                          type="button"
                          onClick={() => setShiftDaysOfWeek([1, 2, 3, 4, 5])}
                          className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:border-[#F9C900] cursor-pointer"
                        >
                          Sen–Jum
                        </button>
                        <button
                          type="button"
                          onClick={() => setShiftDaysOfWeek([1, 2, 3, 4, 5, 6])}
                          className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:border-[#F9C900] cursor-pointer"
                        >
                          Sen–Sab
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 gap-1.5">
                      {SHIFT_DAY_OPTIONS.map((day) => {
                        const isSelected = shiftDaysOfWeek.includes(day.value);
                        const isSun = day.value === 0;
                        return (
                          <button
                            key={day.value}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setShiftDaysOfWeek((prev) =>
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

                    {(() => {
                      if (shiftDaysOfWeek.length === 0) {
                        return (
                          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            Pilih minimal 1 hari.
                          </p>
                        );
                      }
                      const matchedCount = expandDateRangeIso(shiftDate, shiftEndDate, 63, shiftDaysOfWeek).length;
                      return (
                        <p
                          className={`text-[11px] font-semibold ${
                            matchedCount === 0
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {matchedCount === 0
                            ? '0 hari cocok dalam rentang tanggal.'
                            : `${matchedCount} hari cocok dalam rentang tanggal`}
                        </p>
                      );
                    })()}
                  </div>
                </div>
              )}

              {newShiftReqType === 'Change Shift' && (
                <div>
                  <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">
                    Requested Shift Code
                  </label>
                  <select
                    value={requestedShift}
                    onChange={(e) => setRequestedShift(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] dark:border-white/15 bg-[#E7F0FE]/50 dark:bg-[#18181A] text-xs text-[#111111] dark:text-white focus:outline-none focus:border-[#F9C900]"
                  >
                    {requestableShifts.map((sh) => (
                      <option key={sh.id} value={sh.code} className="bg-white dark:bg-[#18181A] text-slate-900 dark:text-white">
                        {sh.name} ({sh.startTime} - {sh.endTime})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {newShiftReqType === 'Jobdesk Change' && (
                <div>
                  <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">
                    Requested Jobdesk Role
                  </label>
                  <select
                    value={requestedJobdesk}
                    onChange={(e) => setRequestedJobdesk(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] dark:border-white/10 bg-[#E7F0FE]/50 dark:bg-white/5 text-xs text-[#111111] dark:text-white focus:outline-none focus:border-[#F9C900]"
                  >
                    {jobdesks.map((j) => (
                      <option key={j.id} value={j.code}>
                        {j.code} &bull; {j.description}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">Reason / Alasan</label>
                <textarea
                  rows={3}
                  value={shiftReason}
                  onChange={(e) => setShiftReason(e.target.value)}
                  placeholder="Explain why this request is required..."
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] dark:border-white/10 bg-[#E7F0FE]/50 dark:bg-white/5 text-xs text-[#111111] dark:text-white focus:outline-none focus:border-[#F9C900]"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setIsShiftModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] text-xs font-bold border border-[#E5B800] cursor-pointer"
                >
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 2: NEW LEAVE REQUEST (Cuti, Izin Sakit, Izin Khusus) */}
      {isLeaveModalOpen && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Leave Application"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
        >
          <div className="bg-white dark:bg-[#18181A] rounded-2xl max-w-lg w-full p-6 border border-slate-200 dark:border-white/10 shadow-xl space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-[#111111] dark:text-white">New Leave Application</h3>
                <p className="text-xs text-[#647084] dark:text-gray-400 mt-0.5">
                  Submit Cuti (Leave), Sakit (Sick), or Ijin (Personal).
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setIsLeaveModalOpen(false)}
                className="p-1.5 text-[#647084] hover:text-[#111111] dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateLeaveRequest} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">Leave Category</label>
                <div className="grid grid-cols-3 gap-1.5 text-xs">
                  {[
                    { id: 'Cuti Tahunan', label: 'Cuti (Leave)' },
                    { id: 'Izin Sakit', label: 'Sakit (Sick)' },
                    { id: 'Izin Khusus', label: 'Ijin (Personal)' }
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setNewLeaveType(cat.id as LeaveType)}
                      className={`py-2 px-2 rounded-xl text-center font-bold transition-all cursor-pointer ${
                        newLeaveType === cat.id
                          ? 'bg-[#111111] text-[#F9C900] shadow-xs dark:bg-[#F9C900] dark:text-[#111111]'
                          : 'bg-[#F5F6F8] dark:bg-white/5 text-[#647084] dark:text-slate-300 border border-slate-200 dark:border-white/15'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <ModernDatePicker
                  label="Start Date"
                  value={leaveStartDate}
                  onChange={setLeaveStartDate}
                  required
                />
                <ModernDatePicker
                  label="End Date"
                  value={leaveEndDate}
                  onChange={setLeaveEndDate}
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">
                  Reason / Notes
                </label>
                <textarea
                  rows={3}
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="Keterangan cuti, izin keluarga, atau surat sakit..."
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD5E1] dark:border-white/10 bg-[#E7F0FE]/50 dark:bg-white/5 text-xs text-[#111111] dark:text-white focus:outline-none focus:border-[#F9C900]"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setIsLeaveModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] text-xs font-bold border border-[#E5B800] cursor-pointer"
                >
                  Submit Application
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 3: TELEGRAM NOTIFICATION CONFIGURATION */}
      {isTelegramModalOpen && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Alert Notifikasi Telegram"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
        >
          <div className="bg-white dark:bg-[#18181A] rounded-2xl max-w-lg w-full p-6 border border-slate-200 dark:border-white/10 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#111111] dark:text-white">Alert Notifikasi Telegram</h3>
                  <p className="text-xs text-[#647084] dark:text-gray-400 mt-0.5">
                    Notifikasi otomatis pengajuan Requests & Leaves ke grup / channel Telegram.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup dialog"
                onClick={() => setIsTelegramModalOpen(false)}
                className="p-1.5 text-[#647084] hover:text-[#111111] dark:hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTelegramConfig} className="space-y-4">
              {/* Status Toggle */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10">
                <div>
                  <span className="text-xs font-bold text-slate-900 dark:text-white block">Status Notifikasi</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {telegramConfig.enabled
                      ? 'Notifikasi aktif dan otomatis terkirim saat ada request baru'
                      : 'Notifikasi sedang dinonaktifkan'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={telegramConfig.enabled}
                  aria-label="Toggle notifikasi Telegram"
                  onClick={() => setTelegramConfig({ ...telegramConfig, enabled: !telegramConfig.enabled })}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer ${
                    telegramConfig.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-white/20'
                  }`}
                >
                  <div
                    className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                      telegramConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Bot Token Input */}
              <div>
                <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">
                  Telegram Bot Token
                </label>
                <div className="relative">
                  <Key className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={telegramConfig.botToken}
                    onChange={(e) => setTelegramConfig({ ...telegramConfig, botToken: e.target.value })}
                    placeholder="Contoh: 123456789:ABCdefGHIjklMNOpqrSTUvwxyz"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-[#111111] dark:text-white font-mono focus:outline-none focus:border-[#F9C900]"
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 block">
                  Dapatkan Bot Token melalui bot resmi Telegram <strong>@BotFather</strong>.
                </span>
              </div>

              {/* Chat ID / Group ID Input */}
              <div>
                <label className="block text-xs font-bold text-[#111111] dark:text-white mb-1">
                  Telegram Chat ID / Group ID / Channel
                </label>
                <div className="relative">
                  <Hash className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={telegramConfig.chatId}
                    onChange={(e) => setTelegramConfig({ ...telegramConfig, chatId: e.target.value })}
                    placeholder="Contoh: -100123456789 atau @namagrup"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-black/20 text-xs text-[#111111] dark:text-white font-mono focus:outline-none focus:border-[#F9C900]"
                  />
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 block">
                  Pastikan bot telah dimasukkan ke dalam grup/channel dan diberi izin mengirim pesan.
                </span>
              </div>

              {/* Live Preview Box with Clean Format */}
              <div className="p-3 bg-slate-50 dark:bg-black/30 rounded-xl border border-slate-200 dark:border-white/10 space-y-1.5 text-xs font-mono">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Preview Format Notifikasi:
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                    Clean
                  </span>
                </div>
                <div className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed bg-white dark:bg-black/40 p-3 rounded-lg border border-slate-200/60 dark:border-white/5 font-mono">
                  <p className="font-bold text-slate-900 dark:text-white mb-2">🔄 Tukar Shift (Swap)</p>
                  <div className="space-y-0.5">
                    <p>Pemohon : <code>I Putu Wijaya</code></p>
                    <p>Tanggal : <code>Rabu, 18/11/2026</code></p>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-white/5 text-[10px] text-slate-500 dark:text-slate-400">
                    🔄 Tukar Shift · 🕒 Request Shift · 🏖️ Cuti · 🤒 Sakit · 📝 Izin
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={handleTestTelegramAlert}
                  disabled={isTestingTelegram}
                  className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-800 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-2xs"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isTestingTelegram ? 'Mengirim...' : 'Kirim Uji Coba (Test)'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTelegramModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] text-xs font-bold border border-[#E5B800] cursor-pointer shadow-xs"
                  >
                    Simpan Pengaturan
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 4: REVIEW DETAIL SHIFT REQUEST */}
      {selectedShiftReview && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Pengajuan Shift"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
          onClick={() => setSelectedShiftReview(null)}
        >
          <div
            className="bg-white dark:bg-[#18181A] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 border border-slate-200 dark:border-white/15 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-white/10 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200 text-[10px] font-bold uppercase tracking-wider border border-slate-200 dark:border-white/15">
                    {formatRequestTypeLabel(selectedShiftReview.requestType)}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${getStatusBadgeClass(selectedShiftReview.status)}`}>
                    {selectedShiftReview.status}
                  </span>
                </div>
                <h3 className="text-base font-black text-[#111111] dark:text-white mt-2">
                  Detail Pengajuan Shift
                </h3>
              </div>
              <button
                type="button"
                aria-label="Tutup detail"
                onClick={() => setSelectedShiftReview(null)}
                className="p-1.5 text-[#647084] dark:text-slate-300 hover:text-[#111111] dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  Pemohon
                </span>
                <div className="flex items-center gap-2 mt-1">
                  {(() => {
                    const av = getEmployeeAvatarColor([selectedShiftReview.requesterEmployeeId, selectedShiftReview.requesterName], employees);
                    return (
                      <span
                        style={{ backgroundColor: av.bg, color: av.text }}
                        className="w-7 h-7 rounded-full text-[10px] font-black inline-flex items-center justify-center shrink-0"
                      >
                        {getAvatarInitials(selectedShiftReview.requesterName, 'EM')}
                      </span>
                    );
                  })()}
                  <p className="font-bold text-slate-900 dark:text-white">{selectedShiftReview.requesterName}</p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  {selectedShiftReview.endDate && selectedShiftReview.endDate !== selectedShiftReview.workDate
                    ? `Tanggal Shift (${expandDateRangeIso(selectedShiftReview.workDate, selectedShiftReview.endDate, 62, selectedShiftReview.daysOfWeek).length} Hari)`
                    : 'Tanggal Shift'}
                </span>
                <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedShiftReview.swapDate && selectedShiftReview.swapDate !== selectedShiftReview.workDate
                    ? `${formatDateWithDay(selectedShiftReview.workDate)} ⇄ ${formatDateWithDay(selectedShiftReview.swapDate)}`
                    : selectedShiftReview.endDate && selectedShiftReview.endDate !== selectedShiftReview.workDate
                    ? `${formatDateWithDay(selectedShiftReview.workDate)} → ${formatDateWithDay(selectedShiftReview.endDate)}`
                    : formatDateWithDay(selectedShiftReview.workDate)}
                </p>
                {formatDaysOfWeekIndo(selectedShiftReview.daysOfWeek) && (
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
                    Hari: {formatDaysOfWeekIndo(selectedShiftReview.daysOfWeek)}
                  </p>
                )}
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Diajukan: {formatSubmittedDateTime(selectedShiftReview.createdAt)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                  Detail Perubahan
                </span>
                {(() => {
                  const requesterSched = findScheduleForEmployeeOnDate(
                    selectedShiftReview.requesterEmployeeId,
                    selectedShiftReview.requesterName,
                    selectedShiftReview.workDate
                  );
                  const replacementSched = findScheduleForEmployeeOnDate(
                    selectedShiftReview.replacementEmployeeId,
                    selectedShiftReview.replacementName,
                    selectedShiftReview.workDate
                  );
                  const resolvedCurrentShift =
                    (selectedShiftReview.currentShift && selectedShiftReview.currentShift !== '-'
                      ? selectedShiftReview.currentShift
                      : requesterSched?.shiftCode) || '-';
                  const resolvedReplacementShift =
                    (selectedShiftReview.replacementCurrentShift && selectedShiftReview.replacementCurrentShift !== '-'
                      ? selectedShiftReview.replacementCurrentShift
                      : replacementSched?.shiftCode) || '-';

                  if (selectedShiftReview.requestType === 'Shift Exchange') {
                    const isCrossDay = Boolean(
                      selectedShiftReview.swapDate && selectedShiftReview.swapDate !== selectedShiftReview.workDate
                    );
                    const reqDay2Sched = isCrossDay
                      ? findScheduleForEmployeeOnDate(
                          selectedShiftReview.requesterEmployeeId,
                          selectedShiftReview.requesterName,
                          selectedShiftReview.swapDate
                        )
                      : undefined;
                    const repDay2Sched = isCrossDay
                      ? findScheduleForEmployeeOnDate(
                          selectedShiftReview.replacementEmployeeId,
                          selectedShiftReview.replacementName,
                          selectedShiftReview.swapDate
                        )
                      : undefined;
                    const resolvedDay2CurrentShift =
                      (selectedShiftReview.swapCurrentShift && selectedShiftReview.swapCurrentShift !== '-'
                        ? selectedShiftReview.swapCurrentShift
                        : reqDay2Sched?.shiftCode) || '-';
                    const resolvedDay2ReplacementShift =
                      (selectedShiftReview.swapReplacementCurrentShift &&
                      selectedShiftReview.swapReplacementCurrentShift !== '-'
                        ? selectedShiftReview.swapReplacementCurrentShift
                        : repDay2Sched?.shiftCode) || '-';

                    return (
                      <div className="space-y-1.5 text-slate-700 dark:text-slate-200">
                        <p>
                          Rekan Pengganti:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {selectedShiftReview.replacementName || '-'}
                          </strong>
                        </p>
                        {isCrossDay ? (
                          <div className="space-y-1 pt-0.5">
                            <p>
                              <span className="font-mono font-semibold">{formatDateDMY(selectedShiftReview.workDate)}:</span>{' '}
                              {selectedShiftReview.requesterName} (<strong>{resolvedCurrentShift}</strong>) ⇄{' '}
                              {selectedShiftReview.replacementName} (<strong>{resolvedReplacementShift}</strong>)
                            </p>
                            <p>
                              <span className="font-mono font-semibold">{formatDateDMY(selectedShiftReview.swapDate!)}:</span>{' '}
                              {selectedShiftReview.requesterName} (<strong>{resolvedDay2CurrentShift}</strong>) ⇄{' '}
                              {selectedShiftReview.replacementName} (<strong>{resolvedDay2ReplacementShift}</strong>)
                            </p>
                          </div>
                        ) : (
                          <p>
                            Shift Saat Ini: <strong>{resolvedCurrentShift}</strong> &rarr; Shift Pengganti:{' '}
                            <strong>{resolvedReplacementShift}</strong>
                          </p>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-1 text-slate-700 dark:text-slate-200">
                      <p>
                        Shift Saat Ini: <strong>{resolvedCurrentShift}</strong> &rarr; Shift Diminta:{' '}
                        <strong className="text-[#8C6700] dark:text-[#F9C900]">
                          {selectedShiftReview.requestedShift || '-'}
                        </strong>
                      </p>
                    </div>
                  );
                })()}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                  Alasan / Keterangan
                </span>
                <p className="text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                  {selectedShiftReview.reason || '-'}
                </p>
              </div>
            </div>

            {selectedShiftReview.status === 'Rejected' && selectedShiftReview.rejectionReason && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 block mb-1">
                  Alasan Penolakan
                </span>
                <p className="text-rose-800 dark:text-rose-200 whitespace-pre-line leading-relaxed">
                  {selectedShiftReview.rejectionReason}
                </p>
              </div>
            )}

            {(selectedShiftReview.status === 'Pending Approval' ||
              selectedShiftReview.status === 'Pending Replacement' ||
              (selectedShiftReview.status as string) === 'Pending') &&
              selectedShiftReview.needReviewReason && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block mb-1">
                    Alasan Need Review
                  </span>
                  <p className="text-amber-900 dark:text-amber-200 whitespace-pre-line leading-relaxed">
                    {selectedShiftReview.needReviewReason}
                  </p>
                </div>
              )}

            {(selectedShiftReview.status === 'Pending Approval' ||
              selectedShiftReview.status === 'Pending Replacement' ||
              (selectedShiftReview.status as string) === 'Pending') && (
              <ScheduleApprovalPreview
                mode="shift"
                request={selectedShiftReview}
                schedules={schedules}
                shifts={shifts}
                employees={employees}
              />
            )}

            {isAdminOrSpv && pendingReviewAction !== null && (
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${
                  pendingReviewAction === 'reject'
                    ? 'bg-rose-50/80 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30'
                    : 'bg-amber-50/80 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="shift-action-reason"
                    className={`font-bold ${
                      pendingReviewAction === 'reject'
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {pendingReviewAction === 'reject' ? 'Alasan Penolakan' : 'Alasan Need Review'}
                  </label>
                  <span
                    className={`text-[10px] font-bold ${
                      pendingReviewAction === 'reject'
                        ? 'text-rose-600 dark:text-rose-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    *Wajib
                  </span>
                </div>
                <textarea
                  id="shift-action-reason"
                  rows={3}
                  value={actionReasonInput}
                  onChange={(e) => {
                    setActionReasonInput(e.target.value);
                    if (actionReasonError) setActionReasonError('');
                  }}
                  placeholder={
                    pendingReviewAction === 'reject'
                      ? 'Tuliskan alasan penolakan pengajuan ini...'
                      : 'Tuliskan alasan pengajuan ini perlu direview ulang...'
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#111111] px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F9C900]/60 resize-none"
                />
                {actionReasonError && (
                  <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                    {actionReasonError}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetReviewAction}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = actionReasonInput.trim();
                      if (!trimmed) {
                        setActionReasonError('Alasan wajib diisi.');
                        return;
                      }
                      if (pendingReviewAction === 'reject') {
                        rejectRequest(selectedShiftReview.id, trimmed);
                        showToast('Request ditolak.', 'info');
                      } else {
                        const res = cancelApproveRequest(selectedShiftReview.id, trimmed);
                        showToast(
                          res.message || 'Status dikembalikan ke Pending Approval (Need Review).',
                          res.success ? 'info' : 'error'
                        );
                      }
                      resetReviewAction();
                      setSelectedShiftReview(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      pendingReviewAction === 'reject'
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-amber-500 hover:bg-amber-600 text-[#111111]'
                    }`}
                  >
                    {pendingReviewAction === 'reject' ? 'Konfirmasi Reject' : 'Konfirmasi Need Review'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10 flex-wrap">
              {isCurrentUserEmployee(
                selectedShiftReview.replacementEmployeeId,
                selectedShiftReview.replacementName
              ) &&
                selectedShiftReview.status === 'Pending Replacement' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        respondReplacementConsent(selectedShiftReview.id, 'Rejected');
                        showToast('Exchange request rejected.', 'info');
                        setSelectedShiftReview(null);
                      }}
                      className="px-3.5 py-2 rounded-xl border border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/50 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20 text-xs font-bold cursor-pointer transition-colors"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        respondReplacementConsent(selectedShiftReview.id, 'Accepted');
                        showToast('Exchange consent approved. Forwarded to SPV.', 'success');
                        setSelectedShiftReview(null);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-[#111111] text-xs font-bold cursor-pointer transition-colors"
                    >
                      Accept
                    </button>
                  </>
                )}

              {isAdminOrSpv &&
                (selectedShiftReview.status === 'Pending Approval' ||
                  selectedShiftReview.status === 'Pending Replacement' ||
                  (selectedShiftReview.status as string) === 'Pending') && (
                  <>
                    <button
                      type="button"
                      title="Reject"
                      aria-label="Reject"
                      onClick={() => {
                        setPendingReviewAction('reject');
                        setActionReasonInput('');
                        setActionReasonError('');
                      }}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/50 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20 text-xs font-bold cursor-pointer transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      title="Approve"
                      aria-label="Approve"
                      onClick={() => {
                        const res = approveRequest(selectedShiftReview.id);
                        showToast(res.message || 'Request disetujui & schedule otomatis diperbarui.', 'success');
                        setSelectedShiftReview(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] text-[#F9C900] hover:bg-black dark:bg-[#F9C900] dark:text-[#111111] dark:hover:bg-[#E5B800] text-xs font-bold cursor-pointer transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                  </>
                )}

              {(isAdminOrSpv ||
                isCurrentUserEmployee(
                  selectedShiftReview.requesterEmployeeId,
                  selectedShiftReview.requesterName
                )) &&
                (selectedShiftReview.status === 'Pending Replacement' ||
                  selectedShiftReview.status === 'Pending Approval' ||
                  (selectedShiftReview.status as string) === 'Pending') && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelRequest(selectedShiftReview.id);
                      showToast('Request cancelled.', 'info');
                      setSelectedShiftReview(null);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                )}

              {isAdminOrSpv && selectedShiftReview.status === 'Approved' && (
                <button
                  type="button"
                  title="Cancel Approve & kembalikan ke status Pending Approval"
                  aria-label="Need Review"
                  onClick={() => {
                    setPendingReviewAction('need_review');
                    setActionReasonInput('');
                    setActionReasonError('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 text-xs font-bold cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Need Review</span>
                </button>
              )}

              {(isAdminOrSpv ||
                isCurrentUserEmployee(
                  selectedShiftReview.requesterEmployeeId,
                  selectedShiftReview.requesterName
                )) && (
                <button
                  type="button"
                  title="Delete Request"
                  aria-label="Delete Request"
                  onClick={() => {
                    if (!window.confirm('Hapus request ini secara permanen?')) return;
                    deleteRequest(selectedShiftReview.id);
                    showToast('Request berhasil dihapus.', 'info');
                    setSelectedShiftReview(null);
                  }}
                  className="p-2 rounded-xl border border-slate-300 dark:border-white/20 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-300 dark:hover:border-rose-500/50 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 5: REVIEW DETAIL LEAVE APPLICATION */}
      {selectedLeaveReview && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Detail Pengajuan Cuti / Izin"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
          onClick={() => setSelectedLeaveReview(null)}
        >
          <div
            className="bg-white dark:bg-[#18181A] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 border border-slate-200 dark:border-white/15 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-white/10 pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200 text-[10px] font-bold border border-slate-200 dark:border-white/15">
                    {formatLeaveTypeLabel(selectedLeaveReview.type)}
                  </span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${getStatusBadgeClass(selectedLeaveReview.status)}`}>
                    {selectedLeaveReview.status}
                  </span>
                </div>
                <h3 className="text-base font-black text-[#111111] dark:text-white mt-2">
                  Detail Pengajuan Cuti & Izin
                </h3>
              </div>
              <button
                type="button"
                aria-label="Tutup detail"
                onClick={() => setSelectedLeaveReview(null)}
                className="p-1.5 text-[#647084] dark:text-slate-300 hover:text-[#111111] dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  Pemohon
                </span>
                <div className="flex items-center gap-2 mt-1">
                  {(() => {
                    const av = getEmployeeAvatarColor([selectedLeaveReview.employeeId, selectedLeaveReview.employeeName], employees);
                    return (
                      <span
                        style={{ backgroundColor: av.bg, color: av.text }}
                        className="w-7 h-7 rounded-full text-[10px] font-black inline-flex items-center justify-center shrink-0"
                      >
                        {getAvatarInitials(selectedLeaveReview.employeeName, 'EM')}
                      </span>
                    );
                  })()}
                  <p className="font-bold text-slate-900 dark:text-white">{selectedLeaveReview.employeeName}</p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  Durasi ({countLeaveDays(selectedLeaveReview.startDate, selectedLeaveReview.endDate)} Hari)
                </span>
                <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatDateDMY(selectedLeaveReview.startDate)} &rarr; {formatDateDMY(selectedLeaveReview.endDate)}
                </p>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Diajukan: {formatSubmittedDateTime(selectedLeaveReview.createdAt)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                  Jadwal Tanggal
                </span>
                <p className="text-slate-800 dark:text-slate-200 font-semibold">
                  {selectedLeaveReview.startDate === selectedLeaveReview.endDate
                    ? formatDateWithDay(selectedLeaveReview.startDate)
                    : `${formatDateWithDay(selectedLeaveReview.startDate)} s/d ${formatDateWithDay(selectedLeaveReview.endDate)}`}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 sm:col-span-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                  Alasan / Catatan
                </span>
                <p className="text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                  {selectedLeaveReview.reason || '-'}
                </p>
              </div>
            </div>

            {selectedLeaveReview.status === 'Rejected' && selectedLeaveReview.rejectionReason && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 block mb-1">
                  Alasan Penolakan
                </span>
                <p className="text-rose-800 dark:text-rose-200 whitespace-pre-line leading-relaxed">
                  {selectedLeaveReview.rejectionReason}
                </p>
              </div>
            )}

            {selectedLeaveReview.status === 'Pending' && selectedLeaveReview.needReviewReason && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block mb-1">
                  Alasan Need Review
                </span>
                <p className="text-amber-900 dark:text-amber-200 whitespace-pre-line leading-relaxed">
                  {selectedLeaveReview.needReviewReason}
                </p>
              </div>
            )}

            {selectedLeaveReview.status === 'Pending' && (
              <ScheduleApprovalPreview
                mode="leave"
                leave={selectedLeaveReview}
                schedules={schedules}
                shifts={shifts}
                employees={employees}
              />
            )}

            {selectedLeaveReview.status === 'Approved' && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Pengajuan disetujui dan jadwal pada Shift & Jobdesk sudah diperbarui otomatis.</span>
              </div>
            )}

            {isAdminOrSpv && pendingReviewAction !== null && (
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${
                  pendingReviewAction === 'reject'
                    ? 'bg-rose-50/80 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30'
                    : 'bg-amber-50/80 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/30'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="leave-action-reason"
                    className={`font-bold ${
                      pendingReviewAction === 'reject'
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {pendingReviewAction === 'reject' ? 'Alasan Penolakan' : 'Alasan Need Review'}
                  </label>
                  <span
                    className={`text-[10px] font-bold ${
                      pendingReviewAction === 'reject'
                        ? 'text-rose-600 dark:text-rose-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    *Wajib
                  </span>
                </div>
                <textarea
                  id="leave-action-reason"
                  rows={3}
                  value={actionReasonInput}
                  onChange={(e) => {
                    setActionReasonInput(e.target.value);
                    if (actionReasonError) setActionReasonError('');
                  }}
                  placeholder={
                    pendingReviewAction === 'reject'
                      ? 'Tuliskan alasan penolakan pengajuan ini...'
                      : 'Tuliskan alasan pengajuan ini perlu direview ulang...'
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-[#111111] px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#F9C900]/60 resize-none"
                />
                {actionReasonError && (
                  <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                    {actionReasonError}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetReviewAction}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = actionReasonInput.trim();
                      if (!trimmed) {
                        setActionReasonError('Alasan wajib diisi.');
                        return;
                      }
                      if (pendingReviewAction === 'reject') {
                        rejectLeave(selectedLeaveReview.id, trimmed);
                        showToast('Pengajuan cuti/izin ditolak.', 'info');
                      } else {
                        const res = cancelApproveLeave(selectedLeaveReview.id, trimmed);
                        showToast(
                          res.message || 'Status dikembalikan ke Pending (Need Review).',
                          res.success ? 'info' : 'error'
                        );
                      }
                      resetReviewAction();
                      setSelectedLeaveReview(null);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      pendingReviewAction === 'reject'
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-amber-500 hover:bg-amber-600 text-[#111111]'
                    }`}
                  >
                    {pendingReviewAction === 'reject' ? 'Konfirmasi Reject' : 'Konfirmasi Need Review'}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10 flex-wrap">
              {isAdminOrSpv && selectedLeaveReview.status === 'Pending' && (
                <>
                  <button
                    type="button"
                    title="Reject"
                    aria-label="Reject"
                    onClick={() => {
                      setPendingReviewAction('reject');
                      setActionReasonInput('');
                      setActionReasonError('');
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/50 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20 text-xs font-bold cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    title="Approve"
                    aria-label="Approve"
                    onClick={() => {
                      approveLeave(selectedLeaveReview.id);
                      showToast('Pengajuan cuti/izin disetujui & schedule diperbarui.', 'success');
                      setSelectedLeaveReview(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111111] text-[#F9C900] hover:bg-black dark:bg-[#F9C900] dark:text-[#111111] dark:hover:bg-[#E5B800] text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                </>
              )}

              {(isAdminOrSpv ||
                isCurrentUserEmployee(
                  selectedLeaveReview.employeeId,
                  selectedLeaveReview.employeeName
                )) &&
                selectedLeaveReview.status === 'Pending' && (
                <button
                  type="button"
                  onClick={() => {
                    cancelLeave(selectedLeaveReview.id);
                    showToast('Pengajuan cuti/izin dibatalkan.', 'info');
                    setSelectedLeaveReview(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
              )}

              {isAdminOrSpv && selectedLeaveReview.status === 'Approved' && (
                <button
                  type="button"
                  title="Cancel Approve & kembalikan ke status Pending"
                  aria-label="Need Review"
                  onClick={() => {
                    setPendingReviewAction('need_review');
                    setActionReasonInput('');
                    setActionReasonError('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25 text-xs font-bold cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Need Review</span>
                </button>
              )}

              {(isAdminOrSpv ||
                isCurrentUserEmployee(
                  selectedLeaveReview.employeeId,
                  selectedLeaveReview.employeeName
                )) && (
                <button
                  type="button"
                  title="Delete Request"
                  aria-label="Delete Request"
                  onClick={() => {
                    if (!window.confirm('Hapus pengajuan cuti/izin ini secara permanen?')) return;
                    deleteLeave(selectedLeaveReview.id);
                    showToast('Pengajuan cuti/izin berhasil dihapus.', 'info');
                    setSelectedLeaveReview(null);
                  }}
                  className="p-2 rounded-xl border border-slate-300 dark:border-white/20 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-300 dark:hover:border-rose-500/50 dark:hover:bg-rose-500/15 dark:hover:text-rose-300 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
