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

function groupOf(id: SamplePatient['id']) {
  if (['stable', 'aki', 'hemodialysis'].includes(id)) return 'Standard';
  if (['prior', 'delayed', 'paired'].includes(id)) return 'Dosing scenarios';
  return 'Special populations';
}

export function SampleMenu({ samples, onSelect, variant = 'outline', align = 'end' }: Props) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} size={variant === 'primary' ? 'md' : 'sm'}>
          <Users aria-hidden /> Load sample patient <ChevronDown aria-hidden className="-mr-0.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        collisionPadding={8}
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto"
      >
        {samples === null && <DropdownMenuItem disabled>Loading</DropdownMenuItem>}
        {samples?.length === 0 && <DropdownMenuItem disabled>Samples unavailable</DropdownMenuItem>}
        {['Standard', 'Special populations', 'Dosing scenarios'].map((group) => {
          const cases = samples?.filter((s) => groupOf(s.id) === group);
          return cases?.length ? (
            <div key={group} role="group" aria-label={group}>
              <DropdownMenuLabel className="font-semibold">{group}</DropdownMenuLabel>
              {cases.map((s) => (
                <DropdownMenuItem key={s.id} onSelect={() => onSelect(s)} data-sample={s.id}>
                  <div className="font-medium">{s.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{s.description}</div>
                </DropdownMenuItem>
              ))}
            </div>
          ) : null;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
