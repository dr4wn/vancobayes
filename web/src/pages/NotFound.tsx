import { STATIC_DEMO } from '@/api/client';
import { Card } from '@/components/ui/card';
import { Link } from '@/lib/router';

const linkClass = 'font-medium text-accent underline underline-offset-2 hover:opacity-80';

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-[432px] px-4 py-10 sm:py-14">
      <Card className="p-5 sm:p-6">
        <h1 className="mb-4 text-xl font-semibold tracking-tight">Page not found</h1>
        <p className="text-sm text-muted-foreground">There is nothing at this address. Check the link, or go to one of these pages.</p>
        <ul className="mt-4 space-y-1.5 text-sm">
          <li><Link href="/" className={linkClass}>VancoBayes home page</Link></li>
          <li><Link href="/app" className={linkClass}>Calculator</Link></li>
          {!STATIC_DEMO && <li><Link href="/contact" className={linkClass}>Contact</Link></li>}
        </ul>
      </Card>
    </div>
  );
}
