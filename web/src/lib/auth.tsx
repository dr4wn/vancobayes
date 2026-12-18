import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { auth, type User } from '@/api/auth';
import { STATIC_DEMO } from '@/api/client';

// session lives in httponly cookie; client only mirrors /api/auth/me in memory
type AuthState = {
  user: User | null;
  loading: boolean;
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!STATIC_DEMO);
  const refresh = useCallback(
    () =>
      auth.me().then(
        (r) => setUser(r.user),
        () => setUser(null),
      ),
    [],
  );
  useEffect(() => {
    if (STATIC_DEMO) return; // no accounts in the static demo
    void refresh().finally(() => setLoading(false));
  }, [refresh]);
  const value = useMemo(() => ({ user, loading, setUser, refresh }), [user, loading, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
