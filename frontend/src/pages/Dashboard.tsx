import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { Monitor } from 'lucide-react';
import { isOffShiftCode } from '../utils/codeStyles';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import { getTodayIso, parseLocalDate } from '../utils/dateUtils';
import { getStoredHolidays } from '../utils/holidayUtils';
import { sortByEmployeeOrder, EmployeeSortMode } from '../utils/employeeSort';
import { getShiftOperationalRank } from '../utils/scheduleRules';
import { API_BASE } from '../api/client';
import { ShiftMasterItem } from '../types';
import {
  DashboardRosterItem,
  DashboardKpis,
  DashboardKanbanColumn,
  DashboardShiftGroup,
  DashboardServerSummary,
} from '../components/dashboard/DashboardTypes';
import { DashboardAlertsBar } from '../components/dashboard/DashboardAlertsBar';
import { DashboardKpiRow } from '../components/dashboard/DashboardKpiRow';
import { DashboardJobdeskKanban } from '../components/dashboard/DashboardJobdeskKanban';
import { DashboardShiftDistribution } from '../components/dashboard/DashboardShiftDistribution';
import { DashboardDirectoryTable } from '../components/dashboard/DashboardDirectoryTable';
import { DashboardWeeklyChart } from '../components/dashboard/DashboardWeeklyChart';
import { DashboardDetailModal } from '../components/dashboard/DashboardModals';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

const getDashboardShiftDistRank = (code?: string): number => {
  const c = (code || '').trim().toLowerCase();
  if (c === 'pagi 7' || c === 'pagi7') return 1;
  if (c === 'pagi 8' || c === 'pagi8') return 2;
  if (c === 'siang' || c === 'midday' || c === 'mid-day') return 3;
  if (c === 'sore') return 4;
  if (c === 'malam') return 5;
  if (c.includes('ijin') || c.includes('izin')) return 6;
  if (c.includes('sakit')) return 7;
  if (c.includes('cuti')) return 8;
  if (c === 'off' || c === 'day off' || c === 'libur') return 9;
  return 100;
};

