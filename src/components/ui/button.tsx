import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium cursor-pointer transition-all duration-300 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sky-400/50 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground border border-sky-400/25 shadow-[0_4px_16px_rgba(37,99,235,0.32)] hover:bg-blue-500 hover:border-sky-300/40',
        destructive:
          'bg-red-600/90 text-white border border-red-400/30 shadow-sm hover:bg-red-500',
        outline:
          'border border-white/10 bg-white/5 text-slate-100 backdrop-blur-md shadow-sm hover:bg-white/10 hover:border-white/20 hover:text-white',
        secondary:
          'border border-white/10 bg-white/10 text-slate-100 shadow-sm hover:bg-white/15 hover:border-white/20',
        ghost: 'text-slate-300 hover:bg-white/10 hover:text-white',
        link: 'text-sky-400 underline-offset-4 hover:underline',
        navigation:
          'text-slate-300 hover:bg-white/10 hover:text-white justify-start shadow-none',
        event:
          'justify-start shadow-none h-auto whitespace-normal text-left font-normal hover:brightness-115',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
