import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Notifications } from '../components/Notifications';
import { Button, Card, Eyebrow, Field, H1, H2, Notice, P, Page, Row, Seo } from '../components/ui';
import { cancelBooking, localFavorite, myBookings, publicGuides, requestGuidePage, saveMyProfile, setFavoriteGuide, waiversFor } from '../lib/api';
import { callName, GuideAvatar } from '../components/Guides';
import { useAuth } from '../lib/auth';
import { listingPath, money, niceDate } from '../lib/format';
import { colors } from '../lib/theme';
import type { Booking, Guide, Listing, Profile, Waiver } from '../lib/types';

export const STATUS: Record<Booking['status'], { label: string; color: string }> = {
  requested: { label: 'Inquiry sent', color: colors.water },
  accepted: { label: 'Confirmed', color: colors.good },
  declined: { label: 'Declined', color: colors.bad },
  cancelled: { label: 'Cancelled', color: colors.muted },
};

export default function Account() {
  const { ready, session, profile, signOut } = useAuth();
  const [rows, setRows] = useState<(Booking & { listing: Listing | null })[] | null>(null);
  const [waivers, setWaivers] = useState<Waiver[]>([]);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const load = () => myBookings().then((r) => { setRows(r); waiversFor(r.filter((b) => b.listing?.kind === 'trip').map((b) => b.id)).then(setWaivers); });
  useEffect(() => { if (session) load(); }, [session]);

  if (!ready) return <Page><P>Loading…</P></Page>;
  if (!session) return (
    <Page>
      <Seo title="My trips" description="Your bookings." />
      <H1>My trips</H1>
      <P muted>Sign in to see your bookings, waivers and messages.</P>
      <View style={{ marginTop: 14, gap: 10, maxWidth: 360 }}>
        <Button title="Sign in" href="/sign-in?next=/account" />
        <Button title="Create account" kind="secondary" href="/sign-in?mode=signup&next=/account" />
      </View>
    </Page>
  );

  return (
    <Page>
      <Seo title="My trips" description="Your bookings." />
      <Eyebrow>Customer</Eyebrow>
      <H1>My trips</H1>
      <P muted>{profile?.full_name ? `${profile.full_name} · ` : ''}{session.user.email}</P>
      <Notifications />
      <H2>Bookings</H2>
      {rows === null ? <P>Loading…</P> : rows.length === 0 ? <P>No bookings yet. <Link href="/search"><Text style={{ color: colors.water }}>Find a place or a trip</Text></Link></P> : (
        <View style={{ gap: 12 }}>
          {rows.map((b) => (
            <Card key={b.id} style={{ gap: 4 }}>
              <Text style={{ color: STATUS[b.status].color, fontWeight: '800' }}>{STATUS[b.status].label}</Text>
              {b.listing ? <Link href={listingPath(b.listing) as never}><Text style={{ fontSize: 18, fontWeight: '700', color: colors.navy }}>{b.listing.title}</Text></Link> : null}
              <P>{b.start_date === b.end_date ? niceDate(b.start_date) : `${niceDate(b.start_date)} → ${niceDate(b.end_date)}`}{b.start_time ? ` · ${b.start_time}` : ''} · {b.guests} guests</P>
              {b.host_note ? <Notice>{`From the host: ${b.host_note}`}</Notice> : null}
              {b.status === 'accepted' && b.review_token && b.start_date <= today ? (
                <Row><Button small title={b.listing?.kind === 'stay' ? 'Review your stay' : 'Leave a review and photos'} href={`/review/${b.review_token}`} /></Row>
              ) : null}
              {b.listing?.kind === 'trip' && (b.status === 'requested' || b.status === 'accepted') ? (
                waivers.some((w) => w.booking_id === b.id && w.signer_id === session.user.id)
                  ? <Text style={{ color: colors.good, fontWeight: '700' }}>Waiver signed</Text>
                  : <Row><Button small title="Sign trip waiver" href={`/waiver/${b.id}`} /></Row>
              ) : null}
              {b.status === 'requested' || b.status === 'accepted' ? (
                <Row><Button small kind="ghost" title="Cancel" onPress={async () => { await cancelBooking(b.id); load(); }} /></Row>
              ) : null}
            </Card>
          ))}
        </View>
      )}
      {profile ? <MyGuide profile={profile} /> : null}
      {profile ? <ProfileCard profile={profile} /> : null}
      {profile ? <GuideSignup profile={profile} /> : null}
      <View style={{ marginTop: 24, maxWidth: 200 }}><Button title="Sign out" kind="ghost" onPress={signOut} /></View>
    </Page>
  );
}

