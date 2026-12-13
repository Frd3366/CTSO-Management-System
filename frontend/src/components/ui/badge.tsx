import * as React from 'react';
import { cn } from '@/lib/utils';

export type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning';

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  default: 'bg-[#111111] text-[#F9C900] dark:bg-white dark:text-[#111111]',
  secondary: 'bg-[#EEEDE8] text-[#44433F] dark:bg-[#2A2926] dark:text-[#C9C8C3]',
  destructive: 'bg-[#FCEBEA] text-[#A63F05] dark:bg-rose-950/40 dark:text-rose-300',
  outline: 'bg-[#FAFAF7] text-[#44433F] dark:bg-white/10 dark:text-[#C9C8C3]',
  success: 'bg-[#E6F4EC] text-[#11713F] dark:bg-emerald-950/40 dark:text-emerald-300',
  warning: 'bg-[#FFF8D9] text-[#7A5E00] dark:bg-[#2B2715] dark:text-[#F9C900]'
};

export function badgeVariants(options?: { variant?: BadgeVariant; className?: string }): string {
  const variant = options?.variant ?? 'default';
  return cn(
    'inline-flex items-center rounded-full border-0 px-2.5 py-0.5 text-[11px] font-medium transition-colors duration-[120ms]',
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
