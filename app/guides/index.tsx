import Ionicons from '@expo/vector-icons/Ionicons';
import { Link } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { GuideAvatar, GuideStars, sortGuides, townsOf } from '../../components/Guides';
import { Button, Chip, Eyebrow, H1, P, Page, Seo } from '../../components/ui';
import { localFavorite, myFishedGuides, publicGuides } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { colors, radius } from '../../lib/theme';
import type { Guide } from '../../lib/types';

// Every guide on the app: photo on the left, search by name or town, filter by town. Your guide comes first.
export default function Guides() {
  const { session, profile } = useAuth();
  const [rows, setRows] = useState<Guide[] | null>(null);
  const [fished, setFished] = useState<string[]>([]);
  const [fav, setFav] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [town, setTown] = useState('');
  useEffect(() => { publicGuides().then(setRows); }, []);
  useEffect(() => { setFav(profile?.favorite_guide_id ?? localFavorite()); }, [profile?.favorite_guide_id]);
  useEffect(() => { if (session) myFishedGuides().then(setFished); }, [session]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hit = (rows ?? []).filter((g) => (!town || (g.home_town || '').trim() === town)
      && (!needle || [g.full_name, g.home_town, g.fishing_waters, g.bio].some((x) => (x || '').toLowerCase().includes(needle))));
    return sortGuides(hit, fav, fished);
  }, [rows, q, town, fav, fished]);
  const towns = townsOf(rows ?? []);

  return (
    <Page>
      <Seo title="Port O'Connor fishing guides" path="/guides"
        description="Find a Port O'Connor fishing guide: see their photos, reviews and open days, and request a trip with the guide you want." />
      <Eyebrow>Guided fishing</Eyebrow>
      <H1>Fishing guides</H1>
      <P muted>Tap a guide to see their page, photos and reviews, and to request a day with them.</P>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, marginTop: 12 }}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search guides or towns" placeholderTextColor="#98a3ad" accessibilityLabel="Search guides"
          style={{ flex: 1, height: 46, fontSize: 16, color: colors.text, outlineStyle: 'none' } as never} />
        {q ? <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={18} color={colors.muted} /></Pressable> : null}
      </View>
      {towns.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10, marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
          <Chip label="All towns" active={!town} onPress={() => setTown('')} />
          {towns.map((t) => <Chip key={t} label={t} active={town === t} onPress={() => setTown(t === town ? '' : t)} />)}
        </ScrollView>
      ) : null}

      <View style={{ gap: 10, marginTop: 14 }}>
        {rows === null ? <P muted>Loading guides…</P> : null}
        {list.map((g) => (
          <Link key={g.id} href={`/guides/${g.id}` as never} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={`${g.full_name || 'Guide'}, open their page`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: radius + 4, borderWidth: 1,
                borderColor: g.id === fav ? colors.navy : colors.line, padding: 12 }}>
              <GuideAvatar guide={g} size={60} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                {g.id === fav || fished.includes(g.id) ? (
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.water, textTransform: 'uppercase', letterSpacing: 0.6 }}>
                    {g.id === fav ? 'Your guide' : 'You fished with them'}
                  </Text>
                ) : null}
                <Text style={{ fontSize: 17, fontWeight: '800', color: colors.navy }} numberOfLines={1}>{g.full_name || 'Guide'}</Text>
                {g.home_town || g.fishing_waters ? (
                  <Text style={{ color: colors.muted, fontSize: 14 }} numberOfLines={1}>{[g.home_town, g.fishing_waters ? `Fishes ${g.fishing_waters}` : null].filter(Boolean).join(' · ')}</Text>
                ) : null}
                <GuideStars g={g} />
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Pressable>
          </Link>
        ))}
        {rows && !list.length ? <P muted>{rows.length ? 'No guides match that. Try another name or town.' : 'Guide pages are coming soon.'}</P> : null}
      </View>

      <View style={{ backgroundColor: colors.shallows, borderRadius: radius + 4, padding: 16, gap: 8, marginTop: 18 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.navy }}>Haven't fished here before?</Text>
        <P>Tell us the day and we'll pick a great guide for you.</P>
        <View style={{ alignSelf: 'flex-start' }}><Button title="Pick a guide for me" href="/trips/inshore-bay-fishing" /></View>
      </View>
      <View style={{ backgroundColor: '#fff', borderRadius: radius + 4, borderWidth: 1, borderColor: colors.line, padding: 16, gap: 8, marginTop: 12 }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.navy }}>Are you a fishing guide?</Text>
        <P muted>Get your own page, take bookings, and keep and message your own customer list.</P>
        <View style={{ alignSelf: 'flex-start' }}><Button title="Make my guide page" kind="secondary" href={session ? '/account?guide=1' : '/sign-in?mode=signup&guide=1&next=/account'} /></View>
      </View>
    </Page>
  );
}
