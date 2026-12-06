import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { FeedCard, Stars } from '../../components/Community';
import { callName, GuideAvatar, GuidePostComposer, GuideRequest, GuideStars } from '../../components/Guides';
import { Button, Card, H2, Notice, P, Page, Row, Seo } from '../../components/ui';
import { guidePosts, guideReviews, localFavorite, myReviewToken, publicGuides, setFavoriteGuide } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { SITE_URL } from '../../lib/format';
import { colors, radius } from '../../lib/theme';
import type { Guide, Post, Review } from '../../lib/types';

// A guide's own page: photo, about, where they fish, stars, request a day, their posts and photos, and reviews.
export default function GuidePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, profile, isAdmin, refresh } = useAuth();
  const [g, setG] = useState<Guide | null | undefined>(undefined);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [fav, setFav] = useState<string | null>(null);
  const [favBusy, setFavBusy] = useState(false);
  const [booking, setBooking] = useState(false);
  const { book } = useLocalSearchParams<{ book?: string }>();
  useEffect(() => { if (book) setBooking(true); }, [book]);

  const loadPosts = useCallback(() => { if (id) guidePosts(String(id)).then(setPosts); }, [id]);
  useEffect(() => {
    if (!id) return;
    publicGuides().then((all) => setG(all.find((x) => x.id === id) ?? null));
    guideReviews(String(id)).then(setReviews);
    loadPosts();
  }, [id, loadPosts]);
  useEffect(() => { if (session && id) myReviewToken(String(id)).then(setToken); }, [session, id]);
  useEffect(() => { setFav(profile?.favorite_guide_id ?? localFavorite()); }, [profile?.favorite_guide_id]);

  if (g === undefined) return <Page><P muted>Loading…</P></Page>;
  if (g === null) return <Page><H2>Guide not found</H2><P muted>This guide page isn't on the app anymore.</P><Row><Button title="See all guides" href="/guides" /></Row></Page>;

  const name = g.full_name || 'Guide';
  const first = callName(name);
  const isFav = fav === g.id;
  const own = session?.user.id === g.id;
  const toggleFav = async () => {
    setFavBusy(true);
    const next = isFav ? null : g.id;
    try { await setFavoriteGuide(next, Boolean(session)); setFav(next); if (session) refresh?.(); } catch { /* keep as is */ }
    setFavBusy(false);
  };
  const share = async () => {
    const url = `${SITE_URL}/guides/${g.id}`;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    try { if (nav?.share) await nav.share({ title: name, text: `Fish Port O'Connor with ${name}`, url }); else Linking.openURL(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`); } catch { /* closed */ }
  };
  const avg = reviews.length ? reviews.reduce((a, r) => a + r.stars, 0) / reviews.length : 0;

  return (
    <Page>
      <Seo title={`${name}, Port O'Connor fishing guide`} path={`/guides/${g.id}`}
        description={(g.bio || `Fish Port O'Connor with ${name}. See photos and reviews and request a day.`).slice(0, 160)} />
      <View style={{ maxWidth: 640, width: '100%', alignSelf: 'center' }}>
        <View style={{ backgroundColor: colors.navy, height: 96, borderRadius: radius + 4, marginBottom: -48, alignItems: 'flex-end', padding: 10 }}>
          <Pressable onPress={share} accessibilityRole="button" accessibilityLabel="Share this page" hitSlop={6}
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="share-outline" size={20} color="#fff" />
          </Pressable>
        </View>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <View style={{ borderWidth: 4, borderColor: colors.bg, borderRadius: 60 }}><GuideAvatar guide={g} size={104} /></View>
          <Text role="heading" style={{ fontSize: 26, fontWeight: '800', color: colors.navy, textAlign: 'center' }}>{name}</Text>
          <Text style={{ color: colors.water, fontWeight: '700' }}>Fishing guide</Text>
          {g.home_town ? <Row gap={6}><Ionicons name="home-outline" size={15} color={colors.muted} /><Text style={{ color: colors.muted }}>{`Lives in ${g.home_town}`}</Text></Row> : null}
          {g.fishing_waters ? <Row gap={6}><Ionicons name="fish-outline" size={15} color={colors.muted} /><Text style={{ color: colors.muted, textAlign: 'center' }}>{`Fishes ${g.fishing_waters}`}</Text></Row> : null}
          <GuideStars g={g} size={16} />
        </View>

        <Row gap={8} style={{ justifyContent: 'center', marginTop: 14 }}>
          <Button title="Request to book" onPress={() => setBooking(true)} />
          {!own ? (
            <Pressable onPress={toggleFav} disabled={favBusy} accessibilityRole="button" accessibilityState={{ selected: isFav }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: isFav ? colors.navy : colors.line, backgroundColor: isFav ? '#eaf2f5' : '#fff' }}>
              <Ionicons name={isFav ? 'heart' : 'heart-outline'} size={20} color={isFav ? '#c0392b' : colors.navy} />
              <Text style={{ fontWeight: '800', color: colors.navy }}>{isFav ? 'My guide' : 'Make my guide'}</Text>
            </Pressable>
          ) : <Button title="Edit my page" kind="secondary" href="/guide/profile" />}
        </Row>

        {g.bio ? <Card style={{ marginTop: 16 }}><P>{g.bio}</P></Card> : null}

        {booking ? (
          <>
            <H2>{`Request a day with ${first}`}</H2>
            <Card><GuideRequest guide={g} /></Card>
          </>
        ) : null}

        <H2>Posts and photos</H2>
        <View style={{ gap: 12 }}>
          <GuidePostComposer guideId={g.id} guideName={name} onPosted={loadPosts} />
          {!session ? <P muted>Sign in to post on this page or comment.</P> : null}
          {posts === null ? <P muted>Loading…</P> : posts.length ? posts.map((p) => (
            <FeedCard key={p.id} item={{ type: 'post', ...p }} me={session?.user.id} isAdmin={isAdmin} onChanged={loadPosts} pageOwner={g.id} />
          )) : <P muted>{own ? 'Post your first catch so customers can see what you do.' : `${first} hasn't posted yet.`}</P>}
        </View>

        <H2>Reviews</H2>
        {reviews.length ? (
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 }}>
            <Text style={{ fontSize: 40, fontWeight: '800', color: colors.navy }}>{avg.toFixed(1)}</Text>
            <View style={{ gap: 4 }}>
              <Stars value={Math.round(avg)} size={18} />
              <Text style={{ color: colors.muted }}>{`${reviews.length} review${reviews.length > 1 ? 's' : ''} from customers who fished with ${first}`}</Text>
            </View>
          </Card>
        ) : <P muted>{`No reviews yet. Only customers who fished with ${first} can leave one.`}</P>}
        {token && !own ? (
          <View style={{ marginBottom: 12 }}><Button title={`Review your trip with ${first}`} href={`/review/${token}`} /></View>
        ) : session && !own ? (
          <P muted style={{ fontSize: 13, marginBottom: 10 }}>{`You can review ${first} after you fish with them. One review per customer; a later trip updates it.`}</P>
        ) : null}
        <View style={{ gap: 12 }}>
          {reviews.map((r) => <FeedCard key={r.id} item={{ type: 'review', ...r }} />)}
        </View>
        {own ? <Notice>This is how customers see your page.</Notice> : null}
      </View>
    </Page>
  );
}
