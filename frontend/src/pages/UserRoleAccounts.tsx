import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShieldCheck, UserCog } from 'lucide-react';
import { UserManagement } from './UserManagement';
import { RolePermission } from './RolePermission';

type UserRoleTab = 'users' | 'permissions';

export const UserRoleAccounts: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab: UserRoleTab =
    searchParams.get('tab') === 'permissions' ? 'permissions' : 'users';
  const [activeTab, setActiveTab] = useState<UserRoleTab>(initialTab);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'permissions' || paramTab === 'users') {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  const handleTabChange = (tab: UserRoleTab) => {
    setActiveTab(tab);
    setSearchParams(tab === 'users' ? {} : { tab }, { replace: true });
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Combined Page Header & Menu Switcher */}
      <div className="bg-white dark:bg-[#18181A] p-2 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="px-2">
          <h1 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight">
            User & Role Accounts
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleTabChange('users')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'users'
                ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <UserCog className="w-3.5 h-3.5 shrink-0" />
            <span>User Accounts</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('permissions')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'permissions'
                ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Role & Permissions</span>
          </button>
        </div>
      </div>

      {/* Active Sub-Page Content */}
      {activeTab === 'users' ? <UserManagement /> : <RolePermission />}
    </div>
  );
};
