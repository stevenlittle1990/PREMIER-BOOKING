import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, router, useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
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

// Staff view: every admin section in one bottom bar you swipe across (like MHU Fleet). Shown on phones and computers.
function StaffTabBar({ active }: { active: string }) {
  const { profile, isAdmin } = useAuth();
  const path = usePathname();
  const insets = useSafeAreaInsets();
  const bar = useRef<any>(null);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => { if (isAdmin) pendingCommunityCount().then(setWaiting).catch(() => {}); }, [isAdmin, path]);
  const links = staffLinks(profile);
  return (
    <View {...webData('stafftabbar')} style={{ backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line, paddingBottom: Math.max(insets.bottom, 6), paddingTop: 6 }}>
      <ScrollView ref={bar} horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: links.length <= 5 ? 'space-around' : 'flex-start', paddingHorizontal: 4 }}>
        {links.map((l) => {
          const on = l.key === active;
          return (
            <Pressable key={l.key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={l.label} onPress={() => go(l.href)}
              onLayout={on ? (e) => { const x = e.nativeEvent.layout.x; if (x > 220) bar.current?.scrollTo({ x: x - 150, animated: false }); } : undefined}
              style={{ width: links.length <= 5 ? undefined : 84, flex: links.length <= 5 ? 1 : undefined, alignItems: 'center', gap: 2, paddingVertical: 4 }}>
              <View>
                <Ionicons name={on ? (l.icon.replace('-outline', '') as StaffLink['icon']) : l.icon} size={24} color={on ? colors.navy : colors.muted} />
                {l.key === 'approvals' && waiting ? (
                  <View style={{ position: 'absolute', top: -4, right: -10, backgroundColor: colors.bad, borderRadius: 9, minWidth: 18, height: 18, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{waiting}</Text>
                  </View>
                ) : null}
              </View>
              <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: on ? '800' : '600', color: on ? colors.navy : colors.muted }}>{l.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export const showTabBarOnWeb = Platform.OS === 'web';
