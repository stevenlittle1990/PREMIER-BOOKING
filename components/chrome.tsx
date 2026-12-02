import Ionicons from '@expo/vector-icons/Ionicons';
import { webData } from '../lib/web';
import { Link, useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { pendingCommunityCount } from '../lib/api';
import { activeStaffKey, staffLinks, staffViewName } from '../lib/staffNav';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { staffHome, useAuth } from '../lib/auth';
import { colors, maxWidth } from '../lib/theme';
import { Logo } from './Logo';
import { go } from './TabBar';

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href as never} asChild>
      <Pressable onPress={(e) => { e.preventDefault(); go(href); }}><Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{label}</Text></Pressable>
    </Link>
  );
}

// Admin | Customer switch for staff. Flipping it changes the whole app: top toolbar, bottom tabs and what every page shows.
function ViewSwitch() {
  const { mode, setMode, profile } = useAuth();
  const opts: ['staff' | 'customer', string][] = [['staff', staffViewName(profile)], ['customer', 'Customer']];
  return (
    <View {...webData('viewswitch')} accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, padding: 3 }}>
      {opts.map(([m, label]) => {
        const on = mode === m;
        return (
          <Pressable key={m} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={m === 'staff' ? `${label} view` : 'Customer view'}
            onPress={() => { if (on) return; setMode(m); go(m === 'staff' ? staffHome(profile) : '/'); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: on ? '#fff' : 'transparent', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 11 }}>
            <Ionicons name={m === 'customer' ? 'person-outline' : profile?.role === 'admin' ? 'settings-outline' : profile?.team_type === 'house_owner' ? 'home-outline' : 'boat-outline'} size={14} color={on ? colors.navy : '#fff'} />
            <Text style={{ color: on ? colors.navy : '#fff', fontWeight: '800', fontSize: 13 }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// The staff view's own row of buttons under the header (scrolls sideways on a phone).
function StaffToolbar() {
  const { profile, isAdmin } = useAuth();
  const path = usePathname();
  const { tab } = useGlobalSearchParams<{ tab?: string }>();
  const active = activeStaffKey(path, tab);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => { if (isAdmin) pendingCommunityCount().then(setWaiting).catch(() => {}); }, [isAdmin, path]);
  // Keep the lit button in sight on a phone, where the row scrolls sideways.
  const bar = useRef<any>(null);
  return (
    <ScrollView ref={bar} horizontal showsHorizontalScrollIndicator={false} {...webData('stafftools')}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 12 }} style={{ width: '100%', maxWidth, alignSelf: 'center' }}>
      {staffLinks(profile).map((l) => {
        const on = l.key === active;
        return (
          <Pressable key={l.key} onPress={() => go(l.href)} accessibilityRole="link"
            onLayout={on ? (e) => { const x = e.nativeEvent.layout.x; if (x > 200) bar.current?.scrollTo({ x: x - 60, animated: false }); } : undefined} accessibilityState={{ selected: on }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 13,
              backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: on ? '#fff' : 'rgba(255,255,255,0.25)' }}>
            <Ionicons name={l.icon} size={15} color={on ? colors.navy : '#fff'} />
            <Text style={{ color: on ? colors.navy : '#fff', fontWeight: '700', fontSize: 14 }}>{l.key === 'approvals' && waiting ? `${l.label} (${waiting})` : l.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Header() {
  const { session, staff, mode, profile } = useAuth();
  const staffView = staff && mode === 'staff';
  const insets = useSafeAreaInsets();
  const native = Platform.OS !== 'web';
  return (
    <View {...webData('oceanbar')} style={{ backgroundColor: colors.navy, paddingTop: native ? insets.top : 0 }}>
      <View style={{ width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 12,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: staff ? 'nowrap' : 'wrap', gap: 10 }}>
        <Pressable onPress={() => go(staffView ? staffHome(profile) : '/')} accessibilityRole="link" accessibilityLabel="Premier Booking home" style={{ flexShrink: 1 }}>
          <View><Logo size={staff ? 0.7 : undefined} /></View>
        </Pressable>
        {native || staffView ? null : <View {...webData('desknav')} style={{ flexDirection: 'row', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
          <NavLink href="/search?kind=stay" label="Stays" />
          <NavLink href="/search?kind=trip" label="Trips" />
          <NavLink href="/plan" label="Plan a trip" />
          <NavLink href="/community" label="Community" />
          <NavLink href="/guides" label="Guides" />
          {session ? <NavLink href="/account" label="My trips" /> : <NavLink href="/sign-in" label="Sign in" />}
        </View>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {native || staff ? null : <View {...webData('phonecall')}><Text style={{ color: '#fff', fontWeight: '700' }} onPress={() => Linking.openURL('tel:3612108494')}>Call</Text></View>}
          {staff ? <ViewSwitch /> : null}
        </View>
      </View>
      {staffView ? <StaffToolbar /> : null}
    </View>
  );
}

export function Footer() {
  return (
    <View {...webData('oceanfoot')} style={{ backgroundColor: colors.navy, marginTop: 'auto' }}>
      <View style={{ width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 28, gap: 6 }}>
        <View style={{ marginBottom: 6 }}><Logo size={0.9} /></View>
        <Text style={{ color: '#b8c7d4' }}>Houses, fishing guides and trips on the Texas coast.</Text>
        <Text style={{ color: '#b8c7d4' }}>Home of POC Premier Lodge · 110 East Monroe Ave., Port O'Connor, TX · 361-210-8494</Text>
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
          <Link href="/areas/port-oconnor"><Text style={{ color: '#fff' }}>Port O'Connor</Text></Link>
          <Link href="/guides"><Text style={{ color: '#fff' }}>Our guides</Text></Link>
          <Link href="/guide"><Text style={{ color: '#fff' }}>Guide and crew login</Text></Link>
          <Text style={{ color: '#fff' }} onPress={() => Linking.openURL('https://www.pocpremierlodge.com')}>pocpremierlodge.com</Text>
        </View>
      </View>
    </View>
  );
}
