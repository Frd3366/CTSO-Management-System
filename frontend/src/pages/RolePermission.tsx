import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PageAccessLevel, RolePagePermissions } from '../types';
import {
  APP_PERMISSION_PAGES,
  DEFAULT_ROLE_ACCESS_MATRIX,
  PagePermissionMeta,
} from '../data/pagePermissions';
import {
  ShieldCheck,
  Users,
  UserCog,
  Save,
  RotateCcw,
  Lock,
  Ban,
  Eye,
  Pencil,
  LayoutDashboard,
  UserCheck,
  CalendarDays,
  Layers,
  Tag,
  ArrowLeftRight,
  BarChart3,
  FileText,
  Megaphone,
  Clock,
  History,
  User as UserIcon,
  KeyRound,
  Database,
} from 'lucide-react';

type RoleTab = 'Employee' | 'SPV' | 'Admin';

const PAGE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  'my-status': UserCheck,
  schedule: CalendarDays,
  jobdesk: Layers,
  agents: Tag,
  requests: ArrowLeftRight,
  analytics: BarChart3,
  reports: FileText,
  announcements: Megaphone,
  'shift-master': Clock,
  employees: Users,
  users: UserCog,
  logging: History,
  profile: UserIcon,
  'backup-restore': Database,
  'api-keys': KeyRound,
};

const ROLE_TABS: {
  id: RoleTab;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'Employee',
    label: 'Employee (Staff)',
    shortLabel: 'Employee',
    description: 'Configure page-level access for operational staff (Employee).',
    icon: Users,
  },
  {
    id: 'SPV',
    label: 'Supervisor (SPV)',
    shortLabel: 'SPV',
    description: 'Configure page-level access for operations Supervisors.',
    icon: UserCog,
  },
  {
    id: 'Admin',
    label: 'Administrator',
    shortLabel: 'Administrator',
    description: 'Administrators have full (Edit) access to all system pages.',
    icon: ShieldCheck,
  },
];

const ACCESS_OPTIONS: {
  value: PageAccessLevel;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeCls: string;
}[] = [
  {
    value: 'no_access',
    label: 'No Access',
    icon: Ban,
    activeCls: 'bg-rose-500 text-white shadow-2xs',
  },
  {
    value: 'view',
    label: 'View',
    icon: Eye,
    activeCls: 'bg-sky-500 text-white shadow-2xs',
  },
  {
    value: 'edit',
    label: 'Edit',
    icon: Pencil,
    activeCls: 'bg-emerald-600 text-white shadow-2xs',
  },
];

