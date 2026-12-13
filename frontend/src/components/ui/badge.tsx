import * as React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning';

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  default: 'border-transparent bg-[#111111] text-[#F9C900] dark:bg-white dark:text-[#111111]',
  secondary: 'border-transparent bg-[#EEEDE8] text-[#44433F] dark:bg-[#2A2926] dark:text-[#C9C8C3]',
  destructive: 'border-rose-200 bg-[#FCEBEA] text-[#A63F05] dark:border-rose-800/50 dark:bg-rose-950/40 dark:text-rose-300',
  outline: 'border-[#D6D4CC] dark:border-white/15 text-[#44433F] dark:text-[#C9C8C3]',
  success: 'border-[#11713F]/20 bg-[#E6F4EC] text-[#11713F] dark:border-emerald-800/50 dark:bg-emerald-950/40 dark:text-emerald-300',
  warning: 'border-[#F0DD8C] bg-[#FFF8D9] text-[#7A5E00] dark:border-amber-800/50 dark:bg-[#2B2715] dark:text-[#F9C900]'
};

export function badgeVariants(options?: { variant?: BadgeVariant; className?: string }): string {
  const variant = options?.variant ?? 'default';
  return cn(
    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-[120ms]',
    BADGE_VARIANTS[variant],
    options?.className
  );
}

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  return <div className={badgeVariants({ variant, className })} {...props} />;
}