export const Dashboard: React.FC = () => {
  const {
    employees,
    schedules,
    shifts,
    jobdesks,
    leaves,
    requests,
    currentUser,
    deleteSchedule,
  } = useAuth();
  const navigate = useNavigate();

  const canManage = currentUser?.role === 'Admin' || currentUser?.role === 'SPV';
  const isEmployeeOnly = currentUser?.role === 'Employee';

  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIso());
  const [locationFilter, setLocationFilter] = useState<'All' | 'Badung' | 'Denpasar'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterShift, setFilterShift] = useState<string>('all');
  const [filterJobdesk, setFilterJobdesk] = useState<string>('all');
  const [filterDutyStatus, setFilterDutyStatus] = useState<'all' | 'working' | 'off'>('all');
  const [sortMode, setSortMode] = useState<EmployeeSortMode>('default');
  const [serverSummary, setServerSummary] = useState<DashboardServerSummary | null>(null);

  const [activeModalTitle, setActiveModalTitle] = useState<string | null>(null);
  const [modalAssignments, setModalAssignments] = useState<DashboardRosterItem[]>([]);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<DashboardRosterItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchSummary = async () => {
      try {
        const token = localStorage.getItem('ctso_cms_token');
        if (!token) return;
        const res = await fetch(
          `${API_BASE}/dashboard/summary?date=${encodeURIComponent(selectedDate)}&hub=${encodeURIComponent(locationFilter)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as DashboardServerSummary;
        if (!cancelled && data && typeof data.totalEmployees === 'number') {
          setServerSummary(data);
        }
      } catch {
        // Fallback silently to client-side state
      }
    };
    fetchSummary();
    const poll = window.setInterval(fetchSummary, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [selectedDate, locationFilter]);

  useEffect(() => {
    if (!activeModalTitle) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveModalTitle(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeModalTitle]);

  const activeEmployeesList = useMemo(
    () => employees.filter((e) => (e.status || 'active').toLowerCase() === 'active'),
    [employees]
  );

  const empMap = useMemo(() => {
    const m = new Map<string, (typeof employees)[number]>();
    activeEmployeesList.forEach((e) => {
      m.set(e.id, e);
      m.set(e.employeeNo, e);
      if (e.name) m.set(e.name.toLowerCase(), e);
    });
    return m;
  }, [activeEmployeesList]);

  const shiftByCode = useMemo(() => {
    const m = new Map<string, ShiftMasterItem>();
    shifts.forEach((sh) => m.set(sh.code, sh));
    return m;
  }, [shifts]);

  const isOffShift = useCallback(
    (shiftCode: string): boolean => isOffShiftCode(shiftCode, shifts),
    [shifts]
  );

  const getShiftHours = useCallback(
    (shiftCode: string): string => {
      if (isOffShift(shiftCode)) return 'Off / Rest';
      const sh = shiftByCode.get(shiftCode);
      if (!sh) return '-';
      return `${sh.startTime} - ${sh.endTime}${sh.endDayOffset > 0 ? ' (+1)' : ''}`;
    },
    [shiftByCode, isOffShift]
  );

  const approvedLeavesToday = useMemo(() => {
    if (!Array.isArray(leaves)) return [];
    return leaves.filter((l) => {
      if (l.status !== 'Approved') return false;
      const isActiveEmp =
        empMap.has(l.employeeId) ||
        Boolean(l.employeeName && empMap.has(l.employeeName.toLowerCase()));
      if (!isActiveEmp) return false;
      return l.startDate <= selectedDate && l.endDate >= selectedDate;
    });
  }, [leaves, selectedDate, empMap]);

  const buildDayAssignments = useCallback(
    (dateIso: string): DashboardRosterItem[] => {
      const explicit: DashboardRosterItem[] = schedules
        .filter((s) => {
          if (s.date !== dateIso) return false;
          const hasEmp = empMap.has(s.employeeId) || (s.employeeCode && empMap.has(s.employeeCode));
          if (!hasEmp) return false;
          if (currentUser?.role === 'Employee' && s.publicationStatus !== 'Published') return false;
          if (locationFilter !== 'All' && s.location !== locationFilter) return false;
          return true;
        })
        .map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          employeeName: s.employeeName,
          employeeCode: s.employeeCode,
          date: s.date,
          shiftCode: s.shiftCode,
          jobdeskCode: s.jobdeskCode,
          agent: s.agent,
          location: s.location,
          publicationStatus: s.publicationStatus,
          note: s.note,
        }));

      const parsedDate = parseLocalDate(dateIso);
      const holidays = getStoredHolidays(parsedDate.getFullYear());
      const isAutoOffDay = parsedDate.getDay() === 0 || Boolean(holidays[dateIso]);
      if (!isAutoOffDay) return explicit;

      const explicitAllForDay = schedules.filter((s) => s.date === dateIso);
      const autoOff: DashboardRosterItem[] = activeEmployeesList
        .filter((emp) => {
          if (locationFilter !== 'All' && emp.defaultLocation !== locationFilter) return false;
          return !explicitAllForDay.some(
            (s) =>
              s.employeeId === emp.id ||
              s.employeeId === emp.employeeNo ||
              s.employeeCode === emp.employeeNo
          );
        })
        .map((emp) => ({
          id: `auto_off_${dateIso}_${emp.id}`,
          employeeId: emp.id,
          employeeName: emp.name,
          employeeCode: emp.employeeNo,
          date: dateIso,
          shiftCode: 'OFF',
          location: emp.defaultLocation,
          publicationStatus: 'Published',
          isAutoOff: true,
        }));

      return [...explicit, ...autoOff];
    },
    [schedules, empMap, currentUser, locationFilter, activeEmployeesList]
  );

  const dayAssignments = useMemo(() => buildDayAssignments(selectedDate), [buildDayAssignments, selectedDate]);

  const kpis: DashboardKpis = useMemo(() => {
    const relevantEmployees =
      locationFilter === 'All'
        ? activeEmployeesList
        : activeEmployeesList.filter((e) => e.defaultLocation === locationFilter);

    const workingAssignments = dayAssignments.filter((s) => !isOffShift(s.shiftCode));
    const offAssignments = dayAssignments.filter((s) => isOffShift(s.shiftCode));

    const offEmpIds = new Set(offAssignments.map((s) => s.employeeId || s.employeeCode));
    const additionalLeaves: DashboardRosterItem[] = approvedLeavesToday
      .filter((l) => !offEmpIds.has(l.employeeId))
      .map((l) => ({
        id: `leave_${l.id}`,
        employeeId: l.employeeId,
        employeeName: l.employeeName,
        employeeCode: empMap.get(l.employeeId)?.employeeNo || l.employeeId,
        date: selectedDate,
        shiftCode: l.type || 'CUTI',
        location: empMap.get(l.employeeId)?.defaultLocation || 'Badung',
        publicationStatus: 'Approved Leave',
      }));

    const scheduledKeySet = new Set<string>();
    [...workingAssignments, ...offAssignments, ...additionalLeaves].forEach((s) => {
      if (s.employeeId) scheduledKeySet.add(s.employeeId);
      if (s.employeeCode) scheduledKeySet.add(s.employeeCode);
    });
    const unscheduledEmployees = relevantEmployees.filter(
      (e) => !scheduledKeySet.has(e.id) && !scheduledKeySet.has(e.employeeNo)
    );

    const badungShift = workingAssignments.filter(
      (s) => s.location === 'Badung' || (!s.location && empMap.get(s.employeeId)?.defaultLocation === 'Badung')
    ).length;
    const denpasarShift = workingAssignments.filter(
      (s) => s.location === 'Denpasar' || (!s.location && empMap.get(s.employeeId)?.defaultLocation === 'Denpasar')
    ).length;

    return {
      totalEmployees: relevantEmployees.length,
      workingToday: workingAssignments.length,
      offDay: offAssignments.length + additionalLeaves.length,
      unscheduledCount: unscheduledEmployees.length,
      badungShift,
      denpasarShift,
      workingAssignments,
      offAssignments,
      additionalLeaves,
      unscheduledEmployees,
    };
  }, [
    activeEmployeesList,
    dayAssignments,
    isOffShift,
    approvedLeavesToday,
    empMap,
    selectedDate,
    locationFilter,
  ]);

  const kanbanColumns: DashboardKanbanColumn[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const workingStaff = dayAssignments.filter((s) => {
      if (isOffShift(s.shiftCode)) return false;
      if (filterShift !== 'all' && s.shiftCode !== filterShift) return false;
      if (filterJobdesk !== 'all' && (s.jobdeskCode || 'UNASSIGNED') !== filterJobdesk) return false;
      if (q) {
        const match =
          (s.employeeName || '').toLowerCase().includes(q) ||
          (s.employeeCode || '').toLowerCase().includes(q) ||
          (s.shiftCode || '').toLowerCase().includes(q) ||
          (s.jobdeskCode || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
    const activeMasterJobdesks = jobdesks.filter((j) => j.status === 'active' || !j.status);
    const targetJobdesks = activeMasterJobdesks.length > 0 ? activeMasterJobdesks : jobdesks;

    const jobdeskCols = targetJobdesks
      .map((jd) => {
        const items = sortByEmployeeOrder(
          workingStaff.filter((s) => s.jobdeskCode === jd.code),
          (s) => s.employeeName || '',
          sortMode
        ).sort((a, b) => getShiftOperationalRank(a.shiftCode) - getShiftOperationalRank(b.shiftCode));
        return {
          code: jd.code,
          name: jd.name || jd.code,
          color: jd.color || '#0284C7',
          textColor: jd.textColor,
          items,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' }));

    const noJobdeskItems = sortByEmployeeOrder(
      workingStaff.filter((s) => !(s.jobdeskCode || '').trim()),
      (s) => s.employeeName || '',
      sortMode
    ).sort((a, b) => getShiftOperationalRank(a.shiftCode) - getShiftOperationalRank(b.shiftCode));

    return [
      ...jobdeskCols,
      {
        code: 'No Jobdesk',
        name: 'On-duty without Jobdesk',
        color: '#64748B',
        textColor: '#FFFFFF',
        items: noJobdeskItems,
      },
    ];
  }, [dayAssignments, jobdesks, isOffShift, sortMode, filterShift, filterJobdesk, searchQuery]);

  const shiftGroups: DashboardShiftGroup[] = useMemo(() => {
    const map = new Map<string, DashboardShiftGroup>();
    shifts.forEach((sh) => {
      const items = dayAssignments.filter((s) => s.shiftCode === sh.code);
      map.set(sh.code, {
        shift: sh,
        count: items.length,
        items,
        isOff: Boolean(sh.isOff || isOffShift(sh.code)),
      });
    });

    dayAssignments.forEach((s) => {
      if (!map.has(s.shiftCode)) {
        const off = isOffShift(s.shiftCode);
        map.set(s.shiftCode, {
          shift: {
            id: `sh_${s.shiftCode}`,
            code: s.shiftCode,
            name: s.shiftCode,
            startTime: off ? '-' : '08:00',
            endTime: off ? '-' : '16:00',
            endDayOffset: 0,
            color: off ? '#94A3B8' : '#0284C7',
            isOff: off,
            order: 99,
            note: '',
            status: 'active',
          },
          count: 1,
          items: [s],
          isOff: off,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      const ra = getDashboardShiftDistRank(a.shift.code);
      const rb = getDashboardShiftDistRank(b.shift.code);
      if (ra !== rb) return ra - rb;
      return a.shift.code.localeCompare(b.shift.code, undefined, { numeric: true, sensitivity: 'base' });
    });
  }, [shifts, dayAssignments, isOffShift]);

  const filteredRoster = useMemo(() => {
    const list = dayAssignments.filter((item) => {
      const isOff = isOffShift(item.shiftCode);
      if (filterShift !== 'all' && item.shiftCode !== filterShift) return false;
      if (filterJobdesk !== 'all' && (item.jobdeskCode || 'UNASSIGNED') !== filterJobdesk) return false;
      if (filterDutyStatus === 'working' && isOff) return false;
      if (filterDutyStatus === 'off' && !isOff) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          (item.employeeName || '').toLowerCase().includes(q) ||
          (item.employeeCode || '').toLowerCase().includes(q) ||
          (item.shiftCode || '').toLowerCase().includes(q) ||
          (item.jobdeskCode || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
    return sortByEmployeeOrder(list, (item) => item.employeeName || '', sortMode);
  }, [dayAssignments, filterShift, filterJobdesk, filterDutyStatus, searchQuery, isOffShift, sortMode]);

  const pendingApprovalsCount = useMemo(() => {
    if (serverSummary) {
      return serverSummary.pendingRequests + serverSummary.pendingLeaves;
    }
    const reqPending = (requests || []).filter((r) => r.status === 'Pending Approval').length;
    const lvPending = (leaves || []).filter((l) => l.status === 'Pending').length;
    return reqPending + lvPending;
  }, [serverSummary, requests, leaves]);

  const myTodayAssignment = useMemo(() => {
    if (!currentUser) return null;
    const emailL = (currentUser.email || '').trim().toLowerCase();
    const nameL = (currentUser.name || '').trim().toLowerCase();
    return (
      dayAssignments.find((s) => {
        const emp = empMap.get(s.employeeId) || empMap.get(s.employeeCode);
        return (
          (currentUser.employeeId && (s.employeeId === currentUser.employeeId || s.employeeCode === currentUser.employeeId)) ||
          (emailL && emp?.email?.trim().toLowerCase() === emailL) ||
          (nameL && s.employeeName.trim().toLowerCase() === nameL)
        );
      }) || null
    );
  }, [currentUser, dayAssignments, empMap]);

  const openKpiDetail = (title: string, items: DashboardRosterItem[]) => {
    setActiveModalTitle(title);
    setModalAssignments(items);
  };

  const handleDeleteFromModal = (item: DashboardRosterItem) => {
    setPendingDeleteItem(item);
  };

  const confirmDeleteFromModal = () => {
    if (!pendingDeleteItem) return;
    deleteSchedule(pendingDeleteItem.id);
    setModalAssignments((prev) => prev.filter((x) => x.id !== pendingDeleteItem.id));
    setPendingDeleteItem(null);
  };

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A] dark:text-[#F2F4F7] tracking-tight">
            Operations Dashboard
          </h1>
          <p className="text-xs text-slate-600 dark:text-gray-300 mt-1">
            Real-time monitoring of jobdesk allocation, shift attendance, and personnel operational status.
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/live-workspace')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFD416] hover:bg-[#E5BD00] text-[#202020] text-xs font-extrabold border border-[#E5BD00] shadow-gx transition-colors cursor-pointer"
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Live Workspace</span>
          </button>

          <div className="w-44 sm:w-48">
            <ModernDatePicker
              value={selectedDate}
              onChange={setSelectedDate}
              showQuickPresets={true}
            />
          </div>

          <div
            className="flex items-center p-1 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-white/5 text-xs"
            role="group"
            aria-label="Filter Hub Location"
          >
            {(['All', 'Badung', 'Denpasar'] as const).map((loc) => {
              const label = loc === 'All' ? 'All Hubs' : loc;
              const isActive = locationFilter === loc;
              return (
                <button
                  key={loc}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setLocationFilter(loc)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#0F172A] text-white shadow-xs dark:bg-white dark:text-[#0F172A]'
                      : 'text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Role-Aware Banner + Pending Approvals */}
      <DashboardAlertsBar
        isEmployeeOnly={isEmployeeOnly}
        canManage={canManage}
        myTodayAssignment={myTodayAssignment}
        myShiftHours={myTodayAssignment ? getShiftHours(myTodayAssignment.shiftCode) : '-'}
        pendingApprovalsCount={pendingApprovalsCount}
        onNavigate={(path) => navigate(path)}
      />

      {/* 5 KPI Cards Row */}
      <DashboardKpiRow
        kpis={kpis}
        selectedDate={selectedDate}
        locationFilter={locationFilter}
        onChangeLocation={setLocationFilter}
        onOpenDetail={openKpiDetail}
        activeEmployeesList={activeEmployeesList}
        dayAssignments={dayAssignments}
      />

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 lg:relative">
          <div className="flex flex-col gap-6 lg:absolute lg:inset-0">
            <DashboardWeeklyChart
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              locationFilter={locationFilter}
              schedules={schedules}
              employees={employees}
              empMap={empMap}
              shifts={shifts}
              jobdesks={jobdesks}
              requests={requests}
              leaves={leaves}
            />

            <DashboardDirectoryTable
              selectedDate={selectedDate}
              filteredRoster={filteredRoster}
              employees={employees}
              empMap={empMap}
              shifts={shifts}
              jobdesks={jobdesks}
              isOffShift={isOffShift}
              getShiftHours={getShiftHours}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              filterShift={filterShift}
              onFilterShiftChange={setFilterShift}
              filterJobdesk={filterJobdesk}
              onFilterJobdeskChange={setFilterJobdesk}
              filterDutyStatus={filterDutyStatus}
              onFilterDutyStatusChange={setFilterDutyStatus}
              sortMode={sortMode}
              onSortModeChange={setSortMode}
            />
          </div>
        </div>

        <div className="lg:col-span-4 space-y-6">
          <DashboardShiftDistribution
            shiftGroups={shiftGroups}
            totalAssignments={dayAssignments.length}
            activeFilterShift={filterShift}
            onToggleFilterShift={setFilterShift}
            onOpenModal={openKpiDetail}
          />
        </div>
      </div>

      {/* Jobdesk Allocation Today */}
      <DashboardJobdeskKanban
        columns={kanbanColumns}
        totalWorking={kpis.workingToday}
        employees={employees}
        empMap={empMap}
        onOpenJobdeskPage={() => navigate('/jobdesk')}
        onSelectCard={(item) => openKpiDetail(`Assignment Detail: ${item.employeeName}`, [item])}
      />

      {/* Detail Modal */}
      <DashboardDetailModal
        title={activeModalTitle}
        selectedDate={selectedDate}
        items={modalAssignments}
        empMap={empMap}
        canManage={canManage}
        onClose={() => setActiveModalTitle(null)}
        onDeleteItem={handleDeleteFromModal}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteItem)}
        title="Delete Schedule"
        message={
          pendingDeleteItem
            ? `Delete schedule for ${pendingDeleteItem.employeeName} (${pendingDeleteItem.shiftCode}) on ${selectedDate}?`
            : ''
        }
        confirmLabel="Delete"
        onConfirm={confirmDeleteFromModal}
        onCancel={() => setPendingDeleteItem(null)}
      />
    </div>
  );
};
