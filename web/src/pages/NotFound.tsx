import { AuthCard, linkClass } from '@/components/AuthForm';
import { STATIC_DEMO } from '@/api/client';
import { Link } from '@/lib/router';

export default function NotFound() {
  return (
    <AuthCard title="Page not found">
      <p className="text-sm text-muted-foreground">There is nothing at this address. Check the link, or go to one of these pages.</p>
      <ul className="mt-4 space-y-1.5 text-sm">
        <li><Link href="/" className={linkClass}>VancoBayes home page</Link></li>
        <li><Link href="/app" className={linkClass}>Calculator</Link></li>
        {!STATIC_DEMO && <li><Link href="/contact" className={linkClass}>Contact</Link></li>}
      </ul>
    </AuthCard>
  );
}
