import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useGlobalSearchParams, usePathname } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { staffHome, useAuth } from '../lib/auth';
import { colors } from '../lib/theme';

// Back at the top left of every screen except the home screen (the phone app has no browser back button).
// Each tap goes back one step; keep tapping and it always ends on the home screen (Steven 2026-12-06).
const PLAN_PREV: Record<string, string | null> = { trip: 'ideas', ideas: 'when', when: 'like', like: 'who', who: null, where: null };

export function BackBar() {
  const path = usePathname() || '/';
  const q = useGlobalSearchParams<{ tab?: string; step?: string }>();
  const { staff, mode, profile } = useAuth();
  const inStaff = staff && mode === 'staff';
  const home = inStaff ? staffHome(profile) : '/';
  const tab = q.tab ? String(q.tab) : '';

  // The home screen itself: nowhere further up.
  if (path === '/') return null;
  if (inStaff && path === home && (path !== '/host' || !tab || tab === 'overview')) return null;

  // One step up, so repeated taps always reach home.
  const parent = (): string => {
    if (path === '/plan' && q.step && PLAN_PREV[String(q.step)]) return `/plan?${new URLSearchParams({ ...(q as Record<string, string>), step: PLAN_PREV[String(q.step)]! })}`;
    if (path.startsWith('/guides/')) return '/guides';
    if (path.startsWith('/host/listing')) return '/host?tab=houses';
    if (path === '/host') return inStaff || staff ? '/host?tab=overview' : '/';
    if (path.startsWith('/guide/')) return '/guide';
    if (path.startsWith('/post/') || path.startsWith('/review/')) return '/community';
    if (path.startsWith('/waiver/')) return '/account';
    if (path.startsWith('/stays/') || path.startsWith('/trips/')) return '/search';
    return home === path ? '/' : home;
  };

  const go = () => {
    // Plan steps and admin tools step up in place; other screens go back where you came from when the app knows it.
    if (path !== '/plan' && path !== '/host' && router.canGoBack()) router.back();
    else router.replace(parent() as never);
  };
  return (
    <Pressable onPress={go} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 6, paddingRight: 12, marginBottom: 6, marginLeft: -4 }}>
      <Ionicons name="chevron-back" size={24} color={colors.navy} />
      <Text style={{ fontSize: 17, fontWeight: '700', color: colors.navy }}>Back</Text>
    </Pressable>
  );
}
