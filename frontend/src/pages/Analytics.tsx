import React, { useState, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { getAvatarInitials, getEmployeeAvatarColor } from '../utils/avatarColors';
import {
  BarChart3,
  Users,
  Clock,
  Layers,
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  MapPin,
  AlertTriangle,
  CheckCircle2,
  CalendarOff,
  UserCheck,
  Tag,
  Sparkles,
  Info,
  X,
  TrendingUp,
  ArrowUpDown,
  SlidersHorizontal,
  LayoutGrid,
  List,
  Bookmark,
  Printer
} from 'lucide-react';
import { AnalyticsFairnessFatiguePanel } from '../components/analytics/AnalyticsFairnessFatiguePanel';
import { AnalyticsCoverageHeatmap } from '../components/analytics/AnalyticsCoverageHeatmap';
import { AnalyticsRequestInsights } from '../components/analytics/AnalyticsRequestInsights';
import { PersonalStatusView } from '../components/analytics/PersonalStatusView';
import { ModernDatePicker } from '../components/common/ModernDatePicker';
import {
  getShiftBadgeStyle,
  getJobdeskBadgeStyle,
  getAgentPillStyle,
  getContrastTextColor,
  isOffShiftCode
} from '../utils/codeStyles';
import { getStoredHolidays, getStoredImportantDays, syncIndonesianHolidaysForYear } from '../utils/holidayUtils';
import {
  parseLocalDate,
  formatLocalDateIso,
  getTodayIso,
  formatDateDMY
} from '../utils/dateUtils';
import {
  getShiftOperationalRank,
  sortShiftsByOperationalOrder
} from '../utils/scheduleRules';
import { WorkLocation } from '../types';

interface EmployeeComboChartProps {
  data: any[];
  monthName: string;
  onSelectEmployee: (empData: any) => void;
}

const EmployeeComboChart: React.FC<EmployeeComboChartProps> = ({
  data,
  monthName,
  onSelectEmployee
}) => {
  const [sortBy, setSortBy] = useState<'working-desc' | 'holiday-desc' | 'name-asc'>('working-desc');
  const [limit, setLimit] = useState<'all' | '10' | '15' | '20'>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const sortedData = useMemo(() => {
    const list = [...data];
    if (sortBy === 'working-desc') {
      list.sort((a, b) => b.totalWorkingShifts - a.totalWorkingShifts || b.totalWorkOnHolidays - a.totalWorkOnHolidays);
    } else if (sortBy === 'holiday-desc') {
      list.sort((a, b) => b.totalWorkOnHolidays - a.totalWorkOnHolidays || b.totalWorkingShifts - a.totalWorkingShifts);
    } else {
      list.sort((a, b) => (a.employee?.name || '').localeCompare(b.employee?.name || ''));
    }
    if (limit !== 'all') {
      return list.slice(0, parseInt(limit, 10));
    }
    return list;
  }, [data, sortBy, limit]);

  // Statistics
  const stats = useMemo(() => {
    if (data.length === 0) {
      return {
        avgWorking: 0,
        maxWorking: 0,
        maxWorkingEmp: '-',
        maxHoliday: 0,
        maxHolidayEmp: '-',
        totalHolidayShifts: 0,
        staffOnHolidays: 0
      };
    }
    const totalWorking = data.reduce((acc, d) => acc + d.totalWorkingShifts, 0);
    const avgWorking = totalWorking / data.length;

    let maxWorking = 0;
    let maxWorkingEmp = '-';
    let maxHoliday = 0;
    let maxHolidayEmp = '-';
    let totalHolidayShifts = 0;
    let staffOnHolidays = 0;

    data.forEach((d) => {
      if (d.totalWorkingShifts > maxWorking) {
        maxWorking = d.totalWorkingShifts;
        maxWorkingEmp = d.employee?.name || '-';
      }
      if (d.totalWorkOnHolidays > maxHoliday) {
        maxHoliday = d.totalWorkOnHolidays;
        maxHolidayEmp = d.employee?.name || '-';
      }
      if (d.totalWorkOnHolidays > 0) {
        staffOnHolidays++;
        totalHolidayShifts += d.totalWorkOnHolidays;
      }
    });

    return {
      avgWorking,
      maxWorking,
      maxWorkingEmp,
      maxHoliday,
      maxHolidayEmp,
      totalHolidayShifts,
      staffOnHolidays
    };
  }, [data]);

  // Dimensions
  const count = sortedData.length;
  const slotWidth = Math.max(56, count > 0 ? Math.min(84, 820 / count) : 60);
  const chartWidth = Math.max(760, count * slotWidth + 90);
  const chartHeight = 310;
  const padLeft = 48;
  const padRight = 48;
  const padTop = 32;
  const padBottom = 78;
  const innerWidth = chartWidth - padLeft - padRight;
  const innerHeight = chartHeight - padTop - padBottom;

  // Maximum scale
  const maxVal = useMemo(() => {
    const highest = Math.max(
      ...sortedData.map((d) => Math.max(d.totalWorkingShifts, d.totalWorkOnHolidays)),
      0
    );
    return Math.max(25, Math.ceil((highest + 2) / 5) * 5);
  }, [sortedData]);

  // Y-axis tick intervals
  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    const step = maxVal > 30 ? 10 : 5;
    for (let i = 0; i <= maxVal; i += step) {
      ticks.push(i);
    }
    return ticks;
  }, [maxVal]);

  const itemSlotWidth = count > 0 ? innerWidth / count : innerWidth;

  // Points for line & bars
  const chartItems = useMemo(() => {
    return sortedData.map((d, i) => {
      const cx = padLeft + (i + 0.5) * itemSlotWidth;
      const barWidth = Math.min(26, Math.max(14, itemSlotWidth * 0.52));
      const barHeight = Math.max(0, (d.totalWorkingShifts / maxVal) * innerHeight);
      const barX = cx - barWidth / 2;
      const barY = padTop + innerHeight - barHeight;
      const lineY = padTop + innerHeight - Math.max(0, (d.totalWorkOnHolidays / maxVal) * innerHeight);
      return {
        data: d,
        index: i,
        cx,
        barX,
        barY,
        barWidth,
        barHeight,
        lineY
      };
    });
  }, [sortedData, padLeft, itemSlotWidth, maxVal, innerHeight, padTop]);

  // SVG Line path
  const linePathD = useMemo(() => {
    if (chartItems.length === 0) return '';
    return chartItems.reduce((acc, pt, i) => {
      return i === 0 ? `M ${pt.cx} ${pt.lineY}` : `${acc} L ${pt.cx} ${pt.lineY}`;
    }, '');
  }, [chartItems]);

  // SVG Line Area gradient path
  const areaPathD = useMemo(() => {
    if (chartItems.length === 0) return '';
    const first = chartItems[0];
    const last = chartItems[chartItems.length - 1];
    const bottomY = padTop + innerHeight;
    return `${linePathD} L ${last.cx} ${bottomY} L ${first.cx} ${bottomY} Z`;
  }, [chartItems, linePathD, padTop, innerHeight]);

  // Average line Y coordinate
  const avgY = padTop + innerHeight - (stats.avgWorking / maxVal) * innerHeight;

  const hoveredItem = hoveredIdx !== null ? chartItems[hoveredIdx] : null;

  return (
    <div className="bg-white dark:bg-[#18181A] p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-5">
      {/* Chart Top Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse" />
            <h2 className="text-sm font-black text-[#0F172A] dark:text-white tracking-tight flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Line &amp; Bar Chart: Employee Workload &amp; Holiday Work</span>
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-gray-400 mt-1">
            Combined bar chart (Total Working Days) and line chart (Working Days on Holidays &amp; Sundays) per employee for {monthName}.
          </p>
        </div>

        {/* Legend & Filter Controls */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Legend Items */}
          <div className="flex items-center gap-3 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-gray-300">
            <div className="flex items-center gap-1.5">
              <span className="w-3.5 h-3 rounded-xs bg-indigo-600" />
              <span>Bars: Working Days</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-rose-200 dark:ring-rose-950" />
              <span>Line: Holiday / Sunday</span>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-slate-400 dark:text-gray-500">
              <span className="w-3 h-0.5 border-b border-dashed border-slate-400" />
              <span>Team Avg</span>
            </div>
          </div>

          {/* Sort Selector */}
          <div className="flex items-center gap-1 text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Sort chart data"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 focus:outline-none focus:ring-1 focus:ring-slate-400 cursor-pointer"
            >
              <option value="working-desc">Most Working Days</option>
              <option value="holiday-desc">Most Holiday Work</option>
              <option value="name-asc">Employee Name (A-Z)</option>
            </select>
          </div>

          {/* Limit Selector */}
          <div className="flex items-center gap-1 text-xs">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Limit employees shown in chart"
              value={limit}
              onChange={(e) => setLimit(e.target.value as any)}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-700 dark:text-gray-200 focus:outline-none focus:ring-1 focus:ring-slate-400 cursor-pointer"
            >
              <option value="all">All ({data.length})</option>
              <option value="15">Top 15</option>
              <option value="10">Top 10</option>
            </select>
          </div>
        </div>
      </div>

      {/* Mini Insight Highlights Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20">
          <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
            Highest Working Days
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5 truncate">
            {stats.maxWorkingEmp}
          </div>
          <div className="text-[11px] font-mono font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
            {stats.maxWorking} Working Days
          </div>
        </div>

        <div className="p-3 rounded-xl bg-rose-50/60 dark:bg-rose-950/20">
          <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
            Highest Holiday Work
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5 truncate">
            {stats.maxHolidayEmp}
          </div>
          <div className="text-[11px] font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5">
            {stats.maxHoliday} Holiday / Sun Shifts
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-gray-400">
            Team Average
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5">
            {stats.avgWorking.toFixed(1)} <span className="text-[11px] font-normal text-slate-500">days/emp</span>
          </div>
          <div className="text-[10px] text-slate-500 dark:text-gray-400 mt-0.5 truncate">
            Monthly shift baseline
          </div>
        </div>

        <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/20">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Holiday Duty Employees
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5">
            {stats.staffOnHolidays} <span className="text-[11px] font-normal text-slate-500">employees</span>
          </div>
          <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5 font-medium truncate">
            Total {stats.totalHolidayShifts} shifts on holidays
          </div>
        </div>
      </div>

      {/* SVG Combo Chart Display */}
      {sortedData.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500 italic border border-dashed border-slate-200 dark:border-white/10 rounded-xl">
          No employee data matches the current filter criteria.
        </div>
      ) : (
        <div className="relative overflow-x-auto pb-2 select-none">
          {/* Tooltip Float Overlay */}
          {hoveredItem && (
            <div
              className="absolute z-20 pointer-events-none transition-all duration-150 transform -translate-x-1/2"
              style={{
                left: Math.max(140, Math.min(chartWidth - 140, hoveredItem.cx)),
                top: Math.max(10, Math.min(hoveredItem.barY, hoveredItem.lineY) - 10)
              }}
            >
              <div className="bg-[#0F172A] text-white dark:bg-white dark:text-[#0F172A] p-2.5 rounded-xl shadow-xl border border-slate-700 dark:border-slate-200 text-xs min-w-[210px] animate-fade-in">
                <div className="font-extrabold text-[12px] truncate">
                  {hoveredItem.data.employee.name}
                </div>
                <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  {hoveredItem.data.employee.employeeNo} &bull; {hoveredItem.data.employee.defaultLocation || 'Hub'}
                </div>
                <div className="mt-2 pt-2 border-t border-slate-700/60 dark:border-slate-200/60 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-indigo-300 dark:text-indigo-600 font-semibold">
                      <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500" />
                      Working Days:
                    </span>
                    <span className="font-mono font-black">{hoveredItem.data.totalWorkingShifts} days</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-rose-300 dark:text-rose-600 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-rose-500" />
                      Holiday Work:
                    </span>
                    <span className="font-mono font-black text-rose-300 dark:text-rose-600">
                      {hoveredItem.data.totalWorkOnHolidays} days
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500">
                    <span>Public Holidays: {hoveredItem.data.holidayWorkCount} &bull; Sundays: {hoveredItem.data.sundayWorkCount}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-1">
                    <span className="text-slate-400 dark:text-slate-500">Off Days:</span>
                    <span className="font-mono">{hoveredItem.data.totalOffShifts} days</span>
                  </div>
                </div>
                <div className="mt-2 pt-1 border-t border-slate-800 dark:border-slate-100 text-[9px] text-indigo-400 dark:text-indigo-600 text-center font-bold">
                  Click to view calendar details
                </div>
              </div>
            </div>
          )}

          <svg
            width={chartWidth}
            height={chartHeight}
            className="overflow-visible font-sans"
          >
            <defs>
              {/* Bar Gradients */}
              <linearGradient id="barGradNormal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4F46E5" />
                <stop offset="100%" stopColor="#3730A3" />
              </linearGradient>
              <linearGradient id="barGradHover" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366F1" />
                <stop offset="100%" stopColor="#4338CA" />
              </linearGradient>

              {/* Line Area Gradient */}
              <linearGradient id="lineAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#EF4444" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#EF4444" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal Gridlines & Y-Axis Labels */}
            {yTicks.map((val) => {
              const y = padTop + innerHeight - (val / maxVal) * innerHeight;
              return (
                <g key={val}>
                  <line
                    x1={padLeft}
                    x2={padLeft + innerWidth}
                    y1={y}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                    className="stroke-slate-200 dark:stroke-white/10"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    className="fill-slate-600 dark:fill-gray-300 font-mono font-medium"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Team Average Dashed Line */}
            {stats.avgWorking > 0 && (
              <g>
                <line
                  x1={padLeft}
                  x2={padLeft + innerWidth}
                  y1={avgY}
                  y2={avgY}
                  stroke="#94A3B8"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                  opacity="0.8"
                />
                <rect
                  x={padLeft + innerWidth - 78}
                  y={avgY - 9}
                  width="74"
                  height="16"
                  rx="4"
                  fill="#F1F5F9"
                  className="fill-slate-100 dark:fill-white/10"
                />
                <text
                  x={padLeft + innerWidth - 41}
                  y={avgY + 3}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="bold"
                  className="fill-slate-600 dark:fill-slate-300 font-mono"
                >
                  Avg {stats.avgWorking.toFixed(1)}
                </text>
              </g>
            )}

            {/* Column Hover Background Rects */}
            {chartItems.map((item) => {
              const isHovered = hoveredIdx === item.index;
              return (
                <rect
                  key={`hover-bg-${item.index}`}
                  x={item.cx - itemSlotWidth / 2}
                  y={padTop}
                  width={itemSlotWidth}
                  height={innerHeight}
                  fill={isHovered ? 'currentColor' : 'transparent'}
                  className={isHovered ? 'text-indigo-500/5 dark:text-indigo-400/10' : ''}
                />
              );
            })}

            {/* BARS: Total Working Shifts */}
            {chartItems.map((item) => {
              const isHovered = hoveredIdx === item.index;
              return (
                <g key={`bar-group-${item.index}`}>
                  <rect
                    x={item.barX}
                    y={item.barY}
                    width={item.barWidth}
                    height={item.barHeight}
                    rx="4"
                    ry="4"
                    fill={isHovered ? 'url(#barGradHover)' : 'url(#barGradNormal)'}
                    className="transition-all duration-150"
                  />
                  {/* Value on top of bar */}
                  <text
                    x={item.cx}
                    y={Math.max(padTop - 6, item.barY - 5)}
                    textAnchor="middle"
                    fontSize={isHovered ? '11' : '10'}
                    fontWeight="bold"
                    className={
                      isHovered
                        ? 'fill-indigo-600 dark:fill-indigo-400 font-black'
                        : 'fill-slate-700 dark:fill-gray-300 font-mono'
                    }
                  >
                    {item.data.totalWorkingShifts}
                  </text>
                </g>
              );
            })}

            {/* LINE CHART: Area Fill under line */}
            {areaPathD && (
              <path
                d={areaPathD}
                fill="url(#lineAreaGrad)"
                className="transition-all duration-200"
              />
            )}

            {/* LINE CHART: Line Path */}
            {linePathD && (
              <path
                d={linePathD}
                fill="none"
                stroke="#EF4444"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="transition-all duration-200"
              />
            )}

            {/* LINE CHART: Markers / Points */}
            {chartItems.map((item) => {
              const isHovered = hoveredIdx === item.index;
              const hasHolidayWork = item.data.totalWorkOnHolidays > 0;
              return (
                <g key={`point-${item.index}`}>
                  <circle
                    cx={item.cx}
                    cy={item.lineY}
                    r={isHovered ? 6 : hasHolidayWork ? 4.5 : 3.5}
                    fill={hasHolidayWork ? '#EF4444' : '#94A3B8'}
                    stroke="#FFFFFF"
                    strokeWidth={isHovered ? 2.5 : 2}
                    className="transition-all duration-150"
                  />
                  {/* If holiday work > 0 or hovered, print label */}
                  {(hasHolidayWork || isHovered) && (
                    <text
                      x={item.cx}
                      y={item.lineY - 7}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="black"
                      fill="#EF4444"
                      className="font-mono"
                    >
                      {item.data.totalWorkOnHolidays}
                    </text>
                  )}
                </g>
              );
            })}

            {/* X-AXIS: Employee Names */}
            {chartItems.map((item) => {
              const isHovered = hoveredIdx === item.index;
              const rawName = item.data.employee.name || '';
              const shortName = rawName.split(' ')[0] || rawName;
              const textY = padTop + innerHeight + 14;

              return (
                <g
                  key={`xlabel-${item.index}`}
                  transform={`rotate(-40, ${item.cx}, ${textY})`}
                  className="cursor-pointer"
                  onClick={() => onSelectEmployee(item.data)}
                >
                  <text
                    x={item.cx}
                    y={textY}
                    textAnchor="end"
                    fontSize="10"
                    fontWeight={isHovered ? '800' : '600'}
                    className={
                      isHovered
                        ? 'fill-indigo-600 dark:fill-indigo-400 underline font-bold'
                        : 'fill-slate-600 dark:fill-gray-300'
                    }
                  >
                    {shortName}
                  </text>
                </g>
              );
            })}

            {/* Invisible Interactive Hit-Test Overlay Columns */}
            {chartItems.map((item) => {
              return (
                <rect
                  key={`hittest-${item.index}`}
                  x={item.cx - itemSlotWidth / 2}
                  y={padTop}
                  width={itemSlotWidth}
                  height={innerHeight + padBottom}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(item.index)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSelectEmployee(item.data)}
                />
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

interface EmployeeShiftLineChartProps {
  empId: string;
  points: Array<{ code: string; name: string; count: number; color: string }>;
}

const EmployeeShiftLineChart: React.FC<EmployeeShiftLineChartProps> = ({ empId, points }) => {
  if (points.length === 0) {
    return (
      <div className="h-[112px] rounded-xl bg-slate-50/70 dark:bg-white/[0.02] border border-slate-100 dark:border-white/10 flex items-center justify-center text-[11px] text-slate-400 italic">
        No active shift master data
      </div>
    );
  }

  const width = 320;
  const height = 116;
  const padX = 24;
  const padTop = 22;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const maxCount = Math.max(1, ...points.map((p) => p.count));
  const hasAny = points.some((p) => p.count > 0);
  const gradId = `emp-shift-area-${empId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padX + innerW / 2
        : padX + (idx / (points.length - 1)) * innerW;
    const y = padTop + innerH - (p.count / maxCount) * innerH;
    return { ...p, x, y };
  });

  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaStr = `${coords[0].x.toFixed(1)},${(padTop + innerH).toFixed(1)} ${polylineStr} ${coords[coords.length - 1].x.toFixed(1)},${(padTop + innerH).toFixed(1)}`;

  return (
    <div className="rounded-xl bg-slate-50/80 dark:bg-white/[0.025] border border-slate-200/70 dark:border-white/10 px-2 py-1.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[112px] overflow-visible"
        role="img"
        aria-label="Work shift comparison line chart"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F9C900" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#F9C900" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal dashed guides */}
        {[0, 0.5, 1].map((ratio) => {
          const gy = padTop + innerH * (1 - ratio);
          return (
            <line
              key={ratio}
              x1={padX - 6}
              x2={width - padX + 6}
              y1={gy}
              y2={gy}
              stroke="currentColor"
              className="text-slate-200 dark:text-white/10"
              strokeWidth={1}
              strokeDasharray={ratio === 0 ? undefined : '3 3'}
            />
          );
        })}

        {/* Area fill */}
        {hasAny && <polygon points={areaStr} fill={`url(#${gradId})`} />}

        {/* Connecting line */}
        <polyline
          points={polylineStr}
          fill="none"
          stroke="#F9C900"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Points + Value labels + X-axis labels */}
        {coords.map((c) => (
          <g key={c.code}>
            <circle
              cx={c.x}
              cy={c.y}
              r={4.2}
              fill={c.count > 0 ? '#F9C900' : '#CBD5E1'}
              stroke="#FFFFFF"
              strokeWidth={1.6}
            >
              <title>{`${c.name} (${c.code}): ${c.count} times`}</title>
            </circle>
            <text
              x={c.x}
              y={c.y - 8}
              textAnchor="middle"
              className={`text-[9.5px] font-mono font-black ${
                c.count > 0
                  ? 'fill-slate-800 dark:fill-white'
                  : 'fill-slate-400 dark:fill-slate-500'
              }`}
            >
              {c.count}
            </text>
            <text
              x={c.x}
              y={height - 6}
              textAnchor="middle"
              className="text-[8.5px] font-mono font-bold fill-slate-500 dark:fill-slate-400"
            >
              {c.code.length > 7 ? `${c.code.slice(0, 6)}…` : c.code}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

// ==========================================
// SUMMARY CHARTS: SHIFT LINE, JOBDESK DONUT, AGENT BAR
// ==========================================
interface SummaryDailyRow {
  day: { iso: string; dayNumber: number; dayName: string };
  shiftCounts: Record<string, number>;
  jobdeskCounts: Record<string, number>;
  agentCounts: Record<string, number>;
  totalWorking: number;
  totalOff: number;
}

const AGENT_BAR_HEX_PALETTE = [
  '#F59E0B',
  '#0EA5E9',
  '#10B981',
  '#8B5CF6',
  '#F43F5E',
  '#06B6D4',
  '#EC4899',
  '#6366F1',
  '#84CC16',
  '#EA580C'
];

const SummaryShiftLineChart: React.FC<{
  dailyData: SummaryDailyRow[];
  shiftSeries: Array<{ code: string; label: string; name: string; color: string; count: number }>;
  periodLabel: string;
}> = ({ dailyData, shiftSeries, periodLabel }) => {
  const [hiddenCodes, setHiddenCodes] = useState<string[]>([]);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const visibleSeries = useMemo(
    () => shiftSeries.filter((s) => !hiddenCodes.includes(s.code)),
    [shiftSeries, hiddenCodes]
  );

  const toggleSeries = (code: string) => {
    setHiddenCodes((prev) =>
      prev.includes(code)
        ? prev.filter((c) => c !== code)
        : prev.length + 1 >= shiftSeries.length
        ? prev
        : [...prev, code]
    );
  };

  const count = dailyData.length;
  const chartWidth = Math.max(1000, count * 34 + 90);
  const padLeft = 40;
  const padRight = 22;
  const padTop = 26;
  const padBottom = 42;

  const maxY = useMemo(() => {
    let m = 0;
    dailyData.forEach((row) => {
      const sum = visibleSeries.reduce((acc, s) => acc + (row.shiftCounts[s.code] || 0), 0);
      if (sum > m) m = sum;
    });
    return Math.max(4, m);
  }, [dailyData, visibleSeries]);

  const yTicks = useMemo(() => {
    const step = maxY <= 8 ? 1 : maxY <= 16 ? 2 : maxY <= 40 ? 5 : Math.ceil(maxY / 6);
    const top = Math.ceil(maxY / step) * step;
    const out: number[] = [];
    for (let v = 0; v <= top; v += step) out.push(v);
    return out;
  }, [maxY]);

  const yMaxScale = yTicks[yTicks.length - 1] || maxY;
  const chartHeight = 340;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;
  const slotW = count > 0 ? innerW / count : innerW;
  const barW = Math.min(24, Math.max(10, slotW * 0.62));

  const xAt = (idx: number) => padLeft + (idx + 0.5) * slotW;
  const yAt = (val: number) => padTop + innerH - (val / yMaxScale) * innerH;

  const hoveredRow = hoveredIdx !== null ? dailyData[hoveredIdx] : null;
  const hoveredTotal = hoveredRow
    ? visibleSeries.reduce((acc, sh) => acc + (hoveredRow.shiftCounts[sh.code] || 0), 0)
    : 0;
  const labelEvery = 2;

  return (
    <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-[#E5B800]" />
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
              Schedule
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Period {periodLabel} • Stacked daily shift distribution (click legend to toggle)
            </p>
          </div>
        </div>
      </div>

      {count === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 italic">
          No dates in the selected period range.
        </div>
      ) : (
        <div className="relative overflow-x-auto">
          {hoveredRow && hoveredIdx !== null && (
            <div
              className="pointer-events-none absolute top-2 z-20 px-3 py-2 rounded-xl bg-slate-900/95 text-white text-[11px] shadow-lg min-w-[165px]"
              style={{
                left: `${Math.min(Math.max(4, (xAt(hoveredIdx) / chartWidth) * 100 - 8), 78)}%`
              }}
            >
              <div className="flex items-center justify-between gap-3 font-mono font-bold text-[#F9C900] mb-1 pb-1 border-b border-white/10">
                <span>{hoveredRow.day.dayName}, {formatDateDMY(hoveredRow.day.iso)}</span>
                <span>{hoveredTotal}</span>
              </div>
              <div className="space-y-0.5">
                {visibleSeries.map((sh) => (
                  <div key={`tip-${sh.code}`} className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-xs" style={{ backgroundColor: sh.color }} />
                      <span className="font-mono">{sh.label}</span>
                    </span>
                    <span className="font-mono font-black">{hoveredRow.shiftCounts[sh.code] || 0}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className="w-full h-auto block select-none"
            style={{ minWidth: count > 31 ? `${chartWidth}px` : undefined }}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {/* Horizontal grid & Y labels */}
            {yTicks.map((tick) => {
              const y = yAt(tick);
              return (
                <g key={`yt-${tick}`}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartWidth - padRight}
                    y2={y}
                    className="stroke-slate-200/80 dark:stroke-white/10"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="text-[10px] font-mono fill-slate-400 dark:fill-slate-500"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Stacked Columns */}
            {dailyData.map((row, i) => {
              const cx = xAt(i);
              const x = cx - barW / 2;
              const isHov = hoveredIdx === i;
              let acc = 0;
              const segments = visibleSeries
                .map((sh) => {
                  const val = row.shiftCounts[sh.code] || 0;
                  if (val <= 0) return null;
                  const yBottom = yAt(acc);
                  acc += val;
                  const yTop = yAt(acc);
                  return {
                    code: sh.code,
                    color: sh.color,
                    val,
                    y: yTop,
                    h: Math.max(1, yBottom - yTop)
                  };
                })
                .filter(Boolean) as Array<{ code: string; color: string; val: number; y: number; h: number }>;

              const totalVal = acc;
              const topY = yAt(totalVal);
              const showLabel = i % labelEvery === 0;
              const shortDate = `${String(row.day.dayNumber).padStart(2, '0')}/${row.day.iso.slice(5, 7)}`;

              return (
                <g
                  key={`col-${row.day.iso}`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(i)}
                >
                  {/* Hover column highlight */}
                  {isHov && (
                    <rect
                      x={cx - slotW / 2}
                      y={padTop}
                      width={slotW}
                      height={innerH}
                      className="fill-slate-200/40 dark:fill-white/[0.05]"
                    />
                  )}

                  {segments.length > 0 && (
                    <>
                      <defs>
                        <clipPath id={`stack-col-clip-${i}`}>
                          <rect
                            x={x}
                            y={topY}
                            width={barW}
                            height={Math.max(1, padTop + innerH - topY)}
                            rx={4}
                            ry={4}
                          />
                        </clipPath>
                      </defs>
                      <g clipPath={`url(#stack-col-clip-${i})`}>
                        {segments.map((seg) => (
                          <rect
                            key={`seg-${row.day.iso}-${seg.code}`}
                            x={x}
                            y={seg.y}
                            width={barW}
                            height={seg.h}
                            fill={seg.color}
                            opacity={hoveredIdx !== null && !isHov ? 0.55 : 0.95}
                            className="transition-opacity duration-150"
                          />
                        ))}
                      </g>
                    </>
                  )}

                  {/* Total count label above hovered or non-zero bar */}
                  {totalVal > 0 && isHov && (
                    <text
                      x={cx}
                      y={Math.max(padTop - 5, topY - 6)}
                      textAnchor="middle"
                      className="text-[10px] font-mono font-black fill-slate-700 dark:fill-white"
                    >
                      {totalVal}
                    </text>
                  )}

                  {/* X-axis tick & label (every 2 days) */}
                  {showLabel && (
                    <>
                      <line
                        x1={cx}
                        y1={padTop + innerH}
                        x2={cx}
                        y2={padTop + innerH + 4}
                        className="stroke-slate-300 dark:stroke-white/20"
                      />
                      <text
                        x={cx}
                        y={chartHeight - 14}
                        textAnchor="middle"
                        className="text-[9.5px] font-mono font-bold fill-slate-500 dark:fill-slate-400"
                      >
                        {shortDate}
                      </text>
                    </>
                  )}

                  {/* Invisible full-column hit target */}
                  <rect
                    x={cx - slotW / 2}
                    y={padTop}
                    width={slotW}
                    height={innerH + 24}
                    fill="transparent"
                  />
                </g>
              );
            })}

            {/* X-axis baseline */}
            <line
              x1={padLeft}
              y1={padTop + innerH}
              x2={chartWidth - padRight}
              y2={padTop + innerH}
              className="stroke-slate-300 dark:stroke-white/20"
              strokeWidth={1}
            />
          </svg>
        </div>
      )}

      {/* Centered bottom legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 pt-1">
        {shiftSeries.map((sh) => {
          const isHidden = hiddenCodes.includes(sh.code);
          return (
            <button
              key={`legend-sh-${sh.code}`}
              type="button"
              onClick={() => toggleSeries(sh.code)}
              className={`inline-flex items-center gap-1.5 text-[11px] font-mono font-bold transition-opacity cursor-pointer ${
                isHidden
                  ? 'opacity-35 text-slate-400 line-through'
                  : 'text-slate-700 dark:text-slate-200 hover:opacity-80'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: sh.color }} />
              <span>{sh.label}</span>
              <span className="text-[10px] font-black text-slate-400 dark:text-gray-400">
                ({sh.count})
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

const SummaryJobdeskDonutChart: React.FC<{
  items: Array<{ code: string; name: string; color: string; count: number }>;
  periodLabel: string;
}> = ({ items, periodLabel }) => {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const total = items.reduce((s, x) => s + x.count, 0);
  const radius = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const slices = items
    .filter((x) => x.count > 0)
    .map((item) => {
      const ratio = total > 0 ? item.count / total : 0;
      const dash = ratio * circumference;
      const offset = -cumulative * circumference;
      cumulative += ratio;
      return { ...item, ratio, dash, offset };
    });

  const activeSlice = hoveredCode ? slices.find((s) => s.code === hoveredCode) : null;

  return (
    <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col justify-between space-y-4">
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#E5B800] shrink-0" />
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
              Jobdesk
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Period {periodLabel} • Distribution of active jobdesk allocations
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-gray-400">
          {total} total
        </span>
      </div>

      {total === 0 ? (
        <div className="py-14 text-center text-xs text-slate-400 italic">
          No jobdesk allocation data in this period.
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-2">
          <div className="relative w-[176px] h-[176px] shrink-0">
            <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
              <circle
                cx={90}
                cy={90}
                r={radius}
                fill="none"
                className="stroke-slate-100 dark:stroke-white/10"
                strokeWidth={strokeWidth}
              />
              {slices.map((sl) => {
                const isActive = hoveredCode === sl.code;
                return (
                  <circle
                    key={`donut-${sl.code}`}
                    cx={90}
                    cy={90}
                    r={radius}
                    fill="none"
                    stroke={sl.color}
                    strokeWidth={isActive ? strokeWidth + 4 : strokeWidth}
                    strokeDasharray={`${sl.dash} ${circumference}`}
                    strokeDashoffset={sl.offset}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredCode(sl.code)}
                    onMouseLeave={() => setHoveredCode(null)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
              <div className="text-2xl font-black font-mono text-[#0F172A] dark:text-white leading-none">
                {activeSlice ? activeSlice.count : total}
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400 mt-1">
                {activeSlice
                  ? `${activeSlice.code} (${Math.round(activeSlice.ratio * 100)}%)`
                  : 'TOTAL'}
              </div>
            </div>
          </div>

          <div className="w-full flex-1 space-y-2">
            {items.map((item) => {
              const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
              const isActive = hoveredCode === item.code;
              return (
                <div
                  key={`donut-leg-${item.code}`}
                  onMouseEnter={() => setHoveredCode(item.code)}
                  onMouseLeave={() => setHoveredCode(null)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-100 dark:bg-white/10'
                      : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="font-mono font-black text-[#0F172A] dark:text-white">
                      {item.code}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-gray-400 truncate">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono">
                    <span className="font-black text-[#0F172A] dark:text-white">{item.count}</span>
                    <span className="text-[10px] text-slate-400 dark:text-gray-500 w-9 text-right">
                      {pct}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

const SummaryAgentBarChart: React.FC<{
  items: Array<{ name: string; dotClass: string; count: number }>;
  periodLabel: string;
}> = ({ items, periodLabel }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const sorted = useMemo(
    () => [...items].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    [items]
  );
  const total = sorted.reduce((s, x) => s + x.count, 0);
  const maxVal = Math.max(1, ...sorted.map((x) => x.count));

  const chartHeight = 220;
  const padTop = 24;
  const padBottom = 42;
  const padLeft = 34;
  const padRight = 16;
  const innerH = chartHeight - padTop - padBottom;
  const barGap = 16;
  const barW = Math.min(44, Math.max(24, Math.floor(360 / Math.max(1, sorted.length))));
  const chartWidth = Math.max(360, padLeft + padRight + sorted.length * (barW + barGap));

  const yTicks = useMemo(() => {
    const step = maxVal <= 5 ? 1 : maxVal <= 20 ? 5 : Math.ceil(maxVal / 4);
    const out: number[] = [];
    for (let v = 0; v <= maxVal; v += step) out.push(v);
    if (out[out.length - 1] < maxVal) out.push(maxVal);
    return out;
  }, [maxVal]);

  return (
    <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col justify-between space-y-4">
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-[#E5B800] shrink-0" />
          <div>
            <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
              Agents
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-gray-400">
              Period {periodLabel} • Active personnel count assigned per Agent
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-gray-400">
          {total} total
        </span>
      </div>

      {sorted.length === 0 || total === 0 ? (
        <div className="py-14 text-center text-xs text-slate-400 italic">
          No agent allocation data in this period.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-5">
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-auto block select-none"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {yTicks.map((tick) => {
                const y = padTop + innerH - (tick / maxVal) * innerH;
                return (
                  <g key={`ag-yt-${tick}`}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartWidth - padRight}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-white/10"
                      strokeDasharray={tick === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="text-[9.5px] font-mono fill-slate-400 dark:fill-slate-500"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {sorted.map((item, idx) => {
                const h = item.count > 0 ? Math.max(4, (item.count / maxVal) * innerH) : 0;
                const x = padLeft + idx * (barW + barGap) + barGap / 2;
                const y = padTop + innerH - h;
                const color = AGENT_BAR_HEX_PALETTE[idx % AGENT_BAR_HEX_PALETTE.length];
                const isHov = hoveredIdx === idx;
                return (
                  <g
                    key={`ag-bar-${item.name}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={8}
                      fill={color}
                      opacity={hoveredIdx === null || isHov ? 1 : 0.55}
                      className="transition-opacity"
                    />
                    <text
                      x={x + barW / 2}
                      y={y - 6}
                      textAnchor="middle"
                      className="text-[10px] font-mono font-black fill-slate-800 dark:fill-slate-100"
                    >
                      {item.count}
                    </text>
                    <text
                      x={x + barW / 2}
                      y={chartHeight - 16}
                      textAnchor="middle"
                      className="text-[9.5px] font-mono font-bold fill-slate-600 dark:fill-slate-300"
                    >
                      {item.name.length > 9 ? `${item.name.slice(0, 8)}…` : item.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="space-y-2.5">
            {sorted.map((item, idx) => {
              const color = AGENT_BAR_HEX_PALETTE[idx % AGENT_BAR_HEX_PALETTE.length];
              const isHov = hoveredIdx === idx;
              return (
                <div
                  key={`ag-prog-${item.name}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={`space-y-1 px-2 py-1 rounded-xl transition-colors cursor-pointer ${
                    isHov ? 'bg-slate-100 dark:bg-white/10' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                      <span className="font-mono font-bold text-[#0F172A] dark:text-white truncate">
                        {item.name}
                      </span>
                    </div>
                    <span className="font-mono font-black text-[#0F172A] dark:text-white shrink-0">
                      {item.count}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${item.count > 0 ? Math.max(4, (item.count / maxVal) * 100) : 0}%`,
                        backgroundColor: color
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const Analytics: React.FC = () => {
  const { employees, schedules, shifts, jobdesks, requests, leaves, currentUser } = useAuth();

  // Role Gate: Only Admin & SPV can access Analytics
  const canAccess = currentUser?.role === 'Admin' || currentUser?.role === 'SPV';

  // Active Tab: 'employee' | 'shifting' | 'summary'
  const [activeTab, setActiveTab] = useState<'employee' | 'shifting' | 'summary'>('employee');
  const [viewLayout, setViewLayout] = useState<'card' | 'list'>('card');

  // Month Anchor (Default to current month)
  const [currentDateStr, setCurrentDateStr] = useState<string>(() => getTodayIso());
  const currentAnchorDate = useMemo(() => parseLocalDate(currentDateStr), [currentDateStr]);

  // Summary Custom Date Range
  const [summaryDateMode, setSummaryDateMode] = useState<'month' | 'custom'>('month');
  const [summaryStartDate, setSummaryStartDate] = useState<string>(() => {
    const today = parseLocalDate(getTodayIso());
    return formatLocalDateIso(new Date(today.getFullYear(), today.getMonth(), 1));
  });
  const [summaryEndDate, setSummaryEndDate] = useState<string>(() => getTodayIso());

  // Filters
  const [locationFilter, setLocationFilter] = useState<'All' | WorkLocation>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected Employee Modal Detail
  const [selectedEmpModal, setSelectedEmpModal] = useState<any | null>(null);

  // Selected Day Modal Detail
  const [selectedDayModal, setSelectedDayModal] = useState<any | null>(null);

  // Holidays & Important Days (live-synced)
  const [holidays, setHolidays] = useState<Record<string, string>>(() =>
    getStoredHolidays(currentAnchorDate.getFullYear())
  );
  const [importantDays, setImportantDays] = useState<Record<string, string>>(() =>
    getStoredImportantDays()
  );

  React.useEffect(() => {
    const yr = currentAnchorDate.getFullYear();
    setHolidays(getStoredHolidays(yr));
    setImportantDays(getStoredImportantDays());
    syncIndonesianHolidaysForYear(yr);
    const onUpdated = () => setHolidays(getStoredHolidays(yr));
    const onImportantUpdated = () => setImportantDays(getStoredImportantDays());
    window.addEventListener('cms_holidays_updated', onUpdated);
    window.addEventListener('cms_important_days_updated', onImportantUpdated);
    return () => {
      window.removeEventListener('cms_holidays_updated', onUpdated);
      window.removeEventListener('cms_important_days_updated', onImportantUpdated);
    };
  }, [currentAnchorDate]);

  // Helper to check if a shift is Off / Leave
  const isOffShift = (shiftCode: string): boolean => isOffShiftCode(shiftCode, shifts);

  // Month navigation
  const handleNavigateMonth = (direction: 'prev' | 'next') => {
    const cur = new Date(currentAnchorDate);
    cur.setMonth(cur.getMonth() + (direction === 'next' ? 1 : -1));
    setCurrentDateStr(formatLocalDateIso(cur));
  };

  const currentYear = currentAnchorDate.getFullYear();
  const currentMonth = currentAnchorDate.getMonth(); // 0-indexed
  const monthName = currentAnchorDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  // Generate all days in the current month
  const daysInMonth = useMemo(() => {
    const totalDays = new Date(currentYear, currentMonth + 1, 0).getDate();
    const list = [];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const fullDayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    for (let i = 1; i <= totalDays; i++) {
      const d = new Date(currentYear, currentMonth, i);
      const iso = formatLocalDateIso(d);
      const dayIdx = d.getDay();
      const isSunday = dayIdx === 0;
      const holidayName = holidays[iso] || null;
      const importantName = !holidayName ? importantDays[iso] || null : null;

      list.push({
        iso,
        dayNumber: i,
        dayName: dayNames[dayIdx],
        fullDayName: fullDayNames[dayIdx],
        isSunday,
        isHoliday: Boolean(holidayName),
        holidayName,
        isImportant: Boolean(importantName),
        importantName,
        isOffDay: isSunday || Boolean(holidayName),
        isToday: iso === getTodayIso()
      });
    }
    return list;
  }, [currentYear, currentMonth, holidays, importantDays]);

  // Helper: normalize hub location comparison (Badung / Denpasar)
  const matchesHubLocation = (loc: string | undefined | null, target: 'All' | WorkLocation): boolean => {
    if (target === 'All') return true;
    const norm = (loc || '').trim().toLowerCase();
    if (!norm) return false;
    if (target === 'Denpasar') return norm === 'denpasar' || norm === 'dps';
    if (target === 'Badung') return norm === 'badung' || norm === 'bdg';
    return norm === String(target).toLowerCase();
  };

  // Filter schedules strictly for the selected month and location
  const monthSchedules = useMemo(() => {
    const startIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-01`;
    const totalDays = new Date(currentYear, currentMonth + 1, 0).getDate();
    const endIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(totalDays).padStart(2, '0')}`;

    const empLocationMap = new Map<string, string>();
    employees.forEach((e) => {
      if (e.defaultLocation) {
        if (e.id) empLocationMap.set(e.id, e.defaultLocation);
        if (e.employeeNo) empLocationMap.set(e.employeeNo, e.defaultLocation);
      }
    });

    return schedules.filter((s) => {
      if (s.date < startIso || s.date > endIso) return false;
      if (locationFilter !== 'All') {
        const effectiveLoc =
          s.location ||
          (s.employeeId ? empLocationMap.get(s.employeeId) : undefined) ||
          (s.employeeCode ? empLocationMap.get(s.employeeCode) : undefined);
        if (!matchesHubLocation(effectiveLoc, locationFilter)) return false;
      }
      return true;
    });
  }, [schedules, employees, currentYear, currentMonth, locationFilter]);

  // Unique agents discovered from schedules & custom storage
  const allAgents = useMemo(() => {
    const set = new Set<string>();
    try {
      const saved = localStorage.getItem('ctso_cms_custom_agents');
      if (saved) {
        JSON.parse(saved).forEach((a: string) => set.add(a));
      }
    } catch (e) {}
    monthSchedules.forEach((s) => {
      if (s.agent) set.add(s.agent);
    });
    return Array.from(set).sort();
  }, [monthSchedules]);

  // ==========================================
  // SECTION 1: EMPLOYEE ANALYSIS DATA
  // ==========================================
  const employeeAnalysisData = useMemo(() => {
    const hasAssignmentInHub = (emp: (typeof employees)[number]) =>
      monthSchedules.some(
        (s) =>
          s.employeeId === emp.id ||
          s.employeeId === emp.employeeNo ||
          s.employeeCode === emp.employeeNo ||
          (s.employeeName && emp.name && s.employeeName.trim().toLowerCase() === emp.name.trim().toLowerCase())
      );

    const relevantEmployees = employees
      .filter((emp) => {
        if (locationFilter !== 'All') {
          const isDefaultHub = matchesHubLocation(emp.defaultLocation, locationFilter);
          if (!isDefaultHub && !hasAssignmentInHub(emp)) return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          return (
            emp.name.toLowerCase().includes(q) ||
            emp.employeeNo.toLowerCase().includes(q) ||
            (emp.role || '').toLowerCase().includes(q) ||
            (emp.teamName || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));

    return relevantEmployees.map((emp) => {
      // Find all assignments for this employee in the month
      const empAssignments = monthSchedules.filter(
        (s) =>
          s.employeeId === emp.id ||
          s.employeeId === emp.employeeNo ||
          s.employeeCode === emp.employeeNo ||
          (s.employeeName && emp.name && s.employeeName.trim().toLowerCase() === emp.name.trim().toLowerCase())
      );

      // 1. Shift breakdown: count per shift code
      const shiftCounts: Record<string, number> = {};
      let totalWorkingShifts = 0;
      let totalOffShifts = 0;

      empAssignments.forEach((s) => {
        const code = s.shiftCode || 'UNKNOWN';
        shiftCounts[code] = (shiftCounts[code] || 0) + 1;
        if (isOffShift(code)) {
          totalOffShifts++;
        } else {
          totalWorkingShifts++;
        }
      });

      // Auto-detect implicit OFF on Sundays & Public Holidays when no explicit schedule is deployed
      if (
        emp.status !== 'inactive' &&
        (locationFilter === 'All' || matchesHubLocation(emp.defaultLocation, locationFilter))
      ) {
        const assignedDates = new Set(empAssignments.map((s) => s.date));
        daysInMonth.forEach((day) => {
          if (day.isOffDay && !assignedDates.has(day.iso)) {
            shiftCounts['OFF'] = (shiftCounts['OFF'] || 0) + 1;
            totalOffShifts++;
          }
        });
      }

      // 2. Jobdesk & Agent breakdown: count per jobdesk code and per agent
      const jobdeskCounts: Record<string, number> = {};
      let unassignedJobdeskCount = 0;
      const agentCounts: Record<string, number> = {};
      let unassignedAgentCount = 0;

      empAssignments.forEach((s) => {
        if (!isOffShift(s.shiftCode)) {
          if (s.jobdeskCode) {
            jobdeskCounts[s.jobdeskCode] = (jobdeskCounts[s.jobdeskCode] || 0) + 1;
          } else {
            unassignedJobdeskCount++;
          }
          const ag = (s.agent || '').trim();
          if (ag) {
            agentCounts[ag] = (agentCounts[ag] || 0) + 1;
          } else {
            unassignedAgentCount++;
          }
        }
      });

      // 3. Kerja di hari libur: count working on public holiday or Sunday
      let holidayWorkCount = 0;
      let sundayWorkCount = 0;
      const holidayWorkAssignments: any[] = [];

      empAssignments.forEach((s) => {
        if (!isOffShift(s.shiftCode)) {
          const dayDate = parseLocalDate(s.date);
          const isSunday = dayDate.getDay() === 0;
          const holidayName = holidays[s.date];

          if (holidayName || isSunday) {
            if (holidayName) holidayWorkCount++;
            if (isSunday && !holidayName) sundayWorkCount++;

            holidayWorkAssignments.push({
              ...s,
              holidayReason: holidayName ? `Public Holiday: ${holidayName}` : 'Sunday (Weekend Rest)'
            });
          }
        }
      });

      const totalWorkOnHolidays = holidayWorkCount + sundayWorkCount;

      return {
        employee: emp,
        empAssignments,
        shiftCounts,
        totalWorkingShifts,
        totalOffShifts,
        jobdeskCounts,
        unassignedJobdeskCount,
        agentCounts,
        unassignedAgentCount,
        totalWorkOnHolidays,
        holidayWorkCount,
        sundayWorkCount,
        holidayWorkAssignments
      };
    });
  }, [employees, monthSchedules, locationFilter, searchQuery, holidays, shifts, daysInMonth]);

  // ==========================================
  // SECTION 2: DAILY SHIFTING ANALYSIS DATA
  // ==========================================
  const dailyShiftingData = useMemo(() => {
    const activeScopedEmployees = employees.filter(
      (emp) =>
        emp.status !== 'inactive' &&
        (locationFilter === 'All' || emp.defaultLocation === locationFilter)
    );

    return daysInMonth.map((day) => {
      const explicitDayAssignments = monthSchedules.filter((s) => s.date === day.iso);

      // Auto-detect implicit OFF on Sundays & Public Holidays for active employees without an explicit assignment
      const dayAssignments = [...explicitDayAssignments];
      if (day.isOffDay) {
        activeScopedEmployees.forEach((emp) => {
          const hasExplicit = explicitDayAssignments.some(
            (s) =>
              s.employeeId === emp.id ||
              s.employeeId === emp.employeeNo ||
              s.employeeCode === emp.employeeNo
          );
          if (!hasExplicit) {
            dayAssignments.push({
              id: `auto_off_${day.iso}_${emp.id}`,
              employeeId: emp.id,
              employeeName: emp.name,
              employeeCode: emp.employeeNo,
              date: day.iso,
              shiftCode: 'OFF',
              location: emp.defaultLocation,
              publicationStatus: 'Published'
            });
          }
        });
      }

      // 1. Jumlah per kode shifting setiap hari
      const shiftCounts: Record<string, number> = {};
      let totalWorking = 0;
      let totalOff = 0;

      dayAssignments.forEach((s) => {
        const code = s.shiftCode || 'UNKNOWN';
        shiftCounts[code] = (shiftCounts[code] || 0) + 1;
        if (isOffShift(code)) {
          totalOff++;
        } else {
          totalWorking++;
        }
      });

      // 2. Jumlah per kode jobdesk tiap hari
      const jobdeskCounts: Record<string, number> = {};
      let unassignedJobdesk = 0;

      dayAssignments.forEach((s) => {
        if (!isOffShift(s.shiftCode)) {
          if (s.jobdeskCode) {
            jobdeskCounts[s.jobdeskCode] = (jobdeskCounts[s.jobdeskCode] || 0) + 1;
          } else {
            unassignedJobdesk++;
          }
        }
      });

      // 3. Jumlah per agent tiap hari
      const agentCounts: Record<string, number> = {};
      let unassignedAgent = 0;

      dayAssignments.forEach((s) => {
        if (!isOffShift(s.shiftCode)) {
          if (s.agent) {
            agentCounts[s.agent] = (agentCounts[s.agent] || 0) + 1;
          } else {
            unassignedAgent++;
          }
        }
      });

      return {
        ...day,
        dayAssignments,
        totalStaff: dayAssignments.length,
        totalWorking,
        totalOff,
        shiftCounts,
        jobdeskCounts,
        unassignedJobdesk,
        agentCounts,
        unassignedAgent
      };
    });
  }, [daysInMonth, monthSchedules, shifts, employees, locationFilter]);

  // Overall KPIs for Top Cards (+ Month-over-Month comparison)
  const kpis = useMemo(() => {
    const totalWorkingShiftsMonth = employeeAnalysisData.reduce((acc, e) => acc + e.totalWorkingShifts, 0);
    const totalHolidayWorkMonth = employeeAnalysisData.reduce((acc, e) => acc + e.totalWorkOnHolidays, 0);
    const activeStaffCount = employeeAnalysisData.length;
    const avgShiftsPerStaff = activeStaffCount > 0 ? (totalWorkingShiftsMonth / activeStaffCount).toFixed(1) : '0';

    const prevDate = new Date(currentYear, currentMonth - 1, 1);
    const prevPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const prevMonthWorking = schedules.filter(
      (s) => s.date.startsWith(prevPrefix) && !isOffShift(s.shiftCode)
    ).length;
    const workingMoMDelta = totalWorkingShiftsMonth - prevMonthWorking;

    return {
      activeStaffCount,
      totalWorkingShiftsMonth,
      totalHolidayWorkMonth,
      avgShiftsPerStaff,
      prevMonthWorking,
      workingMoMDelta
    };
  }, [employeeAnalysisData, currentYear, currentMonth, schedules, shifts]);

  // Export CSV Handler
  const handleExportCSV = () => {
    if (activeTab === 'employee') {
      const headers = [
        'Employee Name',
        'Employee ID',
        'Position',
        'Location',
        'Total Working Shifts',
        'Total Off Days',
        'Holiday Work (Total)',
        'Public Holiday Work',
        'Sunday Work',
        ...shifts.map((s) => `Shift ${s.code}`),
        ...jobdesks.map((j) => `Jobdesk ${j.code}`),
        'Jobdesk Unassigned'
      ];

      const rows = employeeAnalysisData.map((d) => [
        `"${d.employee.name}"`,
        d.employee.employeeNo,
        `"${d.employee.role || d.employee.level || '-'}"`,
        d.employee.defaultLocation || 'Badung',
        d.totalWorkingShifts,
        d.totalOffShifts,
        d.totalWorkOnHolidays,
        d.holidayWorkCount,
        d.sundayWorkCount,
        ...shifts.map((s) => d.shiftCounts[s.code] || 0),
        ...jobdesks.map((j) => d.jobdeskCounts[j.code] || 0),
        d.unassignedJobdeskCount
      ]);

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `Employee_Analytics_${currentYear}_${currentMonth + 1}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else if (activeTab === 'shifting') {
      const headers = [
        'Date',
        'Day',
        'Holiday Status',
        'Total Working Staff',
        'Total Off Days',
        ...shifts.map((s) => `Shift ${s.code}`),
        ...jobdesks.map((j) => `Jobdesk ${j.code}`),
        'Unassigned Jobdesk',
        ...allAgents.map((a) => `Agent ${a}`),
        'No Agent'
      ];

      const rows = dailyShiftingData.map((d) => [
        d.iso,
        d.fullDayName,
        d.holidayName
          ? `Holiday (${d.holidayName})`
          : d.importantName
          ? `Important Day (${d.importantName})`
          : d.isSunday
          ? 'Sunday'
          : 'Workday',
        d.totalWorking,
        d.totalOff,
        ...shifts.map((s) => d.shiftCounts[s.code] || 0),
        ...jobdesks.map((j) => d.jobdeskCounts[j.code] || 0),
        d.unassignedJobdesk,
        ...allAgents.map((a) => d.agentCounts[a] || 0),
        d.unassignedAgent
      ]);

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `Daily_Shifting_Analytics_${currentYear}_${currentMonth + 1}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  if (!canAccess) {
    return (
      <div className="bg-white dark:bg-[#18181A] p-8 sm:p-12 rounded-3xl border border-slate-200/80 dark:border-white/10 text-center max-w-lg mx-auto mt-12 shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/40 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-black text-[#0F172A] dark:text-white">Access Restricted</h2>
        <p className="text-xs text-slate-500 dark:text-gray-400 mt-2 leading-relaxed">
          Only users with the <strong>Admin</strong> or <strong>Supervisor (SPV)</strong> role are allowed to access the analytics page.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white dark:bg-[#18181A] p-5 sm:p-6 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#0F172A] dark:text-[#F2F4F7] tracking-tight">
            Employee & Schedule Analytics
          </h1>
          <p className="text-xs text-slate-600 dark:text-gray-300 mt-0.5">
            Monitor employee shift workload, jobdesk code allocation, and holiday work.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Month Navigation Control */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-white/5">
            <button
              type="button"
              onClick={() => handleNavigateMonth('prev')}
              aria-label="Previous month"
              className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 px-2 text-xs font-bold text-[#202020] dark:text-white capitalize min-w-[140px] justify-center">
              <div className="w-6 h-6 rounded-lg bg-[#FFE160]/25 text-[#202020] dark:text-[#FFD416] flex items-center justify-center shrink-0">
                <Calendar className="w-3.5 h-3.5 text-[#202020] dark:text-[#FFD416]" />
              </div>
              <span>{monthName}</span>
            </div>
            <button
              type="button"
              onClick={() => handleNavigateMonth('next')}
              aria-label="Next month"
              className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Location Hub Filter */}
          <div
            className="flex items-center p-1 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-100/80 dark:bg-white/5 text-xs"
            role="group"
            aria-label="Hub Location Filter"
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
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

          {/* Print / Save PDF */}
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/5 text-slate-700 dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer print:hidden"
            title="Print or Save Analytics Report as PDF"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" />
            <span>Print / PDF</span>
          </button>

          {/* Export CSV */}
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/20 bg-transparent hover:bg-slate-50 dark:hover:bg-white/5 text-slate-700 dark:text-gray-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer print:hidden"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 dark:text-gray-400" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Row (4 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Karyawan Teranalisis */}
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Employees Analyzed</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
              {kpis.activeStaffCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
              Employees covered across {locationFilter === 'All' ? 'all hubs' : locationFilter}
            </div>
          </div>
        </div>

        {/* 2. Total Shift Kerja */}
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Total Active Working Days</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
                {kpis.totalWorkingShiftsMonth}
              </span>
              {kpis.prevMonthWorking > 0 && (
                <span
                  className={`text-[10.5px] font-mono font-bold ${
                    kpis.workingMoMDelta > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : kpis.workingMoMDelta < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-400'
                  }`}
                >
                  {kpis.workingMoMDelta > 0 ? `+${kpis.workingMoMDelta}` : kpis.workingMoMDelta} vs prev mo
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
              Active duty shifts (excluding OFF/Leave)
            </div>
          </div>
        </div>

        {/* 3. Kerja di Hari Libur */}
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Holiday Duty</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
              {kpis.totalHolidayWorkMonth}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
              Workdays falling on Sundays / Public Holidays
            </div>
          </div>
        </div>

        {/* 4. Rata-rata Shift per Karyawan */}
        <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-slate-600 dark:text-gray-300">Avg Shifts / Employee</span>
            <div className="w-8 h-8 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/40 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-black text-[#0F172A] dark:text-white font-mono tracking-tight">
              {kpis.avgShiftsPerStaff} <span className="text-xs font-normal text-slate-500">shifts/mo</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-gray-400 mt-1">
              Operational workload balance
            </div>
          </div>
        </div>
      </div>

      {/* Main Tabs Switcher */}
      <div className="bg-white dark:bg-[#18181A] p-2 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'employee' as const, label: 'Employees', icon: Users },
            { id: 'shifting' as const, label: 'Schedule', icon: CalendarDays },
            { id: 'summary' as const, label: 'Summary', icon: BarChart3 }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-[#111111] text-[#F9C900] dark:bg-[#F9C900] dark:text-[#111111] shadow-xs'
                    : 'text-slate-600 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === 'summary' && (
          <div className="flex flex-wrap items-center gap-2">
            {summaryDateMode === 'custom' && (
              <>
                <ModernDatePicker
                  value={summaryStartDate}
                  onChange={(d) => {
                    setSummaryStartDate(d);
                    if (d > summaryEndDate) setSummaryEndDate(d);
                  }}
                  compact
                  align="right"
                />
                <span className="text-[11px] font-bold text-slate-400">–</span>
                <ModernDatePicker
                  value={summaryEndDate}
                  minDate={summaryStartDate}
                  onChange={setSummaryEndDate}
                  compact
                  align="right"
                />
                <div className="flex items-center gap-1">
                  {[
                    { label: '7D', days: 7 },
                    { label: '14D', days: 14 },
                    { label: '30D', days: 30 }
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const end = parseLocalDate(getTodayIso());
                        const start = new Date(end);
                        start.setDate(start.getDate() - (preset.days - 1));
                        setSummaryStartDate(formatLocalDateIso(start));
                        setSummaryEndDate(formatLocalDateIso(end));
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/10 text-[11px] font-bold text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              onClick={() =>
                setSummaryDateMode((prev) => (prev === 'custom' ? 'month' : 'custom'))
              }
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                summaryDateMode === 'custom'
                  ? 'bg-[#F9C900] text-[#111111]'
                  : 'border border-slate-200 dark:border-white/15 text-slate-600 dark:text-gray-300 hover:text-[#0F172A] dark:hover:text-white'
              }`}
              title={
                summaryDateMode === 'custom'
                  ? 'Click to return to main month'
                  : 'Enable custom date range'
              }
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Custom Date</span>
            </button>
          </div>
        )}

        {(activeTab === 'employee' || activeTab === 'shifting') && (
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'employee' && (
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search employee, Employee ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 pr-2.5 h-8 text-xs rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 text-slate-800 dark:text-white placeholder-slate-400 w-44 sm:w-56 focus:outline-none focus:ring-1 focus:ring-[#F9C900]"
                />
              </div>
            )}

            <div
              role="group"
              aria-label="View option"
              className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/10"
            >
              <button
                type="button"
                onClick={() => setViewLayout('card')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewLayout === 'card'
                    ? 'bg-white dark:bg-[#18181A] text-[#111111] dark:text-[#F9C900] shadow-2xs'
                    : 'text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Card View"
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Card</span>
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('list')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewLayout === 'list'
                    ? 'bg-white dark:bg-[#18181A] text-[#111111] dark:text-[#F9C900] shadow-2xs'
                    : 'text-slate-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="List View"
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* TAB 1: EMPLOYEE CARD VIEW (Per Employee)                 */}
      {/* ======================================================== */}
      {activeTab === 'employee' && (() => {
        const workingShiftsMaster = sortShiftsByOperationalOrder(
          shifts.filter((s) => !s.isOff && !isOffShiftCode(s.code, shifts))
        );
        return (
          <div className="space-y-4">
            {employeeAnalysisData.length === 0 ? (
              <div className="bg-white dark:bg-[#18181A] p-12 rounded-2xl border border-slate-200/80 dark:border-white/10 text-center text-xs text-slate-500 italic shadow-xs">
                No employees match the filter criteria.
              </div>
            ) : viewLayout === 'list' ? (
              <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-white/[0.04] border-b border-slate-200 dark:border-white/10 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                      <tr>
                        <th className="py-3 px-4 whitespace-nowrap">Employee</th>
                        <th className="py-3 px-3 text-center whitespace-nowrap">Working Days</th>
                        <th className="py-3 px-3 text-center whitespace-nowrap">Off</th>
                        <th className="py-3 px-3 text-center whitespace-nowrap">Holiday Work</th>
                        {workingShiftsMaster.map((sh) => (
                          <th key={`emp-th-${sh.code}`} className="py-3 px-2.5 text-center whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: sh.color || '#0284C7' }}
                              />
                              <span>{sh.code}</span>
                            </span>
                          </th>
                        ))}
                        <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {employeeAnalysisData.map((d) => {
                        const emp = d.employee;
                        return (
                          <tr
                            key={`emp-row-${emp.id}`}
                            onClick={() => setSelectedEmpModal(d)}
                            className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
                          >
                            <td className="py-3 px-4">
                              {(() => {
                                const av = getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees);
                                return (
                                  <div className="flex items-center gap-2.5">
                                    <span
                                      style={{ backgroundColor: av.bg, color: av.text }}
                                      className="w-7 h-7 rounded-full text-[10px] font-black flex items-center justify-center shrink-0"
                                    >
                                      {getAvatarInitials(emp.name, 'EM')}
                                    </span>
                                    <div>
                                      <div className="font-bold text-[#0F172A] dark:text-white">{emp.name}</div>
                                      <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400 flex items-center gap-1.5">
                                        <span>{emp.employeeNo}</span>
                                        {(emp.role || emp.level) && (
                                          <>
                                            <span>&bull;</span>
                                            <span>{emp.role || emp.level}</span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-black text-[#0F172A] dark:text-white">
                              {d.totalWorkingShifts}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-bold text-slate-600 dark:text-gray-300">
                              {d.totalOffShifts}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-bold text-slate-600 dark:text-gray-300">
                              {d.totalWorkOnHolidays}
                            </td>
                            {workingShiftsMaster.map((sh) => {
                              const cnt = d.shiftCounts[sh.code] || 0;
                              return (
                                <td
                                  key={`emp-td-${emp.id}-${sh.code}`}
                                  className={`py-3 px-2.5 text-center font-mono ${
                                    cnt > 0
                                      ? 'font-bold text-[#0F172A] dark:text-white'
                                      : 'text-slate-300 dark:text-neutral-600'
                                  }`}
                                >
                                  {cnt}
                                </td>
                              );
                            })}
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedEmpModal(d);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 lg:gap-5">
                {employeeAnalysisData.map((d) => {
                  const emp = d.employee;
                  const linePoints = workingShiftsMaster.map((sh) => ({
                    code: sh.code,
                    name: sh.name,
                    count: d.shiftCounts[sh.code] || 0,
                    color: sh.color || '#4F46E5'
                  }));
                  const jobdeskEntries = jobdesks
                    .map((jd) => ({ jd, count: d.jobdeskCounts[jd.code] || 0 }))
                    .filter((x) => x.count > 0);
                  const agentEntries = Object.entries(d.agentCounts)
                    .filter(([, count]) => count > 0)
                    .sort(([a], [b]) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' }));

                  return (
                    <div
                      key={emp.id}
                      className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs hover:border-slate-300 dark:hover:border-white/20 transition-all flex flex-col gap-3.5"
                    >
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-2">
                        {(() => {
                          const av = getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees);
                          return (
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                style={{ backgroundColor: av.bg, color: av.text }}
                                className="w-8 h-8 rounded-full text-[10px] font-black flex items-center justify-center shrink-0"
                              >
                                {getAvatarInitials(emp.name, 'EM')}
                              </span>
                              <div className="min-w-0">
                                <h3 className="text-sm font-black text-[#0F172A] dark:text-white truncate">
                                  {emp.name}
                                </h3>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-gray-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  <span>{emp.employeeNo}</span>
                                  {(emp.role || emp.level) && (
                                    <>
                                      <span>&bull;</span>
                                      <span>{emp.role || emp.level}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => setSelectedEmpModal(d)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 text-[11px] font-bold transition-colors shrink-0 cursor-pointer"
                        >
                          Details
                        </button>
                      </div>

                      {/* 3-Box Summary: Hari Kerja | Libur | Kerja di Hari Libur */}
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
                          <div className="text-base font-black font-mono text-[#0F172A] dark:text-white leading-none">
                            {d.totalWorkingShifts}
                          </div>
                          <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">Working Days</div>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
                          <div className="text-base font-black font-mono text-[#0F172A] dark:text-white leading-none">
                            {d.totalOffShifts}
                          </div>
                          <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">Off</div>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
                          <div className="text-base font-black font-mono text-[#0F172A] dark:text-white leading-none">
                            {d.totalWorkOnHolidays}
                          </div>
                          <div className="text-[10px] font-bold text-slate-500 dark:text-gray-400 mt-1">
                            Holiday Work
                          </div>
                        </div>
                      </div>

                      {/* Line Chart: Perbandingan Shift Kerja Sebulan */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-gray-400">
                          <span className="flex items-center gap-1">
                            <TrendingUp className="w-3 h-3 text-[#E5B800] dark:text-[#F9C900]" />
                            <span>Shift Comparison ({monthName})</span>
                          </span>
                        </div>
                        <EmployeeShiftLineChart empId={emp.id} points={linePoints} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* TAB 2: DAILY SHIFTING ANALYSIS VIEW                     */}
      {/* ======================================================== */}
      {activeTab === 'shifting' && (() => {
        const workingShiftsMaster = sortShiftsByOperationalOrder(
          shifts.filter((s) => !s.isOff && !isOffShiftCode(s.code, shifts))
        );
        const hasAgents = allAgents.length > 0;
        const visibleDays = dailyShiftingData;

        return (
          <div className="space-y-4">
            {/* Daily Shifting: Card View or List View */}
            {visibleDays.length === 0 ? (
              <div className="bg-white dark:bg-[#18181A] p-12 rounded-2xl border border-slate-200/80 dark:border-white/10 text-center text-xs text-slate-400 italic shadow-xs">
                No active schedules for this month.
              </div>
            ) : viewLayout === 'list' ? (
              <div className="bg-white dark:bg-[#18181A] rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-white/[0.04] border-b border-slate-200 dark:border-white/10 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                      <tr>
                        <th className="py-3 px-4 whitespace-nowrap">Date</th>
                        <th className="py-3 px-3 text-center whitespace-nowrap">Active</th>
                        <th className="py-3 px-3 text-center whitespace-nowrap">Off</th>
                        {workingShiftsMaster.map((sh) => (
                          <th key={`day-th-${sh.code}`} className="py-3 px-2.5 text-center whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: sh.color || '#0284C7' }}
                              />
                              <span>{sh.code}</span>
                            </span>
                          </th>
                        ))}
                        <th className="py-3 px-3 whitespace-nowrap">Jobdesk</th>
                        {hasAgents && <th className="py-3 px-3 whitespace-nowrap">Agent</th>}
                        <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {visibleDays.map((d) => {
                        const activeJobdesks = jobdesks.filter((jd) => (d.jobdeskCounts[jd.code] || 0) > 0);
                        const activeAgents = hasAgents
                          ? allAgents.filter((ag) => (d.agentCounts[ag] || 0) > 0)
                          : [];
                        return (
                          <tr
                            key={`day-row-${d.iso}`}
                            onClick={() => setSelectedDayModal(d)}
                            className={`transition-colors cursor-pointer ${
                              d.isToday
                                ? 'bg-[#FFFDF2] dark:bg-[#232014] hover:bg-[#FEF8D6] dark:hover:bg-[#2B2718]'
                                : d.isHoliday || d.isSunday
                                ? 'bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/70 dark:hover:bg-rose-950/25'
                                : d.isImportant
                                ? 'bg-amber-50/40 dark:bg-amber-500/[0.06] hover:bg-amber-50/70 dark:hover:bg-amber-500/[0.1]'
                                : 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03]'
                            }`}
                          >
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-[#0F172A] dark:text-white">
                                  {d.fullDayName}
                                </span>
                                <span className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                                  {formatDateDMY(d.iso)}
                                </span>
                                {d.isToday && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[8.5px] font-black bg-[#F9C900] text-[#0F172A]">TODAY</span>
                                )}
                              </div>
                              {d.holidayName && (
                                <div className="mt-0.5 inline-block px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-600 text-white">
                                  {d.holidayName}
                                </div>
                              )}
                              {d.importantName && (
                                <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-400 text-[#111111]">
                                  <Bookmark className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  <span>{d.importantName}</span>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-black text-[#0F172A] dark:text-white">
                              {d.totalWorking}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-bold text-slate-600 dark:text-gray-300">
                              {d.totalOff}
                            </td>
                            {workingShiftsMaster.map((sh) => {
                              const cnt = d.shiftCounts[sh.code] || 0;
                              return (
                                <td
                                  key={`day-td-${d.iso}-${sh.code}`}
                                  className={`py-3 px-2.5 text-center font-mono ${
                                    cnt > 0
                                      ? 'font-bold text-[#0F172A] dark:text-white'
                                      : 'text-slate-300 dark:text-neutral-600'
                                  }`}
                                >
                                  {cnt}
                                </td>
                              );
                            })}
                            <td className="py-3 px-3">
                              {activeJobdesks.length > 0 ? (
                                <div className="flex flex-wrap items-center gap-1">
                                  {activeJobdesks.map((jd) => (
                                    <span
                                      key={`jd-list-${d.iso}-${jd.code}`}
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                                        getJobdeskBadgeStyle(jd.code).badge
                                      }`}
                                    >
                                      <span>{jd.code}</span>
                                      <span className="opacity-85">×{d.jobdeskCounts[jd.code]}</span>
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-300 dark:text-neutral-600">-</span>
                              )}
                            </td>
                            {hasAgents && (
                              <td className="py-3 px-3">
                                {activeAgents.length > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {activeAgents.map((ag) => (
                                      <span
                                        key={`ag-list-${d.iso}-${ag}`}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                                          getAgentPillStyle(ag).bg
                                        }`}
                                      >
                                        <span>{ag}</span>
                                        <span className="opacity-85">×{d.agentCounts[ag]}</span>
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-300 dark:text-neutral-600">-</span>
                                )}
                              </td>
                            )}
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDayModal(d);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/15 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-white/10 text-slate-600 dark:text-gray-300 text-[11px] font-bold transition-colors cursor-pointer"
                              >Details</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {visibleDays.map((d) => {
                  const isEmptyDay = d.totalWorking === 0 && d.totalOff === 0;
                  const activeJobdesks = jobdesks.filter((jd) => (d.jobdeskCounts[jd.code] || 0) > 0);
                  const activeAgents = hasAgents
                    ? allAgents.filter((ag) => (d.agentCounts[ag] || 0) > 0)
                    : [];

                  return (
                    <button
                      key={d.iso}
                      type="button"
                      onClick={() => setSelectedDayModal(d)}
                      className={`group text-left rounded-2xl border p-4 transition-all flex flex-col justify-between gap-3 cursor-pointer ${
                        d.isToday
                          ? 'bg-[#FFFDF2] dark:bg-[#232014] border-[#F9C900] ring-1 ring-[#F9C900]/40 shadow-sm'
                          : d.isHoliday || d.isSunday
                          ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-200/80 dark:border-rose-900/40 hover:border-rose-300 dark:hover:border-rose-700/60 shadow-2xs'
                          : d.isImportant
                          ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-300/70 dark:border-amber-700/50 hover:border-amber-400 shadow-2xs'
                          : isEmptyDay
                          ? 'bg-white/70 dark:bg-[#18181A]/70 border-slate-200/70 dark:border-white/10 opacity-75 hover:opacity-100 hover:border-slate-300'
                          : 'bg-white dark:bg-[#18181A] border-slate-200/80 dark:border-white/10 hover:border-[#F9C900] hover:shadow-md shadow-2xs'
                      }`}
                    >
                      {/* Top: Date Badge + Staff Counters */}
                      <div className="flex items-start justify-between gap-2.5 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 font-mono leading-none border ${
                              d.isToday
                                ? 'bg-[#F9C900] text-[#0F172A] border-[#E5B800] shadow-xs'
                                : d.isHoliday || d.isSunday
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : d.isImportant
                                ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/70 dark:border-amber-700/50'
                                : 'bg-slate-100 dark:bg-white/[0.06] text-slate-800 dark:text-gray-200 border-slate-200/80 dark:border-white/10'
                            }`}
                          >
                            <span className="text-sm font-black">{String(d.dayNumber).padStart(2, '0')}</span>
                            <span className="text-[9px] font-bold uppercase opacity-80 mt-0.5">{d.dayName}</span>
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-black text-[#0F172A] dark:text-white">
                                {d.fullDayName}
                              </span>
                              {d.isToday && (
                                <span className="px-1.5 py-0.5 rounded-md text-[8.5px] font-black bg-[#F9C900] text-[#0F172A]">TODAY</span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                              {formatDateDMY(d.iso)}
                            </div>
                            {d.holidayName && (
                              <div className="mt-0.5 inline-block px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-600 text-white truncate max-w-[160px]">
                                {d.holidayName}
                              </div>
                            )}
                            {d.importantName && (
                              <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-400 text-[#111111] max-w-[160px]">
                                <Bookmark className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{d.importantName}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-center min-w-[44px]">
                            <div className="text-xs font-black font-mono text-[#0F172A] dark:text-white leading-none">
                              {d.totalWorking}
                            </div>
                            <div className="text-[8.5px] font-bold text-slate-500 dark:text-gray-400 mt-0.5">Active</div>
                          </div>
                          <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 text-center min-w-[42px]">
                            <div className="text-xs font-black font-mono text-slate-600 dark:text-gray-300 leading-none">
                              {d.totalOff}
                            </div>
                            <div className="text-[8.5px] font-bold text-slate-400 dark:text-gray-500 mt-0.5">Off</div>
                          </div>
                        </div>
                      </div>

                      {/* Stacked Shift-Only Color Bar */}
                      {(() => {
                        const shiftTotalForBar = workingShiftsMaster.reduce(
                          (sum, sh) => sum + (d.shiftCounts[sh.code] || 0),
                          0
                        );
                        return (
                          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden flex">
                            {shiftTotalForBar > 0 &&
                              workingShiftsMaster.map((sh) => {
                                const count = d.shiftCounts[sh.code] || 0;
                                if (count <= 0) return null;
                                const pct = (count / shiftTotalForBar) * 100;
                                return (
                                  <div
                                    key={`bar-${d.iso}-${sh.code}`}
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: sh.color || '#0284C7'
                                    }}
                                    title={`Shift ${sh.code}: ${count} employees`}
                                  />
                                );
                              })}
                          </div>
                        );
                      })()}

                      {/* Ordered Shift Pills (Pagi 7 -> Pagi 8 -> Siang -> Sore -> Malam) */}
                      <div className="space-y-2 w-full">
                        <div className="grid grid-cols-5 gap-1">
                          {workingShiftsMaster.map((sh) => {
                            const count = d.shiftCounts[sh.code] || 0;
                            return (
                              <div
                                key={`pill-${d.iso}-${sh.code}`}
                                className={`px-1.5 py-1 rounded-lg text-center border transition-colors ${
                                  count > 0
                                    ? 'bg-slate-50 dark:bg-white/[0.05] border-slate-200/90 dark:border-white/15'
                                    : 'bg-transparent border-slate-100 dark:border-white/5 opacity-45'
                                }`}
                                title={`${sh.code} (${sh.name}): ${count} employees`}
                              >
                                <div className="flex items-center justify-center gap-1">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: sh.color || '#0284C7' }}
                                  />
                                  <span className="text-[9px] font-bold font-mono text-slate-600 dark:text-gray-300 truncate">
                                    {sh.code}
                                  </span>
                                </div>
                                <div className="text-[11px] font-black font-mono text-[#0F172A] dark:text-white mt-0.5 leading-none">
                                  {count}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* 2-Row Breakdown: Jobdesk & Agent (Original Brand Colors) */}
                        {(activeJobdesks.length > 0 || activeAgents.length > 0) && (
                          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-white/5">
                            {activeJobdesks.length > 0 && (
                              <div className="flex items-start gap-2">
                                <span className="w-12 shrink-0 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-gray-500">
                                  Jobdesk
                                </span>
                                <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                                  {activeJobdesks.map((jd) => (
                                    <span
                                      key={`jd-chip-${d.iso}-${jd.code}`}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shadow-2xs ${
                                        getJobdeskBadgeStyle(jd.code).badge
                                      }`}
                                    >
                                      <span>{jd.code}</span>
                                      <span className="opacity-85">×{d.jobdeskCounts[jd.code]}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {activeAgents.length > 0 && (
                              <div className="flex items-start gap-2">
                                <span className="w-12 shrink-0 pt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-gray-500">
                                  Agent
                                </span>
                                <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                                  {activeAgents.map((ag) => (
                                    <span
                                      key={`ag-chip-${d.iso}-${ag}`}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shadow-2xs ${
                                        getAgentPillStyle(ag).bg
                                      }`}
                                    >
                                      <span>{ag}</span>
                                      <span className="opacity-85">×{d.agentCounts[ag]}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Footer Link */}
                      <div className="w-full pt-2 border-t border-slate-100 dark:border-white/5 flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 dark:text-gray-500 font-medium">
                          {isEmptyDay ? 'No roster yet' : `${d.dayAssignments.length} total assignments`}
                        </span>
                        <span className="inline-flex items-center gap-0.5 font-bold text-slate-600 dark:text-gray-300 group-hover:text-[#0F172A] dark:group-hover:text-[#F9C900] transition-colors">
                          <span>View Detail Table</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* TAB 3: MONTHLY SUMMARY PAGE                              */}
      {/* ======================================================== */}
      {activeTab === 'summary' && (() => {
        const allShiftsOrdered = sortShiftsByOperationalOrder(shifts);

        // Compute daily rows for either monthly mode or custom date range
        const summaryDailyData: SummaryDailyRow[] = (() => {
          if (summaryDateMode === 'month') {
            return dailyShiftingData.map((d) => ({
              day: { iso: d.iso, dayNumber: d.dayNumber, dayName: d.dayName },
              shiftCounts: d.shiftCounts,
              jobdeskCounts: d.jobdeskCounts,
              agentCounts: d.agentCounts,
              totalWorking: d.totalWorking,
              totalOff: d.totalOff
            }));
          }
          if (!summaryStartDate || !summaryEndDate || summaryStartDate > summaryEndDate) {
            return [];
          }
          const empLocationMap = new Map<string, string>();
          employees.forEach((e) => {
            if (e.defaultLocation) {
              if (e.id) empLocationMap.set(e.id, e.defaultLocation);
              if (e.employeeNo) empLocationMap.set(e.employeeNo, e.defaultLocation);
            }
          });
          const activeScopedEmployees = employees.filter(
            (emp) =>
              emp.status !== 'inactive' &&
              (locationFilter === 'All' || matchesHubLocation(emp.defaultLocation, locationFilter))
          );
          const rangeSchedules = schedules.filter((s) => {
            if (s.date < summaryStartDate || s.date > summaryEndDate) return false;
            if (locationFilter !== 'All') {
              const effectiveLoc =
                s.location ||
                (s.employeeId ? empLocationMap.get(s.employeeId) : undefined) ||
                (s.employeeCode ? empLocationMap.get(s.employeeCode) : undefined);
              if (!matchesHubLocation(effectiveLoc, locationFilter)) return false;
            }
            return true;
          });

          const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const rows: SummaryDailyRow[] = [];
          const cur = parseLocalDate(summaryStartDate);
          const end = parseLocalDate(summaryEndDate);
          let guard = 0;
          while (cur <= end && guard < 366) {
            guard++;
            const iso = formatLocalDateIso(cur);
            const dayIdx = cur.getDay();
            const isSunday = dayIdx === 0;
            const isOffDay = isSunday || Boolean(holidays[iso]);
            const explicitDayAssignments = rangeSchedules.filter((s) => s.date === iso);
            const dayAssignments = [...explicitDayAssignments];
            if (isOffDay) {
              activeScopedEmployees.forEach((emp) => {
                const hasExplicit = explicitDayAssignments.some(
                  (s) =>
                    s.employeeId === emp.id ||
                    s.employeeId === emp.employeeNo ||
                    s.employeeCode === emp.employeeNo
                );
                if (!hasExplicit) {
                  dayAssignments.push({
                    id: `auto_off_${iso}_${emp.id}`,
                    employeeId: emp.id,
                    employeeName: emp.name,
                    employeeCode: emp.employeeNo,
                    date: iso,
                    shiftCode: 'OFF',
                    location: emp.defaultLocation,
                    publicationStatus: 'Published'
                  });
                }
              });
            }

            const shiftCounts: Record<string, number> = {};
            const jobdeskCounts: Record<string, number> = {};
            const agentCounts: Record<string, number> = {};
            let totalWorking = 0;
            let totalOff = 0;

            dayAssignments.forEach((s) => {
              const code = s.shiftCode || 'UNKNOWN';
              shiftCounts[code] = (shiftCounts[code] || 0) + 1;
              if (isOffShift(code)) {
                totalOff++;
              } else {
                totalWorking++;
                if (s.jobdeskCode) {
                  jobdeskCounts[s.jobdeskCode] = (jobdeskCounts[s.jobdeskCode] || 0) + 1;
                }
                if (s.agent) {
                  agentCounts[s.agent] = (agentCounts[s.agent] || 0) + 1;
                }
              }
            });

            rows.push({
              day: { iso, dayNumber: cur.getDate(), dayName: dayNames[dayIdx] },
              shiftCounts,
              jobdeskCounts,
              agentCounts,
              totalWorking,
              totalOff
            });
            cur.setDate(cur.getDate() + 1);
          }
          return rows;
        })();

        const summaryPeriodLabel =
          summaryDateMode === 'custom'
            ? `${formatDateDMY(summaryStartDate)} – ${formatDateDMY(summaryEndDate)}`
            : monthName;

        const shiftSummary = allShiftsOrdered.map((sh) => ({
          code: sh.code,
          label: sh.code === 'OFF' ? 'Day Off' : sh.code,
          name: sh.name,
          color: sh.color || (sh.code === 'OFF' ? '#94A3B8' : '#0284C7'),
          count: summaryDailyData.reduce((s, d) => s + (d.shiftCounts[sh.code] || 0), 0)
        }));

        const jobdeskSummary = jobdesks.map((jd) => ({
          code: jd.code,
          name: jd.name,
          color: jd.color || '#0284C7',
          count: summaryDailyData.reduce((s, d) => s + (d.jobdeskCounts[jd.code] || 0), 0)
        }));

        const agentSummary = allAgents.map((ag) => ({
          name: ag,
          dotClass: getAgentPillStyle(ag).dot,
          count: summaryDailyData.reduce((s, d) => s + (d.agentCounts[ag] || 0), 0)
        }));

        // Horizontal bar data: top employees by requests (Shift Change, Shift Swap, Leave, Sick, Permit)
        const anchorYear = currentAnchorDate.getFullYear();
        const anchorMonthStr = String(currentAnchorDate.getMonth() + 1).padStart(2, '0');
        const periodStart =
          summaryDateMode === 'custom'
            ? summaryStartDate
            : `${anchorYear}-${anchorMonthStr}-01`;
        const periodEnd =
          summaryDateMode === 'custom'
            ? summaryEndDate
            : `${anchorYear}-${anchorMonthStr}-31`;

        const reqStatsMap = new Map<
          string,
          { name: string; changeShift: number; shiftSwap: number; leave: number; sick: number; permit: number; total: number }
        >();
        const ensureEmpBucket = (empId?: string, empName?: string) => {
          const matchedEmp = employees.find(
            (e) =>
              (empId && (e.id === empId || e.employeeNo === empId)) ||
              (empName && e.name.trim().toLowerCase() === empName.trim().toLowerCase())
          );
          if (locationFilter !== 'All' && matchedEmp && !matchesHubLocation(matchedEmp.defaultLocation, locationFilter)) {
            return null;
          }
          const key = matchedEmp?.id || (empId || empName || 'unknown').trim().toLowerCase();
          const label = matchedEmp?.name || empName || empId || 'Unknown';
          if (!reqStatsMap.has(key)) {
            reqStatsMap.set(key, { name: label, changeShift: 0, shiftSwap: 0, leave: 0, sick: 0, permit: 0, total: 0 });
          }
          return reqStatsMap.get(key)!;
        };

        requests.forEach((r) => {
          if (!r.workDate || r.workDate < periodStart || r.workDate > periodEnd) return;
          const bucket = ensureEmpBucket(r.requesterEmployeeId, r.requesterName);
          if (!bucket) return;
          if (r.requestType === 'Shift Exchange') bucket.shiftSwap += 1;
          else bucket.changeShift += 1;
          bucket.total += 1;
        });

        leaves.forEach((lv) => {
          const sDate = lv.startDate || '';
          const eDate = lv.endDate || sDate;
          if (!sDate || eDate < periodStart || sDate > periodEnd) return;
          const bucket = ensureEmpBucket(lv.employeeId, lv.employeeName);
          if (!bucket) return;
          const t = (lv.type || '').toLowerCase();
          if (t.includes('sakit') || t.includes('sick')) bucket.sick += 1;
          else if (t.includes('ijin') || t.includes('izin') || t.includes('permit')) bucket.permit += 1;
          else bucket.leave += 1;
          bucket.total += 1;
        });

        const employeeRequestRanking = Array.from(reqStatsMap.values())
          .filter((item) => item.total > 0)
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
        const maxReqTotal = employeeRequestRanking[0]?.total || 1;

        return (
          <div className="space-y-4">
            {/* Schedule Line Chart (Full Width) */}
            <SummaryShiftLineChart
              dailyData={summaryDailyData}
              shiftSeries={shiftSummary}
              periodLabel={summaryPeriodLabel}
            />

            {/* Jobdesk Donut & Agents Bar + Progress (50/50) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SummaryJobdeskDonutChart items={jobdeskSummary} periodLabel={summaryPeriodLabel} />
              <SummaryAgentBarChart items={agentSummary} periodLabel={summaryPeriodLabel} />
            </div>

            {/* Employee Requests & Leaves Horizontal Bar Chart */}
            <div className="bg-white dark:bg-[#18181A] p-5 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#E5B800]" />
                  <div>
                    <h3 className="text-sm font-black text-[#0F172A] dark:text-white">
                      Most Employee Requests &amp; Leaves
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400">
                      Period {summaryPeriodLabel} • Ranked by total Shift Request, Shift Swap, Leave, Sick &amp; Permit
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-slate-600 dark:text-gray-300">
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#3B82F6]" />Shift Request</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#8B5CF6]" />Shift Swap</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B]" />Leave</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#F43F5E]" />Sick</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-[#10B981]" />Permit</span>
                </div>
              </div>

              {employeeRequestRanking.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 italic">
                  No shift requests or leave records in this period.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                  {employeeRequestRanking.map((row) => {
                    const segs = [
                      { key: 'changeShift', label: 'Shift Request', val: row.changeShift, color: '#3B82F6' },
                      { key: 'shiftSwap', label: 'Shift Swap', val: row.shiftSwap, color: '#8B5CF6' },
                      { key: 'leave', label: 'Leave', val: row.leave, color: '#F59E0B' },
                      { key: 'sick', label: 'Sick', val: row.sick, color: '#F43F5E' },
                      { key: 'permit', label: 'Permit', val: row.permit, color: '#10B981' },
                    ].filter((s) => s.val > 0);
                    const totalPct = (row.total / maxReqTotal) * 100;
                    const tooltip = segs.map((s) => `${s.label}: ${s.val}`).join(' • ');

                    return (
                      <div key={row.name} className="grid grid-cols-12 items-center gap-3 text-xs" title={tooltip}>
                        <div className="col-span-4 sm:col-span-3 truncate font-semibold text-slate-700 dark:text-gray-200">
                          {row.name}
                        </div>
                        <div className="col-span-7 sm:col-span-8">
                          <div className="w-full h-5 rounded-md bg-slate-100 dark:bg-white/[0.06] overflow-hidden flex items-center">
                            <div
                              className="h-full flex overflow-hidden rounded-md transition-all"
                              style={{ width: `${Math.max(4, totalPct)}%` }}
                            >
                              {segs.map((seg) => (
                                <div
                                  key={seg.key}
                                  style={{
                                    width: `${(seg.val / row.total) * 100}%`,
                                    backgroundColor: seg.color,
                                  }}
                                  className="h-full flex items-center justify-center text-[9px] font-mono font-bold text-white"
                                >
                                  {seg.val >= 2 ? seg.val : ''}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="col-span-1 text-right font-mono font-black text-[#0F172A] dark:text-white">
                          {row.total}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Advanced Analytics Insights: Fairness, Fatigue, Coverage Heatmap, Jobdesk Rotation & Request Patterns */}
            <AnalyticsFairnessFatiguePanel
              employeesData={employeeAnalysisData.map((e) => ({
                id: e.employee.id,
                name: e.employee.name,
                workingDays: e.totalWorkingShifts,
                holidayWork: e.totalWorkOnHolidays,
                nightShifts: e.shiftCounts['Malam'] || 0,
              }))}
              periodSchedules={schedules.filter((s) => s.date >= periodStart && s.date <= periodEnd)}
              shifts={shifts}
              periodLabel={summaryPeriodLabel}
            />

            <AnalyticsCoverageHeatmap
              dailyData={summaryDailyData}
              workingShifts={allShiftsOrdered.filter((s) => !s.isOff && !isOffShift(s.code))}
              periodSchedules={schedules.filter((s) => s.date >= periodStart && s.date <= periodEnd)}
              jobdesks={jobdesks}
              periodLabel={summaryPeriodLabel}
            />

            <AnalyticsRequestInsights
              requests={requests}
              leaves={leaves}
              periodStart={periodStart}
              periodEnd={periodEnd}
              periodLabel={summaryPeriodLabel}
            />
          </div>
        );
      })()}

      {/* ======================================================== */}
      {/* MODAL 1: EMPLOYEE DETAIL SHIFTING BREAKDOWN              */}
      {/* ======================================================== */}
      {selectedEmpModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedEmpModal(null)}
        >
          <div
            className="bg-slate-50 dark:bg-[#141417] rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white dark:bg-[#18181A] border-b border-slate-200/80 dark:border-white/10 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {(() => {
                  const emp = selectedEmpModal.employee;
                  const av = getEmployeeAvatarColor([emp.id, emp.employeeNo, emp.email, emp.name], employees);
                  return (
                    <span
                      style={{ backgroundColor: av.bg, color: av.text }}
                      className="w-8 h-8 rounded-full text-[11px] font-black flex items-center justify-center shrink-0"
                    >
                      {getAvatarInitials(emp.name, 'EM')}
                    </span>
                  );
                })()}
                <div className="min-w-0">
                  <h3 className="text-base font-black text-[#111111] dark:text-white truncate">
                    Employee Status &amp; Details: {selectedEmpModal.employee.name}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-gray-300 font-mono mt-0.5">
                    {selectedEmpModal.employee.employeeNo} &bull; Period: {monthName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmpModal(null)}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              <PersonalStatusView
                employee={selectedEmpModal.employee}
                schedules={schedules}
                shifts={shifts}
                jobdesks={jobdesks}
                requests={requests}
                leaves={leaves}
                holidays={holidays}
                currentYear={currentYear}
                currentMonth={currentMonth}
                monthName={monthName}
                compact
              />
            </div>

            <div className="px-6 py-3 bg-white dark:bg-[#18181A] border-t border-slate-200/80 dark:border-white/10 text-right shrink-0">
              <button
                type="button"
                onClick={() => setSelectedEmpModal(null)}
                className="px-4 py-2 rounded-xl bg-[#111111] text-[#F9C900] dark:bg-white dark:text-[#111111] text-xs font-bold cursor-pointer"
              >Close</button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: DAILY DETAIL STAFF ON DUTY                     */}
      {/* ======================================================== */}
      {selectedDayModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelectedDayModal(null)}
        >
          <div
            className="bg-white dark:bg-[#18181A] rounded-2xl max-w-2xl w-full p-6 border border-slate-200 dark:border-white/10 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-white/10 pb-3">
              <div>
                <h3 className="text-base font-black text-[#111111] dark:text-white">
                  Shifting Roster: {selectedDayModal.fullDayName}, {formatDateDMY(selectedDayModal.iso)}
                </h3>
                <p className="text-xs text-slate-600 dark:text-gray-300">
                  Total {selectedDayModal.totalWorking} employees on active duty &bull; {selectedDayModal.totalOff} off
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayModal(null)}
                className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-[420px] overflow-auto border border-slate-200/80 dark:border-white/10 rounded-xl">
              {selectedDayModal.dayAssignments.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 italic">
                  No schedules recorded on this date.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#F8FAFC] dark:bg-[#202023] text-slate-600 dark:text-gray-300 font-bold border-b border-slate-200/80 dark:border-white/10 sticky top-0 z-10">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">Employee</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Shift</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Jobdesk</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Agent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {[...selectedDayModal.dayAssignments]
                      .sort((a: any, b: any) => {
                        const rankDiff =
                          getShiftOperationalRank(a.shiftCode) - getShiftOperationalRank(b.shiftCode);
                        if (rankDiff !== 0) return rankDiff;
                        return (a.employeeName || '').localeCompare(b.employeeName || '', 'id', {
                          sensitivity: 'base'
                        });
                      })
                      .map((item: any, idx: number) => {
                        const isOff = isOffShift(item.shiftCode);
                        return (
                          <tr
                            key={item.id || idx}
                            className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors"
                          >
                            <td className="py-2.5 px-3">
                              {(() => {
                                const av = getEmployeeAvatarColor([item.employeeId, item.employeeCode, item.employeeName], employees);
                                return (
                                  <div className="flex items-center gap-2">
                                    <span
                                      style={{ backgroundColor: av.bg, color: av.text }}
                                      className="w-6 h-6 rounded-full text-[9px] font-black flex items-center justify-center shrink-0"
                                    >
                                      {getAvatarInitials(item.employeeName, 'EM')}
                                    </span>
                                    <div>
                                      <div className="font-bold text-[#111111] dark:text-white">
                                        {item.employeeName}
                                      </div>
                                      <div className="text-[10px] text-slate-500 dark:text-gray-400 font-mono">
                                        {item.employeeCode}
                                        {!isOff && item.location && (
                                          <>
                                            {' • '}
                                            <span>{item.location}</span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-bold font-mono ${
                                  getShiftBadgeStyle(item.shiftCode).badge
                                }`}
                              >
                                {item.shiftCode}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {item.jobdeskCode && !isOff ? (
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-extrabold font-mono ${
                                    getJobdeskBadgeStyle(item.jobdeskCode).badge
                                  }`}
                                >
                                  {item.jobdeskCode}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {item.agent && !isOff ? (
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                                    getAgentPillStyle(item.agent).bg
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${getAgentPillStyle(item.agent).dot}`}
                                  />
                                  <span>{item.agent}</span>
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 dark:text-gray-500">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-white/10 text-right">
              <button
                type="button"
                onClick={() => setSelectedDayModal(null)}
                className="px-4 py-2 rounded-xl bg-[#111111] text-[#F9C900] dark:bg-white dark:text-[#111111] text-xs font-bold"
              >Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
