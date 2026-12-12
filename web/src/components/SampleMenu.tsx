import { ChevronDown, Users } from 'lucide-react';
import type { SamplePatient } from '@/api/client';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from './ui/dropdown-menu';

type Props = {
  samples: SamplePatient[] | null;
  onSelect: (s: SamplePatient) => void;
  variant?: 'outline' | 'primary';
  align?: 'start' | 'center' | 'end';
};

export function SampleMenu({ samples, onSelect, variant = 'outline', align = 'end' }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} size={variant === 'primary' ? 'md' : 'sm'}>
          <Users aria-hidden /> Load sample patient <ChevronDown aria-hidden className="-mr-0.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-80">
        <DropdownMenuLabel>Synthetic cases</DropdownMenuLabel>
        {samples === null && <DropdownMenuItem disabled>Loading</DropdownMenuItem>}
        {samples?.length === 0 && <DropdownMenuItem disabled>Samples unavailable</DropdownMenuItem>}
        {samples?.map((s) => (
          <DropdownMenuItem key={s.id} onSelect={() => onSelect(s)} data-sample={s.id}>
            <div>
              <div className="font-medium">{s.label}</div>
              <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{s.description}</div>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
