import React, { useState, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';
import { EmployeeItem, WorkLocation } from '../types';
import { sortByEmployeeOrder, EmployeeSortMode } from '../utils/employeeSort';
import { getTodayIso } from '../utils/dateUtils';
import { AVATAR_PALETTE, getEmployeeAvatarColor, getAvatarInitials, pickUnusedAvatarColor } from '../utils/avatarColors';
import {
  Users,
  Search,
  Plus,
  Edit2,
  Building,
  Mail,
  Calendar,
  Layers,
  PowerOff,
  UserCheck,
  Download,
  Upload,
  ShieldAlert,
  MapPin,
  CheckCircle2,
  FileText,
  Trash2
} from 'lucide-react';

const EMPLOYEE_LEVEL_OPTIONS = [
  'Head',
  'SPV',
  'Senior',
  'Intermediate',
  'Junior',
  'Training',
  'Internship'
] as const;

const EMPLOYEE_RELIGION_OPTIONS = [
  'Islam',
  'Kristen Protestan',
  'Katolik',
  'Hindu',
  'Buddha',
  'Konghucu',
  'Lainnya'
] as const;

const RELIGION_DISPLAY_LABELS: Record<string, string> = {
  Islam: 'Islam',
  'Kristen Protestan': 'Protestant Christian',
  Katolik: 'Catholic',
  Hindu: 'Hindu',
  Buddha: 'Buddhist',
  Konghucu: 'Confucian',
  Lainnya: 'Other'
};

const formatReligionLabel = (rel?: string) => {
  const trimmed = rel?.trim();
  if (!trimmed) return '';
  return RELIGION_DISPLAY_LABELS[trimmed] || trimmed;
};

export const EmployeeManagement: React.FC = () => {
  const { employees, teams, currentUser, addEmployee, updateEmployee, deleteEmployee, users, addUser, updateUser } = useAuth();
  const { showToast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [teamFilter, setTeamFilter] = useState('All');
  const [locationFilter, setLocationFilter] = useState<'All' | WorkLocation>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'active' | 'inactive'>('All');
  const [sortMode, setSortMode] = useState<EmployeeSortMode>('default');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedEmpForDelete, setSelectedEmpForDelete] = useState<EmployeeItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form Fields (PRD 7.1)
  const [formEmployeeNo, setFormEmployeeNo] = useState('');
  const [formName, setFormName] = useState('');
  const [formNickname, setFormNickname] = useState('');
  const [formGender, setFormGender] = useState<'male' | 'female'>('male');
  const [formReligion, setFormReligion] = useState<string>('');
  const [formLevel, setFormLevel] = useState<string>('Junior');
  const [formEmail, setFormEmail] = useState('');
  const [formTeamId, setFormTeamId] = useState('team_core');
  const [formLocation, setFormLocation] = useState<WorkLocation>('Badung');
  const [formRole, setFormRole] = useState<'Admin' | 'SPV' | 'Employee'>('Employee');
  const [formStatus, setFormStatus] = useState<'active' | 'inactive'>('active');
  const [formJoinDate, setFormJoinDate] = useState(() => getTodayIso());
  const [formAvatarColor, setFormAvatarColor] = useState<string>(AVATAR_PALETTE[0]);

  // Permission: PRD 2.4 & 7.1 (Only Admin can mutate; SPV can view if authorized)
  const isAdmin = currentUser?.role === 'Admin';
  const canView = currentUser?.role === 'Admin' || currentUser?.role === 'SPV';

  const filteredEmployees = useMemo(() => {
    const filtered = employees.filter((e) => {
      const matchSearch =
        (e.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (e.nickname || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (e.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (e.employeeNo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (e.level || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (e.religion || '').toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = statusFilter === 'All' || e.status === statusFilter;
      return matchSearch && matchStatus;
    });
    return sortByEmployeeOrder(filtered, (e) => e.name, sortMode);
  }, [employees, searchTerm, statusFilter, sortMode]);

  const handleOpenAdd = () => {
    if (!isAdmin) {
      showToast('Access denied: Only Admins can add employees.', 'error');
      return;
    }
    setEditingId(null);
    setFormEmployeeNo(`CTSO-${String(employees.length + 101).padStart(4, '0')}`);
    setFormName('');
    setFormNickname('');
    setFormGender('male');
    setFormReligion('');
    setFormLevel('Junior');
    setFormEmail('');
    setFormTeamId(teams[0]?.id || 'team_core');
    setFormLocation('Badung');
    setFormRole('Employee');
    setFormStatus('active');
    setFormJoinDate(getTodayIso());
    setFormAvatarColor(pickUnusedAvatarColor(employees));
    setIsModalOpen(true);
  };

  const handleOpenEdit = (emp: EmployeeItem) => {
    if (!isAdmin) {
      showToast('Access denied: Only Admins can edit employee master data.', 'warning');
      return;
    }
    setEditingId(emp.id);
    setFormEmployeeNo(emp.employeeNo);
    setFormName(emp.name);
    setFormNickname(emp.nickname || '');
    setFormGender(emp.gender === 'female' ? 'female' : 'male');
    setFormReligion(emp.religion || '');
    const normalizedLevel = (emp.level || '').trim().toLowerCase() === 'intership' ? 'Internship' : emp.level;
    const validLevel = EMPLOYEE_LEVEL_OPTIONS.includes(normalizedLevel as any) ? normalizedLevel : 'Junior';
    setFormLevel(validLevel);
    setFormEmail(emp.email);
    setFormTeamId(emp.teamId);
    setFormLocation(emp.defaultLocation);
    setFormRole(emp.role || 'Employee');
    setFormStatus(emp.status);
    setFormJoinDate(emp.joinDate);
    setFormAvatarColor(
      emp.avatarColor ||
        getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees).bg
    );
    setIsModalOpen(true);
  };

  const handleToggleStatus = (emp: EmployeeItem) => {
    if (!isAdmin) {
      showToast('Access denied: Only Admins can change employee active status.', 'error');
      return;
    }
    const newStatus = emp.status === 'active' ? 'inactive' : 'active';
    const actionLabel = newStatus === 'active' ? 'reactivate' : 'deactivate';

    if (window.confirm(`Are you sure you want to ${actionLabel} ${emp.name}? Inactive employees cannot be assigned new rosters, while historical records remain preserved.`)) {
      updateEmployee(emp.id, { status: newStatus });
      showToast(`Status for ${emp.name} updated to ${newStatus}.`, 'success');
    }
  };

  const handleConfirmDelete = () => {
    if (!selectedEmpForDelete) return;
    const res = deleteEmployee(selectedEmpForDelete.id);
    if (res.success) {
      showToast(`Employee ${selectedEmpForDelete.name} and linked user account deleted.`, 'success');
    } else {
      showToast(res.error || 'Failed to delete employee.', 'error');
    }
    setIsDeleteModalOpen(false);
    setSelectedEmpForDelete(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    const cleanName = formName.trim();
    const cleanNameLower = cleanName.toLowerCase();
    const cleanEmail = formEmail.trim().toLowerCase();
    const cleanEmpNo = formEmployeeNo.trim();

    if (!cleanName || !cleanEmail) {
      showToast('Full name and email are required.', 'error');
      return;
    }

    const editingEmp = editingId ? employees.find((emp) => emp.id === editingId) : null;

    // Duplicate Employee ID check
    if (
      employees.some(
        (emp) => emp.id !== editingId && (emp.employeeNo || '').trim().toLowerCase() === cleanEmpNo.toLowerCase()
      )
    ) {
      showToast('Employee ID is already used by another employee.', 'error');
      return;
    }

    // Duplicate Name check across employees and user accounts
    const dupEmpName = employees.some(
      (emp) => emp.id !== editingId && (emp.name || '').trim().toLowerCase() === cleanNameLower
    );
    const dupUserName = users.some(
      (u) =>
        u.employeeId !== editingId &&
        (!editingEmp || (u.email || '').trim().toLowerCase() !== (editingEmp.email || '').trim().toLowerCase()) &&
        (u.name || '').trim().toLowerCase() === cleanNameLower
    );
    if (dupEmpName || dupUserName) {
      showToast('Employee name is already registered. Duplicate names are not allowed.', 'error');
      return;
    }

    // Duplicate Email check across employees and user accounts
    const dupEmpEmail = employees.some(
      (emp) => emp.id !== editingId && (emp.email || '').trim().toLowerCase() === cleanEmail
    );
    const dupUserEmail = users.some(
      (u) =>
        u.employeeId !== editingId &&
        (!editingEmp || (u.email || '').trim().toLowerCase() !== (editingEmp.email || '').trim().toLowerCase()) &&
        (u.email || '').trim().toLowerCase() === cleanEmail
    );
    if (dupEmpEmail || dupUserEmail) {
      showToast('Email is already registered. Duplicate emails are not allowed.', 'error');
      return;
    }

    const cleanNickname = formNickname.trim();

    if (editingId) {
      updateEmployee(editingId, {
        employeeNo: cleanEmpNo,
        name: cleanName,
        nickname: cleanNickname,
        gender: formGender,
        religion: formReligion,
        level: formLevel,
        email: cleanEmail,
        defaultLocation: formLocation,
        role: formRole,
        status: formStatus,
        joinDate: formJoinDate,
        avatarColor: formAvatarColor
      });

      // Synchronize role and profile with linked user account
      const linkedUser = users.find(
        (u) =>
          u.employeeId === editingId ||
          (editingEmp && (u.email || '').toLowerCase() === (editingEmp.email || '').toLowerCase())
      );
      if (linkedUser) {
        updateUser(linkedUser.id, {
          name: cleanName,
          email: cleanEmail,
          userId: cleanEmpNo,
          role: formRole,
          status: formStatus
        });
      }

      showToast(`Employee ${cleanName} updated (Role: ${formRole}).`, 'success');
    } else {
      const newEmpId = `emp_${Date.now()}`;
      addEmployee({
        id: newEmpId,
        employeeNo: cleanEmpNo,
        name: cleanName,
        nickname: cleanNickname,
        gender: formGender,
        religion: formReligion,
        level: formLevel,
        email: cleanEmail,
        defaultLocation: formLocation,
        status: formStatus,
        role: formRole,
        joinDate: formJoinDate,
        avatarText: formName.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase(),
        avatarColor: formAvatarColor
      });

      // Auto-create & synchronize user account (8+ chars to satisfy backend password policy)
      if (!users.some((u) => u.email.toLowerCase() === formEmail.toLowerCase())) {
        addUser({
          employeeId: newEmpId,
          name: formName,
          email: formEmail,
          userId: formEmployeeNo,
          role: formRole,
          status: formStatus,
          password: 'admin123'
        });
      }

      showToast(`New employee ${formName} added and synced to User Accounts.`, 'success');
    }
    setIsModalOpen(false);
  };

  // Export Employee List to CSV (PRD 12.3)
  const handleExport = () => {
    const headers = ['Employee ID', 'Full Name', 'Nickname', 'Level', 'Email', 'Status', 'Join Date'];
    const rows = filteredEmployees.map((e) => [
      e.employeeNo,
      `"${e.name}"`,
      `"${e.nickname || ''}"`,
      `"${e.level}"`,
      e.email,
      e.status,
      e.joinDate
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CTSO_Employee_Master_${getTodayIso()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Employee master data exported.', 'success');
  };

  if (!canView) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center max-w-lg mx-auto space-y-3">
        <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-800">Restricted Access (Permission Required)</h2>
        <p className="text-xs text-slate-500 leading-relaxed">
          Your account currently has the <strong>{currentUser?.role}</strong> role. The Employee Management module can only be accessed by an Admin or an authorized Supervisor.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
              Employees
            </h1>
          </div>
          <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
            Master database of CTSO technical staff across Badung and Denpasar hubs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={handleExport}
              className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181A] hover:bg-slate-50 dark:hover:bg-white/5 text-xs font-bold text-[#111111] dark:text-white flex items-center gap-1.5 transition-colors shadow-2xs"
            >
              <Download className="w-3.5 h-3.5 text-[#647084]" />
              <span>Export CSV</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="px-3.5 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Employee</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-[#18181A] p-3.5 rounded-2xl border border-slate-200/90 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search ID, name, level..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD5E1] dark:border-white/10 bg-[#E7F0FE]/50 dark:bg-white/5 text-xs text-[#111111] dark:text-white placeholder-[#647084] dark:placeholder-gray-400 w-48 sm:w-64 focus:bg-white dark:focus:bg-[#18181A] focus:outline-none focus:border-[#F9C900] focus:ring-2 focus:ring-[#F9C900]/20"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A] focus:outline-none"
          >
            <option value="All">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>

          {/* Sort Mode */}
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as EmployeeSortMode)}
            aria-label="Employee sort order"
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A] focus:outline-none"
          >
            <option value="default">Default Order (CTSO)</option>
            <option value="az">Alphabetical (A → Z)</option>
            <option value="za">Alphabetical (Z → A)</option>
          </select>
        </div>

        <div className="text-xs text-slate-500 dark:text-gray-400">
          Showing <strong className="text-slate-800 dark:text-white">{filteredEmployees.length}</strong> employees
        </div>
      </div>

      {/* Employee Table */}
      <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400 font-bold uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-4">Employee ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Nickname</th>
                <th className="py-3 px-4">Gender</th>
                <th className="py-3 px-4">Religion</th>
                <th className="py-3 px-4">Level</th>
                <th className="py-3 px-4">Account Role</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4 text-center">Status</th>
                {isAdmin && <th className="py-3 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 10 : 9} className="py-8 text-center text-slate-400 dark:text-gray-500">
                    No employees match the current filters.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-gray-200">
                      {emp.employeeNo}
                    </td>
                    <td className="py-3 px-4">
                      {(() => {
                        const av = getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees);
                        return (
                          <div className="flex items-center gap-2.5">
                            <span
                              style={{ backgroundColor: av.bg, color: av.text }}
                              className="w-8 h-8 rounded-xl font-black text-[11px] flex items-center justify-center shrink-0 shadow-2xs"
                            >
                              {getAvatarInitials(emp.name, 'EM')}
                            </span>
                            <div className="font-bold text-slate-900 dark:text-white">{emp.name}</div>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-gray-300 font-medium">
                      {emp.nickname?.trim() || <span className="text-slate-400 dark:text-gray-600">-</span>}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          emp.gender === 'female'
                            ? 'bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300'
                            : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        {emp.gender === 'female' ? 'Female' : 'Male'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-gray-300 font-medium">
                      {formatReligionLabel(emp.religion) || <span className="text-slate-400 dark:text-gray-600">-</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-gray-300 font-medium">
                      {emp.level || 'Junior'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          (emp.role || 'Employee') === 'Admin'
                            ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                            : (emp.role || 'Employee') === 'SPV'
                            ? 'bg-blue-100 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300'
                            : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-gray-300'
                        }`}
                      >
                        {emp.role || 'Employee'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-gray-400 text-[11px] font-mono">
                      <div>{emp.email}</div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          emp.status === 'active'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                            : 'bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-gray-400'
                        }`}
                      >
                        {emp.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(emp)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg transition-colors"
                            title="Edit data"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(emp)}
                            className={`p-1.5 rounded-lg transition-colors ${
                              emp.status === 'active'
                                ? 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                                : 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                            }`}
                            title={emp.status === 'active' ? 'Set Inactive' : 'Set Active'}
                          >
                            <PowerOff className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEmpForDelete(emp);
                              setIsDeleteModalOpen(true);
                            }}
                            className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                            title="Delete Employee"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Edit Employee Data' : 'Add New Employee'}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Employee ID</label>
              <input
                type="text"
                value={formEmployeeNo}
                onChange={(e) => setFormEmployeeNo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-900 dark:text-white text-xs font-mono font-bold focus:outline-none focus:border-[#F9C900]"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Full Name</label>
              <input
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. I Putu Wijaya"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#F9C900]"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Nickname</label>
              <input
                type="text"
                value={formNickname}
                onChange={(e) => setFormNickname(e.target.value)}
                placeholder="e.g. Putu"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#F9C900]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Gender</label>
              <select
                value={formGender}
                onChange={(e) => setFormGender(e.target.value as 'male' | 'female')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181A] text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#F9C900]"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Religion</label>
              <select
                value={formReligion}
                onChange={(e) => setFormReligion(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181A] text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#F9C900]"
              >
                <option value="">-- Select Religion --</option>
                {EMPLOYEE_RELIGION_OPTIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {formatReligionLabel(rel)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Level</label>
              <select
                value={formLevel}
                onChange={(e) => setFormLevel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181A] text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#F9C900]"
                required
              >
                {EMPLOYEE_LEVEL_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Work Email</label>
            <input
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="name@ctso.internal"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#F9C900]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Account Role</label>
              <select
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181A] text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#F9C900]"
              >
                <option value="Employee">Employee</option>
                <option value="SPV">SPV (Operations Supervisor)</option>
                <option value="Admin">Admin (Full Administrative Access)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Employee Status</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#18181A] text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#F9C900]"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-white/10">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-slate-700 dark:text-gray-300">
                Profile Color (Fixed)
              </label>
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: formAvatarColor, color: '#FFFFFF' }}
                  className="w-6 h-6 rounded-full text-[9px] font-black flex items-center justify-center shadow-2xs"
                >
                  {getAvatarInitials(formName, 'EM')}
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                  {formAvatarColor}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-8 sm:grid-cols-12 gap-1.5">
              {AVATAR_PALETTE.map((hex) => {
                const selected = formAvatarColor.toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select profile color ${hex}`}
                    onClick={() => setFormAvatarColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                      selected
                        ? 'ring-2 ring-offset-2 ring-[#111111] dark:ring-white dark:ring-offset-[#18181A] scale-110'
                        : 'hover:scale-105 opacity-90 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
            >Cancel</button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold shadow-sm"
            >
              Save Data
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        title="Confirm Delete Employee"
        size="sm"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600 dark:text-gray-400">
            Are you sure you want to delete employee <strong>{selectedEmpForDelete?.name}</strong> ({selectedEmpForDelete?.employeeNo})?
            Their linked account in <strong>User &amp; Role Accounts</strong> and shift schedules will also be removed.
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsDeleteModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 cursor-pointer"
            >Cancel</button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              Delete Employee
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};
