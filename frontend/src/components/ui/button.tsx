import * as React from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link' | 'brand';
export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default: 'bg-[#111111] text-[#F9C900] hover:bg-[#1F1F1D] dark:bg-white dark:text-[#111111] dark:hover:bg-[#EEEDE8] shadow-gx-sm',
  brand: 'bg-[#F9C900] text-[#111111] border border-[#D1A800] hover:bg-[#D1A800] shadow-gx-sm',
  destructive: 'bg-rose-600 text-white hover:bg-rose-700 shadow-gx-sm',
  outline: 'border border-[#D6D4CC] dark:border-white/15 bg-white dark:bg-[#1D1C1A] hover:bg-[#FAFAF7] dark:hover:bg-[#2A2926] text-[#111111] dark:text-[#F5F5F2]',
  secondary: 'bg-[#EEEDE8] text-[#111111] hover:bg-[#E7E6E0] dark:bg-[#2A2926] dark:text-[#F5F5F2] dark:hover:bg-[#353430]',
  ghost: 'hover:bg-[#EEEDE8] hover:text-[#111111] dark:hover:bg-white/10 dark:hover:text-white',
  link: 'text-[#111111] dark:text-[#F9C900] underline-offset-4 hover:underline'
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  default: 'h-10 px-4 py-2 text-[13px]',
  sm: 'h-8 rounded-[8px] px-3 text-[13px]',
  lg: 'h-11 rounded-[10px] px-6 text-sm',
  icon: 'h-9 w-9'
};

export function buttonVariants(options?: { variant?: ButtonVariant; size?: ButtonSize; className?: string }): string {
  const variant = options?.variant ?? 'default';
  const size = options?.size ?? 'default';
  return cn(
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] font-medium leading-none transition-colors duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] disabled:pointer-events-none disabled:opacity-50',
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    options?.className
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', type = 'button', ...props }, ref) => {
    return (
      <button
        type={type}
        className={buttonVariants({ variant, size, className })}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