export const RolePermission: React.FC<{ headerTabs?: React.ReactNode }> = ({ headerTabs }) => {
  const { roleAccessMatrix, updateRoleAccessMatrix, currentUser } = useAuth();
  const { showToast } = useToast();

  const [selectedRole, setSelectedRole] = useState<RoleTab>('Employee');
  const [draftEmployee, setDraftEmployee] = useState<RolePagePermissions>(roleAccessMatrix.Employee);
  const [draftSpv, setDraftSpv] = useState<RolePagePermissions>(roleAccessMatrix.SPV);

  useEffect(() => {
    setDraftEmployee(roleAccessMatrix.Employee);
    setDraftSpv(roleAccessMatrix.SPV);
  }, [roleAccessMatrix]);

  const isAdmin = currentUser?.role === 'Admin';
  const activeTabMeta = ROLE_TABS.find((t) => t.id === selectedRole) || ROLE_TABS[0];

  const currentPerms: RolePagePermissions =
    selectedRole === 'Employee'
      ? draftEmployee
      : selectedRole === 'SPV'
      ? draftSpv
      : roleAccessMatrix.Admin;

  const isEditableRole = isAdmin && selectedRole !== 'Admin';

  const hasUnsavedChanges = useMemo(() => {
    if (selectedRole === 'Admin') return false;
    const saved = selectedRole === 'Employee' ? roleAccessMatrix.Employee : roleAccessMatrix.SPV;
    return APP_PERMISSION_PAGES.some((p) => currentPerms[p.key] !== saved[p.key]);
  }, [selectedRole, currentPerms, roleAccessMatrix]);

  const counts = useMemo(() => {
    let edit = 0;
    let view = 0;
    let noAccess = 0;
    APP_PERMISSION_PAGES.forEach((p) => {
      const level = currentPerms[p.key] || 'no_access';
      if (level === 'edit') edit++;
      else if (level === 'view') view++;
      else noAccess++;
    });
    return { edit, view, noAccess };
  }, [currentPerms]);

  const groupedPages = useMemo(() => {
    const groups: { title: PagePermissionMeta['group']; displayTitle: string; items: PagePermissionMeta[] }[] = [
      {
        title: 'Operasional',
        displayTitle: 'Operational',
        items: APP_PERMISSION_PAGES.filter((p) => p.group === 'Operasional'),
      },
      {
        title: 'Management & Pengaturan',
        displayTitle: 'Management & Settings',
        items: APP_PERMISSION_PAGES.filter((p) => p.group === 'Management & Pengaturan'),
      },
    ];
    return groups;
  }, []);

  const handleChangeAccess = (pageKey: string, level: PageAccessLevel) => {
    if (!isAdmin) {
      showToast('Access denied: Only Administrators can modify permissions.', 'error');
      return;
    }
    if (selectedRole === 'Admin') return;
    if (selectedRole === 'Employee') {
      setDraftEmployee((prev) => ({ ...prev, [pageKey]: level }));
    } else {
      setDraftSpv((prev) => ({ ...prev, [pageKey]: level }));
    }
  };

  const handleSave = () => {
    if (!isEditableRole) return;
    if (selectedRole === 'Employee') {
      updateRoleAccessMatrix('Employee', draftEmployee);
      showToast('Page permissions for Employee (Staff) saved.', 'success');
    } else if (selectedRole === 'SPV') {
      updateRoleAccessMatrix('SPV', draftSpv);
      showToast('Page permissions for Supervisor (SPV) saved.', 'success');
    }
  };

  const handleResetDefault = () => {
    if (!isEditableRole) return;
    if (selectedRole === 'Employee') {
      setDraftEmployee({ ...DEFAULT_ROLE_ACCESS_MATRIX.Employee });
    } else if (selectedRole === 'SPV') {
      setDraftSpv({ ...DEFAULT_ROLE_ACCESS_MATRIX.SPV });
    }
    showToast(`${activeTabMeta.label} settings restored to default. Click Save to apply.`, 'info');
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="bg-white dark:bg-[#18181A] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-[#111111] dark:text-[#F2F4F7] tracking-tight">
            Role &amp; Permissions
          </h1>
          <p className="text-xs text-[#647084] dark:text-gray-400 mt-1">
            Configure page-level access (No Access, View, or Edit) for each role.
          </p>
          {headerTabs}
        </div>

        {isEditableRole && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetDefault}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/10 text-slate-700 dark:text-neutral-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 rounded-xl bg-[#F9C900] hover:bg-[#E5B800] text-[#111111] border border-[#E5B800] text-xs font-extrabold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>Save Permissions {activeTabMeta.shortLabel}</span>
            </button>
          </div>
        )}
      </div>

      {/* Role Tabs: Employee (Staff) -> Supervisor (SPV) -> Administrator */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100 dark:bg-white/[0.05] rounded-2xl border border-slate-200/80 dark:border-white/10 max-w-2xl">
        {ROLE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = selectedRole === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedRole(tab.id)}
              className={`flex-1 min-w-[140px] py-2 px-3.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                isActive
                  ? 'bg-white dark:bg-[#18181A] text-[#111111] dark:text-[#F9C900] shadow-xs border border-slate-200/80 dark:border-white/15'
                  : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Matrix Card */}
      <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/90 dark:border-white/10 shadow-xs overflow-hidden">
        {/* Matrix Header Bar */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <activeTabMeta.icon className="w-4 h-4 text-[#BF9C00] dark:text-[#F9C900]" aria-hidden="true" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#111111] dark:text-white">
                Page Access Matrix — {activeTabMeta.label}
              </h2>
              {hasUnsavedChanges && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                  Unsaved Changes
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
              {activeTabMeta.description}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {selectedRole === 'Admin' ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Full Access (Locked)
              </span>
            ) : (
              <>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  {counts.edit} Edit
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-300">
                  {counts.view} View
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300">
                  {counts.noAccess} No Access
                </span>
              </>
            )}
          </div>
        </div>

        {/* Grouped Page Rows */}
        <div>
          {groupedPages.map((group) => (
            <div key={group.title}>
              <div className="px-5 py-2 bg-slate-100/70 dark:bg-white/[0.03] border-y border-slate-200/70 dark:border-white/[0.06] text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                {group.displayTitle}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {group.items.map((page) => {
                  const Icon = PAGE_ICONS[page.key] || LayoutDashboard;
                  const level: PageAccessLevel =
                    selectedRole === 'Admin' ? 'edit' : currentPerms[page.key] || 'no_access';

                  return (
                    <div
                      key={page.key}
                      className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-neutral-300 flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-[#111111] dark:text-white">
                              {page.label}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 dark:text-neutral-500">
                              {page.path}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5 leading-snug">
                            {page.description}
                          </p>
                        </div>
                      </div>

                      {/* 3-State Segmented Control: No Access | View | Edit */}
                      <div
                        role="radiogroup"
                        aria-label={`Page access for ${page.label}`}
                        className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10 shrink-0 self-start md:self-center"
                      >
                        {ACCESS_OPTIONS.map((opt) => {
                          const OptIcon = opt.icon;
                          const isSelected = level === opt.value;
                          const disabled = !isEditableRole;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              disabled={disabled}
                              onClick={() => handleChangeAccess(page.key, opt.value)}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all ${
                                isSelected
                                  ? opt.activeCls
                                  : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                              } ${disabled ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
                            >
                              <OptIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
