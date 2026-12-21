import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/common/Modal';
import { User, UserRole, UserStatus, EmployeeItem } from '../types';
import { apiClient } from '../api/client';
import { getTodayIso } from '../utils/dateUtils';
import { getEmployeeAvatarColor, getAvatarInitials } from '../utils/avatarColors';
import {
  UserCog,
  Plus,
  Edit2,
  KeyRound,
  ShieldCheck,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  Mail,
  User as UserIcon,
  Trash2,
  UserPlus,
  Link as LinkIcon,
  RefreshCw
} from 'lucide-react';

function formatRealTimeLastLogin(raw?: string, nowMs?: number): { primary: string; relative?: string } {
  if (!raw || raw === 'Belum pernah login') {
    return { primary: 'Belum pernah login' };
  }
  const parsed = new Date(raw);
  if (isNaN(parsed.getTime())) {
    return { primary: raw };
  }
  const now = nowMs ?? Date.now();
  const diffSec = Math.max(0, Math.floor((now - parsed.getTime()) / 1000));

  let relative = '';
  if (diffSec < 60) {
    relative = 'Baru saja';
  } else if (diffSec < 3600) {
    relative = `${Math.floor(diffSec / 60)} mnt lalu`;
  } else if (diffSec < 86400) {
    relative = `${Math.floor(diffSec / 3600)} jam lalu`;
  } else {
    relative = `${Math.floor(diffSec / 86400)} hari lalu`;
  }

  const formatted = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Makassar'
  }).format(parsed);

  return { primary: `${formatted} WITA`, relative };
}

