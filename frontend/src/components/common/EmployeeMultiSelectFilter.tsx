import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Check, ChevronDown, Search, Users, X } from 'lucide-react';
import { EmployeeItem } from '../../types';
import { sortByEmployeeOrder, EmployeeSortMode } from '../../utils/employeeSort';

interface EmployeeMultiSelectFilterProps {
  employees: EmployeeItem[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  sortMode: EmployeeSortMode;
  showNickname?: boolean;
}

export const EmployeeMultiSelectFilter: React.FC<EmployeeMultiSelectFilterProps> = ({
  employees,
  selectedIds,
  onChange,
  sortMode,
  showNickname = true
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const sortedEmployees = useMemo(
    () =>
      [...employees].sort((a, b) =>
        a.name.localeCompare(b.name, 'id', { sensitivity: 'base' })
      ),
    [employees]
  );

  const dropdownEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return sortedEmployees;
    return sortedEmployees.filter(
      (emp) =>
        emp.name.toLowerCase().includes(q) ||
        (emp.nickname || '').toLowerCase().includes(q) ||
        emp.employeeNo.toLowerCase().includes(q)
    );
  }, [sortedEmployees, searchTerm]);

  const toggleEmployee = (empId: string) => {
    onChange(
      selectedIds.includes(empId)
        ? selectedIds.filter((id) => id !== empId)
        : [...selectedIds, empId]
    );
  };

  const clearSelection = () => {
    onChange([]);
    setSearchTerm('');
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label="Filter Karyawan (Multi-Select)"
        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
          selectedIds.length > 0
            ? 'border-[#F9C900] bg-[#FFFBEB] text-[#111111] dark:bg-[#F9C900]/15 dark:border-[#F9C900]/60 dark:text-[#F9C900]'
            : 'border-slate-200 dark:border-white/10 text-slate-700 dark:text-gray-200 bg-white dark:bg-[#18181A] hover:border-slate-300 dark:hover:border-white/25'
        }`}
      >
        <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="max-w-[140px] truncate">
          {selectedIds.length === 0
            ? 'Semua Karyawan'
            : selectedIds.length === 1
            ? employees.find((e) => e.id === selectedIds[0])?.name || '1 Karyawan'
            : 'Karyawan'}
        </span>
        {selectedIds.length > 1 && (
          <span className="px-1.5 py-0.2 rounded-full bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] text-[10px] font-bold font-mono">
            {selectedIds.length}
          </span>
        )}
        {selectedIds.length > 0 && (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              clearSelection();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                e.preventDefault();
                clearSelection();
              }
            }}
            title="Reset filter karyawan"
            aria-label="Reset filter karyawan"
            className="p-0.5 rounded-full hover:bg-black/10 dark:hover:bg-white/15"
          >
            <X className="w-3 h-3" aria-hidden="true" />
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div className="absolute right-0 sm:left-0 mt-1.5 w-72 z-40 rounded-2xl bg-white dark:bg-[#18181A] border border-slate-200 dark:border-white/15 shadow-xl overflow-hidden">
          <div className="p-2.5 border-b border-slate-100 dark:border-white/10 space-y-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari & pilih karyawan..."
                className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-[#F9C900]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Hapus pencarian dropdown"
                  className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={() =>
                  onChange(Array.from(new Set([...selectedIds, ...dropdownEmployees.map((e) => e.id)])))
                }
                disabled={dropdownEmployees.length === 0}
                className="font-bold text-slate-700 dark:text-slate-200 hover:text-[#111111] dark:hover:text-[#F9C900] disabled:opacity-40 cursor-pointer"
              >
                Pilih Hasil ({dropdownEmployees.length})
              </button>
              <button
                type="button"
                onClick={clearSelection}
                disabled={selectedIds.length === 0}
                className="font-semibold text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-40 cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100/80 dark:divide-white/5">
            {dropdownEmployees.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 dark:text-slate-500">
                Karyawan tidak ditemukan.
              </div>
            ) : (
              dropdownEmployees.map((emp) => {
                const isChecked = selectedIds.includes(emp.id);
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => toggleEmployee(emp.id)}
                    className={`w-full px-3 py-2 text-left flex items-center gap-2.5 text-xs transition-colors cursor-pointer ${
                      isChecked
                        ? 'bg-[#FFFBEB] dark:bg-[#F9C900]/10'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        isChecked
                          ? 'bg-[#F9C900] border-[#E5B800] text-[#111111]'
                          : 'border-slate-300 dark:border-white/25 bg-white dark:bg-transparent'
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{emp.name}</span>
                        {showNickname && emp.nickname && (
                          <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-white/10 text-[10px] font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                            {emp.nickname}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {emp.employeeNo}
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
  );
};

interface SelectedEmployeeChipsProps {
  employees: EmployeeItem[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  onClear: () => void;
  showNickname?: boolean;
}

export const SelectedEmployeeChips: React.FC<SelectedEmployeeChipsProps> = ({
  employees,
  selectedIds,
  onToggle,
  onClear,
  showNickname = true
}) => {
  if (selectedIds.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#18181A] border border-slate-200/80 dark:border-white/10 shadow-2xs text-xs">
      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
        Filter Aktif ({selectedIds.length}):
      </span>
      {selectedIds.map((empId) => {
        const emp = employees.find((e) => e.id === empId);
        if (!emp) return null;
        return (
          <span
            key={emp.id}
            className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-[#FFFBEB] dark:bg-[#F9C900]/15 text-[#111111] dark:text-[#F9C900] border border-[#F9C900]/60 dark:border-[#F9C900]/40 text-[11px] font-bold"
          >
            <span>{showNickname && emp.nickname ? `${emp.name} (${emp.nickname})` : emp.name}</span>
            <button
              type="button"
              onClick={() => onToggle(emp.id)}
              aria-label={`Hapus ${emp.name} dari filter`}
              className="p-0.5 rounded-full hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        );
      })}
      <button
        type="button"
        onClick={onClear}
        className="ml-auto text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
      >
        Reset Semua
      </button>
    </div>
  );
};