function ProfileCard({ profile }: { profile: Profile }) {
  const { refresh } = useAuth();
  const [f, setF] = useState({
    full_name: profile.full_name, phone: profile.phone ?? '', home_city: profile.home_city ?? '',
    marketing_email: profile.marketing_email, marketing_sms: profile.marketing_sms,
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  async function save() {
    setBusy(true); setMsg(null);
    try {
      await saveMyProfile({ ...f, phone: f.phone.trim() || null, home_city: f.home_city.trim() || null });
      await refresh();
      setMsg({ tone: 'good', text: 'Saved.' });
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
    setBusy(false);
  }
  return (
    <>
      <H2>Your profile</H2>
      <Card style={{ maxWidth: 620 }}>
        <Field label="Name" value={f.full_name} onChangeText={(t) => setF({ ...f, full_name: t })} />
        <Field label="Mobile phone" keyboardType="phone-pad" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} />
        <Field label="Home city" placeholder="Houston, TX" value={f.home_city} onChangeText={(t) => setF({ ...f, home_city: t })} />
        <Consent label="Email me deals, open dates and fishing reports" value={f.marketing_email} onChange={(v) => setF({ ...f, marketing_email: v })} />
        <Consent label="Text me deals and last-minute openings" value={f.marketing_sms} onChange={(v) => setF({ ...f, marketing_sms: v })} />
        <P muted style={{ fontSize: 13, marginVertical: 8 }}>
          Booking updates always come to you. Deals are optional: turn them off here any time, reply STOP to a text, or use the unsubscribe link in an email. Message and data rates may apply.
        </P>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <Button title="Save profile" onPress={save} busy={busy} />
      </Card>
    </>
  );
}

function Consent({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 6 }}>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.water, false: colors.line }} />
      <Text style={{ fontSize: 15, color: colors.text, flexShrink: 1 }}>{label}</Text>
    </View>
  );
}

// The customer's favorite guide. Their guide always shows first in lists and Plan a trip.
function MyGuide({ profile }: { profile: Profile }) {
  const { refresh } = useAuth();
  const [guides, setGuides] = useState<Guide[]>([]);
  useEffect(() => { publicGuides().then(setGuides); }, []);
  // Picked before signing in? Keep it on the account.
  useEffect(() => {
    const local = localFavorite();
    if (!profile.favorite_guide_id && local) setFavoriteGuide(local, true).then(() => refresh()).catch(() => {});
  }, [profile.favorite_guide_id]);
  if (profile.team_type === 'guide') return null;
  const g = guides.find((x) => x.id === profile.favorite_guide_id);
  return (
    <>
      <H2>Your guide</H2>
      <Card style={{ maxWidth: 620, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {g ? <GuideAvatar guide={g} size={52} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.navy }}>{g ? g.full_name : "Haven't picked one yet"}</Text>
          <P muted style={{ fontSize: 14 }}>{g ? 'They show first when you plan a trip.' : "Fished here before? Pick your guide. New here? We'll pick a great one for you."}</P>
        </View>
        <Button small kind={g ? 'ghost' : 'primary'} title={g ? 'Change' : 'Pick'} href={g ? '/guides' : '/guides'} />
      </Card>
      {g ? <View style={{ marginTop: 8, maxWidth: 260 }}><Button title={`Book ${callName(g.full_name)}`} href={`/guides/${g.id}?book=1`} /></View> : null}
    </>
  );
}

// "I'm a fishing guide": ask for a guide page; the office approves it.
function GuideSignup({ profile }: { profile: Profile }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (profile.team_type === 'guide' && (profile.role === 'partner' || profile.role === 'admin')) {
    return <View style={{ marginTop: 18, maxWidth: 300 }}><Button title="Edit my guide page" kind="secondary" href="/guide/profile" /></View>;
  }
  return (
    <>
      <H2>Are you a fishing guide?</H2>
      <Card style={{ maxWidth: 620, gap: 8 }}>
        {profile.guide_requested_at ? (
          <P>{"Thanks! The office has your request and will approve your guide page soon. You'll get a text."}</P>
        ) : (
          <>
            <P>Get your own guide page with your photos and reviews, take booking requests, and keep and message your own customer list.</P>
            {err ? <Notice tone="bad">{err}</Notice> : null}
            <Row><Button title="Ask for a guide page" busy={busy} onPress={async () => {
              setBusy(true); setErr('');
              try { await requestGuidePage(); await refresh(); } catch (e) { setErr((e as Error).message); }
              setBusy(false);
            }} /></Row>
          </>
        )}
      </Card>
    </>
  );
}
