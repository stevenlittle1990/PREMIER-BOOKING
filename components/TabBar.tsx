import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { pendingCommunityCount } from '../lib/api';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { colors } from '../lib/theme';
import { webData } from '../lib/web';
import { activeStaffKey, staffLinks, type StaffLink } from '../lib/staffNav';

type Tab = { href: string; label: string; icon: keyof typeof Ionicons.glyphMap; match: (p: string) => boolean };

// Tabs switch screens instead of piling new ones on top. Each tap used to push another full page,
// so after a few taps the phone was holding a stack of pages and stopped responding.
export function go(href: string) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(href as never);
}

// Thumb-reach navigation for phones (always on in the iPhone/Android app; on the web only on narrow screens).
export function TabBar() {
  const { staff, mode, profile } = useAuth();
  const path = usePathname();
  const { tab } = useGlobalSearchParams<{ tab?: string }>();
  const insets = useSafeAreaInsets();
  // Staff view: its own bottom tabs. Customer view (and customers): Explore, Plan, Community, My trips.
  const active = activeStaffKey(path, tab);
  if (staff && mode === 'staff') return <StaffTabBar active={active} />;
  const tabs: Tab[] = [
      { href: '/', label: 'Explore', icon: 'compass-outline', match: (p) => p === '/' || p.startsWith('/stays') || p.startsWith('/trips') || p.startsWith('/areas') || p.startsWith('/search') },
      { href: '/plan', label: 'Plan', icon: 'sparkles-outline', match: (p) => p.startsWith('/plan') },
      { href: '/community', label: 'Community', icon: 'images-outline', match: (p) => p.startsWith('/community') || p.startsWith('/post/') || p.startsWith('/review/') },
      // Signed out, My trips shows Sign in and Create account.
      { href: '/account', label: 'My trips', icon: 'calendar-outline', match: (p) => p.startsWith('/account') || p.startsWith('/waiver') || p.startsWith('/sign-in') },
    ];
  return (
    <View {...webData('tabbar')} style={{ flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line,
      paddingBottom: Math.max(insets.bottom, 6), paddingTop: 6 }}>
      {tabs.map((t) => {
        const on = t.match(path);
        return (
          <Link key={t.href} href={t.href as never} asChild>
            <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={(e) => { e.preventDefault(); go(t.href); }}
              style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4 }}>
              <Ionicons name={on ? (t.icon.replace('-outline', '') as Tab['icon']) : t.icon} size={24} color={on ? colors.navy : colors.muted} />
              <Text style={{ fontSize: 11, fontWeight: on ? '800' : '600', color: on ? colors.navy : colors.muted }}>{t.label}</Text>
            </Pressable>
          </Link>
        );
      })}
    </View>
  );
}

// Staff view bottom bar, built like MHU Fleet's (Steven 2026-12-01, with his MHU screenshot): a dark bar of big filled icons
// with labels, the current one a raised square button that sits up out of the bar, and the whole row swipes sideways on a phone.
// Same sizes as MHU's bar; bay blue and aqua instead of MHU orange.
const SIZES = {
  phone: { btn: 60, btnTop: -19, labelGap: 6, barTop: 19, icon: 30, iconOff: 28, iconBox: 30, label: 13.5, labelLine: 16, minHeight: 110, padTop: 2, padBottom: 26, ring: 4, radius: 18, item: 88 },
  desk: { btn: 50, btnTop: -14, labelGap: 3, barTop: 14, icon: 25, iconOff: 24, iconBox: 27, label: 13, labelLine: 16, minHeight: 72, padTop: 5, padBottom: 5, ring: 3, radius: 14, item: 96 },
};
const BAR = '#0a2433';
const FACE = colors.water;
const RING = colors.accent;
const chromeText: any = Platform.OS === 'web'
  ? { backgroundImage: 'linear-gradient(180deg,#ffffff 0%,#dfe8ee 55%,#a9bcc8 100%)', WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent', color: 'transparent' }
  : { color: '#e4edf1' };
const filled = (i: StaffLink['icon']) => i.replace('-outline', '') as StaffLink['icon'];

function StaffTabBar({ active }: { active: string }) {
  const { profile, isAdmin } = useAuth();
  const path = usePathname();
  const safe = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const z = Platform.OS === 'web' && width >= 760 ? SIZES.desk : SIZES.phone;
  const scroll = useRef<any>(null);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => { if (isAdmin) pendingCommunityCount().then(setWaiting).catch(() => {}); }, [isAdmin, path]);
  const links = staffLinks(profile);
  // Long names ("Fishing guides") get a wider button so the words aren't cut off.
  const w = links.map((l) => Math.max(z.item, Math.round(l.label.length * z.label * 0.6) + 16));
  const scrolls = w.reduce((a, b) => a + b, 0) > width;
  const idx = links.findIndex((l) => l.key === active);
  useEffect(() => {
    if (!scrolls || idx < 0) return;
    const left = w.slice(0, idx).reduce((a, b) => a + b, 0);
    scroll.current?.scrollTo({ x: Math.max(0, left - width / 2 + w[idx] / 2), animated: false });
  }, [idx, scrolls, width, w.join()]);
  const items = links.map((l, i) => {
    const on = l.key === active;
    const badge = l.key === 'approvals' && waiting ? String(waiting) : '';
    return (
      <Pressable key={l.key} onPress={() => { if (!on) go(l.href); }} accessibilityRole="button" accessibilityState={on ? { selected: true } : {}} accessibilityLabel={l.label}
        style={{ width: scrolls ? w[i] : undefined, flex: scrolls ? undefined : 1, alignItems: 'center', justifyContent: 'center', paddingTop: z.padTop, paddingBottom: z.padBottom, gap: 3 }}>
        {on ? (
          <View style={{ position: 'absolute', top: z.btnTop, alignSelf: 'center', width: z.btn, height: z.btn, borderRadius: z.radius, borderWidth: z.ring, borderColor: RING,
            backgroundColor: FACE, alignItems: 'center', justifyContent: 'center',
            ...(Platform.OS === 'web' ? { boxShadow: '0 3px 6px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.35)' } : { elevation: 6 }) } as any}>
            <Ionicons name={filled(l.icon)} size={z.icon} color="#fff" />
          </View>
        ) : null}
        <View style={{ height: z.iconBox, alignItems: 'center', justifyContent: 'center' }}>
          {!on ? <Ionicons name={filled(l.icon)} size={z.iconOff} color="#e4edf1" style={chromeText} /> : null}
          {badge ? (
            <View style={{ position: 'absolute', top: on ? z.btnTop - 2 : -2, right: on ? -z.btn / 2 + 4 : -14, backgroundColor: colors.bad, borderRadius: 9, minWidth: 18, height: 18, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11, lineHeight: 18 }}>{badge}</Text>
            </View>
          ) : null}
        </View>
        <Text numberOfLines={1} style={{ marginTop: z.labelGap, fontWeight: '800', fontSize: z.label, lineHeight: z.labelLine, ...(on ? { color: RING } : chromeText) }}>{l.label}</Text>
      </Pressable>
    );
  });
  return (
    <View {...webData('stafftabbar')} style={{ backgroundColor: BAR, borderTopWidth: 1, borderTopColor: '#163447', paddingBottom: safe.bottom, ...(Platform.OS === 'web' ? { minHeight: z.minHeight } : {}) }}>
      {scrolls ? (
        <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 4, paddingTop: z.barTop }}>{items}</ScrollView>
      ) : (
        <View style={{ flexDirection: 'row', paddingTop: z.barTop }}>{items}</View>
      )}
    </View>
  );
}

export const showTabBarOnWeb = Platform.OS === 'web';
