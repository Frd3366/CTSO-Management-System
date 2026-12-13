import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, children, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'flex h-10 w-full rounded-[10px] border border-[#7C7A74]/70 dark:border-white/15 bg-[#FAFAF7] dark:bg-[#1F1F1D] px-3.5 py-1.5 text-sm font-normal text-[#111111] dark:text-[#F5F5F2] focus:border-[#111111] dark:focus:border-[#F9C900] transition-colors duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
);
Select.displayName = 'Select';
