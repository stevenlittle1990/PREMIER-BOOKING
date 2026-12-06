import type { Session } from '@supabase/supabase-js';
import { router, usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { Profile } from './types';

// Staff (admins, owners, guides) can flip between their own view and exactly what a customer sees, like "acting as" in MHU.
export type ViewMode = 'staff' | 'customer';

type AuthState = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  /** True in the admin/staff view. In the customer view these are false so every screen looks the way a customer sees it. */
  isAdmin: boolean;
  isHost: boolean;
  /** The account's real role, whatever view is on. */
  staff: boolean;
  realAdmin: boolean;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState>({
  ready: false, session: null, profile: null, isAdmin: false, isHost: false, staff: false, realAdmin: false, mode: 'staff', setMode: () => {},
  refresh: async () => {}, signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mode, setModeState] = useState<ViewMode>('staff');
  useEffect(() => { try { if (localStorage.getItem(VIEW_KEY) === 'customer') setModeState('customer'); } catch { /* not a browser */ } }, []);
  const setMode = useCallback((m: ViewMode) => { setModeState(m); try { localStorage.setItem(VIEW_KEY, m); } catch { /* private mode */ } }, []);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!supabase || !s) return setProfile(null);
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle();
    setProfile((data as Profile) ?? null);
  }, []);

  useEffect(() => {
    if (!supabase) return setReady(true);
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s);
      // "Forgot password" link: go make a new one, even if the email link landed on the home page.
      if (e === 'PASSWORD_RECOVERY') setTimeout(() => router.replace('/sign-in?step=password' as never), 0);
      loadProfile(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const realAdmin = profile?.role === 'admin';
  const staff = profile?.role === 'admin' || profile?.role === 'partner';
  const value: AuthState = {
    ready,
    session,
    profile,
    isAdmin: realAdmin && mode === 'staff',
    isHost: staff && mode === 'staff',
    staff,
    realAdmin,
    mode,
    setMode,
    refresh: () => loadProfile(session),
    signOut: async () => {
      await supabase?.auth.signOut();
      setProfile(null);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

const VIEW_KEY = 'pb-view';

// Where a staff member's own view starts.
export function staffHome(p: Profile | null) {
  if (p?.role === 'admin' || p?.team_type === 'house_owner') return '/host';
  return '/guide';
}

// Opening a staff page (say from a notice link) switches back to the staff view.
// Staff who open the app on the start screen in their own view land on their dashboard.
export function ViewModeSync() {
  const { ready, staff, mode, setMode, profile } = useAuth();
  const path = usePathname();
  const first = useRef(true);
  const lastPath = useRef('');
  useEffect(() => {
    if (!ready || !staff) return;
    // Only when the page changes, so flipping to Customer while still on a staff page doesn't flip straight back.
    const moved = lastPath.current !== path;
    lastPath.current = path;
    if (moved && mode === 'customer' && (path.startsWith('/host') || path === '/guide' || path.startsWith('/guide/'))) setMode('staff');
    if (first.current) {
      first.current = false;
      if (mode === 'staff' && path === '/') router.replace(staffHome(profile) as never);
    }
  }, [ready, staff, mode, path, setMode, profile]);
  return null;
}

// New accounts confirm their email first, then make a password. Until they do, every screen sends them to that step.
export function PasswordGate() {
  const { session } = useAuth();
  const path = usePathname();
  const needs = Boolean(session?.user.user_metadata?.set_password);
  useEffect(() => {
    if (needs && !path.startsWith('/sign-in')) router.replace('/sign-in?step=password' as never);
  }, [needs, path]);
  return null;
}
