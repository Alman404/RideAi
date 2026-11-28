import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { RideStatus } from '../../types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'lime' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', type = 'button', ...props }, ref) => {
    const variants = {
      primary:
        'bg-[#111111] text-white hover:bg-[#1e1e1e] active:scale-[0.98] disabled:bg-neutral-300 disabled:text-neutral-500',
      lime:
        'bg-[#b8f34a] text-[#111111] font-semibold hover:bg-[#a9e838] active:scale-[0.98] disabled:bg-neutral-200 disabled:text-neutral-500',
      secondary:
        'bg-[#f5f5f7] text-[#111111] border border-black/10 hover:bg-[#eae7e7] active:scale-[0.98] disabled:opacity-50',
      ghost:
        'bg-transparent text-[#111111] hover:bg-black/5 disabled:opacity-50',
      danger:
        'bg-[#ba1a1a] text-white hover:bg-[#93000a] active:scale-[0.98] disabled:opacity-50',
    };

    const sizes = {
      sm: 'h-9 px-3.5 text-xs rounded-lg',
      md: 'h-11 px-5 text-sm rounded-xl',
      lg: 'h-13 px-6 text-sm rounded-xl',
    };

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'bg-white rounded-2xl border border-black/[0.07] p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'w-full h-12 px-4 rounded-xl bg-[#f5f5f7] border border-transparent text-sm text-[#111111] placeholder:text-neutral-500 transition-colors focus:bg-white focus:border-[#111111] focus:outline-none',
      className
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export function Label({
  className,
  children,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('block text-xs font-semibold text-neutral-700 mb-1.5', className)}
      {...props}
    >
      {children}
    </label>
  );
}

export function RideStatusText({ status }: { status: RideStatus | string }) {
  const map: Record<string, { label: string; tone: string }> = {
    requested: { label: 'Requested', tone: 'text-neutral-700' },
    searching_driver: { label: 'Finding Driver', tone: 'text-amber-700' },
    driver_assigned: { label: 'Driver Assigned', tone: 'text-[#111111] font-semibold' },
    driver_arriving: { label: 'Driver Arriving', tone: 'text-emerald-700 font-semibold' },
    in_progress: { label: 'In Progress', tone: 'text-emerald-700 font-semibold' },
    completed: { label: 'Completed', tone: 'text-emerald-700 font-semibold' },
    cancelled: { label: 'Cancelled', tone: 'text-[#ba1a1a]' },
    pending: { label: 'Pending Review', tone: 'text-amber-700' },
    approved: { label: 'Approved', tone: 'text-emerald-700 font-semibold' },
    rejected: { label: 'Rejected', tone: 'text-[#ba1a1a]' },
  };
  const entry = map[status] ?? { label: status.replace(/_/g, ' '), tone: 'text-neutral-700' };
  return <span className={cn('text-xs whitespace-nowrap', entry.tone)}>{entry.label}</span>;
}