export const UserManagement: React.FC<{ headerTabs?: React.ReactNode }> = ({ headerTabs }) => {
  const { users: accounts, addUser, updateUser, deleteUser, employees, addEmployee, updateEmployee, currentUser, refreshFromServer } = useAuth();
  const { showToast } = useToast();
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [isSyncingWorkspace, setIsSyncingWorkspace] = useState(false);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [liveLoginMap, setLiveLoginMap] = useState<Record<string, string>>({});

  useEffect(() => {
    apiClient
      .get<{ enabled: boolean } | null>('/auth/sso/config', null)
      .then((cfg) => {
        if (cfg?.enabled) setSsoEnabled(true);
      })
      .catch(() => {});
  }, []);

  // Real-time refresh of relative time and backend last_login timestamps
  useEffect(() => {
    let active = true;
    const fetchLiveLogins = async () => {
      try {
        const res = await apiClient.get<any[]>('/auth/users', []);
        if (active && Array.isArray(res) && res.length > 0) {
          const map: Record<string, string> = {};
          res.forEach((u) => {
            if (u.email && u.lastLogin) {
              map[String(u.email).toLowerCase()] = u.lastLogin;
            }
          });
          setLiveLoginMap(map);
        }
      } catch {
        // Offline fallback
      }
    };

    fetchLiveLogins();
    const timer = setInterval(() => {
      setNowMs(Date.now());
      fetchLiveLogins();
    }, 30000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<User | null>(null);

  // Form State
  const [createMode, setCreateMode] = useState<'direct' | 'link'>('direct');
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formUserId, setFormUserId] = useState('');
  const [formPassword, setFormPassword] = useState('admin123');
  const [formRole, setFormRole] = useState<'Admin' | 'SPV' | 'Employee'>('Employee');
  const [formStatus, setFormStatus] = useState<UserStatus>('active');
  const [formEmployeeId, setFormEmployeeId] = useState('');
  const [autoCreateEmployee, setAutoCreateEmployee] = useState(true);

  // Edit Account Form State
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editUserId, setEditUserId] = useState('');
  const [editRole, setEditRole] = useState<'Admin' | 'SPV' | 'Employee'>('Employee');
  const [editStatus, setEditStatus] = useState<UserStatus>('active');

  // Reset password form state
  const [newPassword, setNewPassword] = useState('ctsogx123');

  const isAdmin = currentUser?.role === 'Admin';

  const findLinkedEmployee = (acc: User): EmployeeItem | undefined => {
    const accEmpId = (acc.employeeId || '').trim().toLowerCase();
    const accUserId = (acc.userId || '').trim().toLowerCase();
    const accEmail = (acc.email || '').trim().toLowerCase();
    const accName = (acc.name || '').trim().toLowerCase();

    return employees.find(
      (e) =>
        (accEmpId && (e.id.toLowerCase() === accEmpId || (e.employeeNo || '').trim().toLowerCase() === accEmpId)) ||
        (accUserId && (e.employeeNo || '').trim().toLowerCase() === accUserId) ||
        (e.email && accEmail && e.email.trim().toLowerCase() === accEmail) ||
        (e.name && accName && e.name.trim().toLowerCase() === accName)
    );
  };

  const getDisplayEmployeeId = (acc: User): string => {
    const linked = findLinkedEmployee(acc);
    return linked?.employeeNo || acc.userId || acc.employeeId || '-';
  };

  const getNextEmployeeId = (): string => {
    return `CTSO-${String(employees.length + 101).padStart(4, '0')}`;
  };

  const pendingAccounts = accounts.filter((a) => a.status === 'pending');

  const filteredAccounts = accounts
    .filter((a) => {
      if (roleFilter !== 'All' && a.role !== roleFilter) return false;
      if (statusFilter !== 'All' && (a.status || 'active') !== statusFilter) return false;
      const q = searchTerm.trim().toLowerCase();
      if (q) {
        const linked = findLinkedEmployee(a);
        const displayEmpId = linked?.employeeNo || a.userId || a.employeeId || '';
        return (
          (a.name || '').toLowerCase().includes(q) ||
          (a.email || '').toLowerCase().includes(q) ||
          displayEmpId.toLowerCase().includes(q) ||
          (a.userId || '').toLowerCase().includes(q) ||
          (a.employeeId || '').toLowerCase().includes(q) ||
          (linked?.nickname || '').toLowerCase().includes(q) ||
          (a.role || '').toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => {
      const aPending = a.status === 'pending' ? 0 : 1;
      const bPending = b.status === 'pending' ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return (a.name || '').localeCompare(b.name || '', 'id', { sensitivity: 'base' });
    });

  const [selectedPendingUserIds, setSelectedPendingUserIds] = useState<string[]>([]);
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  const filteredPendingIds = filteredAccounts
    .filter((a) => a.status === 'pending')
    .map((a) => a.id);
  const activeSelectedPendingIds = selectedPendingUserIds.filter((id) =>
    filteredPendingIds.includes(id)
  );

  const togglePendingUserSelect = (id: string) => {
    setSelectedPendingUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleAllPendingUsers = () => {
    const allSelected =
      filteredPendingIds.length > 0 &&
      filteredPendingIds.every((id) => activeSelectedPendingIds.includes(id));
    setSelectedPendingUserIds(allSelected ? [] : filteredPendingIds);
  };

  const handleBulkApproveAccounts = async () => {
    if (!isAdmin || activeSelectedPendingIds.length === 0 || isBulkApproving) return;
    setIsBulkApproving(true);
    let approved = 0;
    try {
      for (const id of activeSelectedPendingIds) {
        const res = await updateUser(id, { status: 'active' });
        if (res.success) approved++;
      }
      setSelectedPendingUserIds([]);
      if (approved > 0) {
        showToast(`${approved} akun berhasil di-ACC dan sekarang dapat login.`, 'success');
      }
    } finally {
      setIsBulkApproving(false);
    }
  };

  const handleApproveAccount = async (acc: User) => {
    if (!isAdmin) return;
    await updateUser(acc.id, { status: 'active' });
    showToast(`Akun ${acc.name} berhasil di-ACC dan sekarang dapat login.`, 'success');
  };

  const handleOpenAdd = () => {
    if (!isAdmin) {
      showToast('Akses ditolak: Hanya Admin yang dapat mengelola akun pengguna.', 'error');
      return;
    }
    setFormName('');
    setFormEmail('');
    setFormUserId(getNextEmployeeId());
    setFormPassword('admin123');
    setFormRole('Employee');
    setFormStatus('active');
    setCreateMode(employees.length > 0 ? 'direct' : 'direct');
    setFormEmployeeId(employees[0]?.id || '');
    setAutoCreateEmployee(true);
    setIsModalOpen(true);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();

    if (createMode === 'direct') {
      if (!formName.trim() || !formEmail.trim()) {
        showToast('Nama dan Email wajib diisi.', 'error');
        return;
      }

      const cleanEmail = formEmail.trim().toLowerCase();
      const cleanNameLower = formName.trim().toLowerCase();
      if (
        accounts.some((a) => (a.email || '').trim().toLowerCase() === cleanEmail) ||
        employees.some((emp) => (emp.email || '').trim().toLowerCase() === cleanEmail)
      ) {
        showToast('Email sudah terdaftar. Tidak boleh menggunakan email yang sama.', 'error');
        return;
      }

      if (
        accounts.some((a) => (a.name || '').trim().toLowerCase() === cleanNameLower) ||
        employees.some((emp) => (emp.name || '').trim().toLowerCase() === cleanNameLower)
      ) {
        showToast('Nama employee sudah terdaftar. Tidak boleh menggunakan nama yang sama.', 'error');
        return;
      }

      let empId: string | undefined = undefined;
      const initials = formName
        .trim()
        .split(' ')
        .map((w) => w[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();

      const resolvedEmployeeNo = formUserId.trim() || getNextEmployeeId();

      if (autoCreateEmployee) {
        empId = `emp_${Date.now()}`;
        const newEmp: EmployeeItem = {
          id: empId,
          employeeNo: resolvedEmployeeNo,
          name: formName.trim(),
          level: formRole === 'Admin' ? 'Head' : formRole === 'SPV' ? 'SPV' : 'Junior',
          email: cleanEmail,
          defaultLocation: 'Badung',
          defaultJobdesk: undefined,
          status: formStatus === 'active' ? 'active' : 'inactive',
          role: formRole,
          joinDate: getTodayIso(),
          avatarText: initials
        };
        addEmployee(newEmp);
      }

      if (formPassword && formPassword.length < 8) {
        showToast('Kata sandi awal minimal 8 karakter.', 'error');
        return;
      }

      addUser({
        name: formName.trim(),
        email: cleanEmail,
        userId: resolvedEmployeeNo,
        role: formRole,
        status: formStatus,
        password: formPassword || 'admin123',
        employeeId: empId
      });

      showToast(`Akun pengguna ${formName} berhasil dibuat dengan role ${formRole}!`, 'success');
      setIsModalOpen(false);
    } else {
      // Link to existing employee
      const emp = employees.find((e) => e.id === formEmployeeId);
      if (!emp) {
        showToast('Silakan pilih data karyawan yang valid.', 'error');
        return;
      }

      if (accounts.some((a) => a.email.toLowerCase() === emp.email.toLowerCase())) {
        showToast('Email sudah terdaftar. Karyawan ini telah memiliki akun pengguna.', 'error');
        return;
      }

      if (formPassword && formPassword.length < 8) {
        showToast('Kata sandi awal minimal 8 karakter.', 'error');
        return;
      }

      addUser({
        name: emp.name,
        email: emp.email,
        userId: emp.employeeNo,
        role: formRole,
        status: formStatus,
        password: formPassword || 'admin123',
        employeeId: emp.id,
        department: emp.teamName
      });

      showToast(`Akun untuk karyawan ${emp.name} berhasil dibuat!`, 'success');
      setIsModalOpen(false);
    }
  };

  const handleOpenEditAccount = (acc: User) => {
    setSelectedAccount(acc);
    setEditName(acc.name);
    setEditEmail(acc.email);
    setEditUserId(getDisplayEmployeeId(acc));
    setEditRole(acc.role);
    setEditStatus(acc.status);
    setIsEditModalOpen(true);
  };

  const handleSaveEditAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccount) return;

    if (!editName.trim() || !editEmail.trim()) {
      showToast('Nama dan Email wajib diisi.', 'error');
      return;
    }

    const cleanEmail = editEmail.trim().toLowerCase();
    const cleanNameLower = editName.trim().toLowerCase();
    const prevEmailLower = (selectedAccount.email || '').trim().toLowerCase();

    if (
      accounts.some((a) => a.id !== selectedAccount.id && (a.email || '').trim().toLowerCase() === cleanEmail) ||
      employees.some(
        (emp) =>
          emp.id !== selectedAccount.employeeId &&
          (emp.email || '').trim().toLowerCase() !== prevEmailLower &&
          (emp.email || '').trim().toLowerCase() === cleanEmail
      )
    ) {
      showToast('Email sudah digunakan oleh akun atau employee lain.', 'error');
      return;
    }

    if (
      accounts.some((a) => a.id !== selectedAccount.id && (a.name || '').trim().toLowerCase() === cleanNameLower) ||
      employees.some(
        (emp) =>
          emp.id !== selectedAccount.employeeId &&
          (emp.email || '').trim().toLowerCase() !== prevEmailLower &&
          (emp.name || '').trim().toLowerCase() === cleanNameLower
      )
    ) {
      showToast('Nama employee sudah digunakan oleh akun atau employee lain.', 'error');
      return;
    }

    const linkedEmp = findLinkedEmployee(selectedAccount);
    const finalEmployeeId = editUserId.trim() || linkedEmp?.employeeNo || selectedAccount.userId;

    updateUser(selectedAccount.id, {
      name: editName.trim(),
      email: cleanEmail,
      userId: finalEmployeeId,
      employeeId: linkedEmp?.id || selectedAccount.employeeId,
      role: editRole,
      status: editStatus
    });

    showToast(`Role dan data akun ${editName} berhasil diperbarui (Role: ${editRole}).`, 'success');
    setIsEditModalOpen(false);
  };

  const handleResetPassword = async () => {
    if (!selectedAccount) return;
    if (!newPassword || newPassword.length < 8) {
      showToast('Kata sandi baru minimal 8 karakter.', 'error');
      return;
    }
    const result = await updateUser(selectedAccount.id, { password: newPassword });
    if (!result.success) {
      showToast(result.error || 'Gagal mereset password di server.', 'error');
      return;
    }
    showToast(`Password akun ${selectedAccount.name} berhasil direset.`, 'success');
    setIsResetModalOpen(false);
  };

  const handleSyncEmployees = async () => {
    const serverUsers = await apiClient.get<any[]>('/auth/users', []);
    const serverEmails = new Set(
      (Array.isArray(serverUsers) ? serverUsers : [])
        .map((u) => (u.email || '').trim().toLowerCase())
        .filter(Boolean)
    );

    let syncedCount = 0;
    for (const emp of employees) {
      const empEmailLower = (emp.email || '').trim().toLowerCase();
      const match = accounts.find(
        (a) =>
          (a.employeeId && a.employeeId === emp.id) ||
          (empEmailLower && (a.email || '').toLowerCase() === empEmailLower) ||
          a.userId === emp.employeeNo
      );
      const missingOnServer = empEmailLower && serverUsers.length > 0 && !serverEmails.has(empEmailLower);

      if (!match || missingOnServer) {
        addUser({
          id: match?.id,
          employeeId: emp.id,
          name: emp.name,
          email: emp.email,
          userId: emp.employeeNo,
          role: emp.role || 'Employee',
          status: emp.status || 'active',
          password: 'ctsogx123',
          department: emp.teamName
        });
        syncedCount++;
      } else if (!match.employeeId || match.userId !== emp.employeeNo) {
        await updateUser(match.id, { employeeId: emp.id, userId: emp.employeeNo });
        syncedCount++;
      }
    }
    if (syncedCount > 0) {
      showToast(`Berhasil menyinkronkan ${syncedCount} akun dengan karyawan (password default: ctsogx123).`, 'success');
    } else {
      showToast('Seluruh data akun pengguna dan karyawan sudah sinkron.', 'info');
    }
  };

  const handleSyncWorkspace = async () => {
    if (!isAdmin || isSyncingWorkspace) return;
    setIsSyncingWorkspace(true);
    try {
      const res = await apiClient.post<{
        total?: number;
        created?: number;
        updated?: number;
        deactivated?: number;
      }>('/auth/sso/sync-identities', {});
      if (!res.success) {
        showToast(res.error || 'Gagal menyinkronkan identitas dari CTSO WorkSpace.', 'error');
        return;
      }
      await refreshFromServer();
      const c = res.data?.created || 0;
      const u = res.data?.updated || 0;
      const d = res.data?.deactivated || 0;
      showToast(
        `Sync WorkSpace selesai: ${c} dibuat, ${u} diperbarui, ${d} dinonaktifkan.`,
        'success'
      );
    } finally {
      setIsSyncingWorkspace(false);
    }
  };

  const handleDeleteAccount = () => {
    if (!selectedAccount) return;
    if (currentUser && selectedAccount.id === currentUser.id) {
      showToast('Akun yang sedang aktif login tidak dapat dihapus.', 'error');
      setIsDeleteModalOpen(false);
      return;
    }
    const ok = deleteUser(selectedAccount.id);
    if (ok) {
      showToast(`Akun ${selectedAccount.name} dan data karyawan terkait berhasil dihapus.`, 'success');
    } else {
      showToast('Akun yang sedang aktif login tidak dapat dihapus.', 'error');
    }
    setIsDeleteModalOpen(false);
  };

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
              User Accounts
            </h1>
          </div>
          <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
            Kelola akun login sistem, perizinan hak akses (Admin, SPV, Employee), dan kredensial kata sandi.
          </p>
          {headerTabs}
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {ssoEnabled && (
              <button
                type="button"
                onClick={handleSyncWorkspace}
                disabled={isSyncingWorkspace}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/5 text-slate-700 dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
                title="Tarik data Orang & Akun terbaru dari CTSO WorkSpace"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-slate-500 dark:text-gray-400 ${isSyncingWorkspace ? 'animate-spin' : ''}`} />
                <span>{isSyncingWorkspace ? 'Menyinkronkan...' : 'Sync WorkSpace'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSyncEmployees}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/5 text-slate-700 dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
              title="Sinkronisasikan seluruh data karyawan ke akun pengguna"
            >
              <LinkIcon className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" />
              <span>Sinkronkan Karyawan</span>
            </button>
            <button
              type="button"
              onClick={handleOpenAdd}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#111111]" />
              <span>Buat Akun Baru</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter Strip */}
      <div className="bg-white dark:bg-[#18181A] p-3.5 rounded-2xl border border-slate-200/90 dark:border-white/10 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="flex-1 sm:flex-none min-w-[125px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A] focus:outline-none"
          >
            <option value="All">Semua Role</option>
            <option value="Admin">Admin</option>
            <option value="SPV">SPV</option>
            <option value="Employee">Employee</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 sm:flex-none min-w-[125px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A] focus:outline-none"
          >
            <option value="All">Semua Status</option>
            <option value="pending">
              Pending{pendingAccounts.length > 0 ? ` (${pendingAccounts.length})` : ''}
            </option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              name="user_accounts_search"
              autoComplete="off"
              placeholder="Cari user, email, atau Employee ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-[#E7F0FE]/50 dark:bg-white/5 text-xs text-[#111111] dark:text-white placeholder-[#647084] dark:placeholder-gray-400 w-full focus:outline-none focus:border-[#F9C900]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white text-xs font-bold px-1 cursor-pointer"
                title="Hapus pencarian"
                aria-label="Hapus pencarian"
              >
                &times;
              </button>
            )}
          </div>
        </div>

        <div className="text-xs text-slate-500 dark:text-gray-400">
          Total Akun Terdaftar: <strong className="text-slate-800 dark:text-white font-mono">{filteredAccounts.length}</strong>
        </div>
      </div>

      {/* Pending Approval Alert */}
      {pendingAccounts.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-2.5 text-amber-900 dark:text-amber-200">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs leading-relaxed">
              <span className="font-bold">
                {pendingAccounts.length} akun baru menunggu persetujuan (ACC) Admin.
              </span>{' '}
              <span className="text-amber-800 dark:text-amber-300">
                Akun yang belum di-ACC tidak dapat login ke sistem.
                {isAdmin ? ' Centang beberapa akun untuk ACC sekaligus atau klik ACC per baris.' : ''}
              </span>
            </div>
          </div>

          {isAdmin && activeSelectedPendingIds.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedPendingUserIds([])}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-200/50 dark:hover:bg-amber-800/40 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isBulkApproving}
                onClick={handleBulkApproveAccounts}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-extrabold transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {isBulkApproving ? 'Memproses...' : `ACC Terpilih (${activeSelectedPendingIds.length})`}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Account Table */}
      <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 text-slate-500 dark:text-gray-400 font-bold uppercase text-[10px] tracking-wider">
              <tr>
                {isAdmin && filteredPendingIds.length > 0 && (
                  <th className="py-3 pl-4 pr-1 w-9">
                    <input
                      type="checkbox"
                      checked={
                        filteredPendingIds.length > 0 &&
                        filteredPendingIds.every((id) => activeSelectedPendingIds.includes(id))
                      }
                      onChange={toggleAllPendingUsers}
                      aria-label="Pilih semua akun pending"
                      title="Pilih semua akun pending"
                      className="w-4 h-4 rounded border-slate-300 dark:border-white/25 accent-[#F9C900] cursor-pointer align-middle"
                    />
                  </th>
                )}
                <th className="py-3 px-4">Pengguna</th>
                <th className="py-3 px-4">Employee ID</th>
                <th className="py-3 px-4">Role Sistem</th>
                <th className="py-3 px-4">Login Terakhir</th>
                <th className="py-3 px-4 text-center">Status</th>
                {isAdmin && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {filteredAccounts.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? (filteredPendingIds.length > 0 ? 7 : 6) : 5} className="py-10 px-4 text-center text-slate-500 dark:text-gray-400">
                    Tidak ada akun yang cocok dengan pencarian &ldquo;{searchTerm.trim() || roleFilter}&rdquo;.
                  </td>
                </tr>
              )}
              {filteredAccounts.map((acc) => {
                const isPendingRow = acc.status === 'pending';
                const isSelectedRow = activeSelectedPendingIds.includes(acc.id);
                return (
                <tr
                  key={acc.id}
                  className={`transition-colors ${
                    isSelectedRow
                      ? 'bg-[#F9C900]/15 dark:bg-[#F9C900]/10'
                      : isPendingRow
                      ? 'bg-amber-50/50 dark:bg-amber-950/15 hover:bg-amber-50 dark:hover:bg-amber-950/25'
                      : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03]'
                  }`}
                >
                  {isAdmin && filteredPendingIds.length > 0 && (
                    <td className="py-3 pl-4 pr-1 w-9">
                      {isPendingRow ? (
                        <input
                          type="checkbox"
                          checked={isSelectedRow}
                          onChange={() => togglePendingUserSelect(acc.id)}
                          aria-label={`Pilih akun ${acc.name}`}
                          className="w-4 h-4 rounded border-slate-300 dark:border-white/25 accent-[#F9C900] cursor-pointer align-middle"
                        />
                      ) : null}
                    </td>
                  )}
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      {(() => {
                        const av = getEmployeeAvatarColor([acc.employeeId, acc.userId, acc.email, acc.name], employees);
                        return (
                          <div
                            style={{ backgroundColor: av.bg, color: av.text }}
                            className="w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center shrink-0"
                          >
                            {getAvatarInitials(acc.name, acc.avatarText || 'US')}
                          </div>
                        );
                      })()}
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {acc.name}
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-gray-400">{acc.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono font-bold text-slate-700 dark:text-gray-300">
                    {getDisplayEmployeeId(acc)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-md text-[10px] font-bold ${
                        acc.role === 'Admin'
                          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                          : acc.role === 'SPV'
                          ? 'bg-[#E7F0FE] dark:bg-white/10 text-[#111111] dark:text-[#F9C900]'
                          : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-gray-300'
                      }`}
                    >
                      {acc.role}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-gray-300">
                    {(() => {
                      const effectiveLastLogin =
                        liveLoginMap[(acc.email || '').toLowerCase()] || acc.lastLogin;
                      const info = formatRealTimeLastLogin(effectiveLastLogin, nowMs);
                      return (
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-800 dark:text-gray-200">{info.primary}</span>
                          {info.relative && (
                            <span className="text-[10px] text-slate-400 dark:text-gray-400 font-sans">
                              {info.relative}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        acc.status === 'active'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                          : acc.status === 'pending'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-gray-400'
                      }`}
                    >
                      {acc.status === 'active'
                        ? 'Active'
                        : acc.status === 'pending'
                        ? 'Pending'
                        : 'Inactive'}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {acc.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleApproveAccount(acc)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-xs"
                            title="Setujui (ACC) akun agar dapat login"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>ACC</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEditAccount(acc)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/10 text-[11px] font-semibold text-slate-700 dark:text-gray-200 flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                          title="Edit Role & Data Akun"
                        >
                          <Edit2 className="w-3 h-3 text-slate-400" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAccount(acc);
                            setNewPassword('ctsogx123');
                            setIsResetModalOpen(true);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/10 text-[11px] font-semibold text-slate-700 dark:text-gray-200 flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                          title="Reset Password"
                        >
                          <KeyRound className="w-3 h-3 text-slate-400" />
                          <span>Sandi</span>
                        </button>
                        {acc.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAccount(acc);
                              setIsDeleteModalOpen(true);
                            }}
                            className="p-1 rounded-lg border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 transition-colors cursor-pointer shadow-2xs"
                            title="Hapus Akun"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE MODAL */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Buat Akun Pengguna Baru"
        size="md"
      >
        <form onSubmit={handleSaveAccount} className="space-y-4">
          
          {/* Mode Tabs */}
          <div className="flex border-b border-slate-200 dark:border-white/10 gap-2 pb-2">
            <button
              type="button"
              onClick={() => setCreateMode('direct')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                createMode === 'direct'
                  ? 'bg-[#111111] text-[#F9C900]'
                  : 'text-slate-600 dark:text-gray-400 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Input Akun Baru</span>
            </button>
            {employees.length > 0 && (
              <button
                type="button"
                onClick={() => setCreateMode('link')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  createMode === 'link'
                    ? 'bg-[#111111] text-[#F9C900]'
                    : 'text-slate-600 dark:text-gray-400 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <LinkIcon className="w-3.5 h-3.5" />
                <span>Tautkan ke Karyawan yang Ada</span>
              </button>
            )}
          </div>

          {createMode === 'direct' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                  Nama Lengkap <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Contoh: I Putu Wijaya"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                    Email Pengguna <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="nama@perusahaan.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                    Employee ID
                  </label>
                  <input
                    type="text"
                    value={formUserId}
                    onChange={(e) => setFormUserId(e.target.value)}
                    placeholder="CTSO-0101"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-mono focus:outline-none focus:border-[#F9C900]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                  Kata Sandi Awal <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder="admin123"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-mono focus:outline-none focus:border-[#F9C900]"
                  required
                />
              </div>

              {/* Checkbox Auto-create Employee */}
              <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/30 rounded-xl">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCreateEmployee}
                    onChange={(e) => setAutoCreateEmployee(e.target.checked)}
                    className="mt-0.5 rounded text-[#111111] focus:ring-[#F9C900]"
                  />
                  <div>
                    <span className="text-xs font-bold text-amber-950 dark:text-amber-200 block">
                      Otomatis sinkronkan ke Master Karyawan
                    </span>
                    <span className="text-[11px] text-amber-800 dark:text-amber-300/80 block">
                      Data pengguna ini akan langsung tercatat sebagai karyawan aktif agar dapat dialokasikan jadwal shift kerja.
                    </span>
                  </div>
                </label>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Pilih Data Karyawan (Tersedia: {employees.length})
              </label>
              <select
                value={formEmployeeId}
                onChange={(e) => setFormEmployeeId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
                required
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.employeeNo}) &bull; {e.email}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Role Akun</label>
              <select
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-semibold focus:outline-none focus:border-[#F9C900]"
              >
                <option value="Employee">Employee (Staff Teknis)</option>
                <option value="SPV">SPV (Supervisor Operasional)</option>
                <option value="Admin">Admin (Full Administrative Access)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Status Akun</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
              >
                <option value="active">Active</option>
                <option value="pending">Pending (Belum ACC)</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold shadow-sm cursor-pointer"
            >
              Simpan Akun
            </button>
          </div>
        </form>
      </Modal>

      {/* EDIT MODAL */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title="Edit Akun & Role Pengguna"
        size="md"
      >
        <form onSubmit={handleSaveEditAccount} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
              Nama Lengkap <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Email Pengguna <span className="text-rose-500">*</span>
              </label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Employee ID
              </label>
              <input
                type="text"
                value={editUserId}
                onChange={(e) => setEditUserId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-mono focus:outline-none focus:border-[#F9C900]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">
                Role Akun <span className="text-rose-500">*</span>
              </label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-semibold focus:outline-none focus:border-[#F9C900]"
              >
                <option value="Employee">Employee (Staff Teknis)</option>
                <option value="SPV">SPV (Supervisor Operasional)</option>
                <option value="Admin">Admin (Full Administrative Access)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-gray-300 mb-1">Status Akun</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white focus:outline-none focus:border-[#F9C900]"
              >
                <option value="active">Active</option>
                <option value="pending">Pending (Belum ACC)</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsEditModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold shadow-sm cursor-pointer"
            >
              Simpan Perubahan
            </button>
          </div>
        </form>
      </Modal>

      {/* RESET PASSWORD MODAL */}
      <Modal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        title="Reset Password Pengguna"
        size="sm"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600 dark:text-gray-400">
            Reset kata sandi untuk akun <strong>{selectedAccount?.name}</strong> ({selectedAccount?.email}). Default reset password: <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 font-mono font-bold text-slate-800 dark:text-[#F9C900]">ctsogx123</code>
          </p>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-gray-300">
                Password Baru (min. 8 karakter):
              </label>
              <button
                type="button"
                onClick={() => setNewPassword('ctsogx123')}
                className="text-[10px] font-semibold text-amber-600 dark:text-[#F9C900] hover:underline cursor-pointer"
              >
                Gunakan default (ctsogx123)
              </button>
            </div>
            <input
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="ctsogx123"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs bg-white dark:bg-[#18181A] text-slate-900 dark:text-white font-mono focus:outline-none focus:border-[#F9C900]"
              required
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsResetModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleResetPassword}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-bold cursor-pointer"
            >
              Reset Password
            </button>
          </div>
        </div>
      </Modal>

      {/* DELETE CONFIRMATION MODAL */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        title="Konfirmasi Hapus Akun"
        size="sm"
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600 dark:text-gray-400">
            Apakah Anda yakin ingin menghapus akun <strong>{selectedAccount?.name}</strong> ({selectedAccount?.email})?
            Akun ini tidak akan dapat login lagi dan data karyawan terkait di halaman <strong>Employees</strong> (beserta jadwal shift) akan ikut terhapus.
          </p>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsDeleteModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-gray-300 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleDeleteAccount}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              Hapus Akun
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};
