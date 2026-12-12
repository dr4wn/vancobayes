import * as DM from '@radix-ui/react-dropdown-menu';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;

export const DropdownMenuContent = ({ className, ...props }: ComponentProps<typeof DM.Content>) => (
  <DM.Portal>
    <DM.Content
      sideOffset={6}
      align="end"
      className={cn('z-50 min-w-64 rounded-lg border bg-background p-1 shadow-lg', className)}
      {...props}
    />
  </DM.Portal>
);

export const DropdownMenuLabel = ({ className, ...props }: ComponentProps<typeof DM.Label>) => (
  <DM.Label className={cn('px-2 py-1.5 text-xs text-muted-foreground', className)} {...props} />
);

export const DropdownMenuItem = ({ className, ...props }: ComponentProps<typeof DM.Item>) => (
  <DM.Item
    className={cn(
      'cursor-default rounded-md px-2 py-2 text-sm outline-none data-[highlighted]:bg-surface data-[disabled]:opacity-50',
      className,
    )}
    {...props}
  />
);
