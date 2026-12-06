import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, Text, TextInput, View } from 'react-native';
import {
  addBoatGuide, boatGuideOptions, bookingBoats, createPost, guideBusy, guidePricing, liveCatalog, sponsors, uploadPhotos, type BoatRow,
} from '../lib/api';
import { useAuth } from '../lib/auth';
import { addDays, iso, niceDate } from '../lib/format';
import { colors, radius } from '../lib/theme';
import type { Booking, Guide, Listing, Sponsor } from '../lib/types';
import { Calendar, type DayMark } from './Calendar';
import { InquiryForm } from './InquiryForm';
import { PhotoPicker, Stars } from './Community';
import { Button, Chip, Notice, OptIn, P, Row } from './ui';

export function GuideAvatar({ guide, size = 56 }: { guide: Pick<Guide, 'full_name' | 'photo_url'>; size?: number }) {
  return guide.photo_url ? (
    <Image source={{ uri: guide.photo_url }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.busy }} />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.4 }}>{(guide.full_name || 'G').slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

export function GuideStars({ g, size = 14 }: { g: Pick<Guide, 'avg' | 'count'>; size?: number }) {
  if (!g.count) return <Text style={{ color: colors.muted, fontSize: 13 }}>New on the app</Text>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Stars value={Math.round(g.avg ?? 0)} size={size} />
      <Text style={{ color: colors.muted, fontSize: 13 }}>{`${(g.avg ?? 0).toFixed(1)} (${g.count})`}</Text>
    </View>
  );
}

// Your favorite guide first, then guides you've fished with, then everyone else. Never push someone away from their guide.
export function sortGuides(list: Guide[], fav: string | null, fished: string[]) {
  const rank = (g: Guide) => (g.id === fav ? 0 : fished.includes(g.id) ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || (b.count - a.count) || (a.full_name || '').localeCompare(b.full_name || ''));
}

// What to call a guide in a sentence: "Capt. Rhino" from "Fishing Tails Guide Service (Capt. Rhino)", "Capt. Mike" from "Capt. Mike Torres", else the first name.
export function callName(full: string | null | undefined) {
  const n = (full || '').trim();
  if (!n) return 'your guide';
  const inner = n.match(/\(([^)]+)\)/);
  if (inner) return inner[1].replace(/\.(?=\S)/, '. ').trim();
  const w = n.split(/\s+/);
  if (/^(capt\.?|captain)$/i.test(w[0]) && w[1]) return `${w[0]} ${w[1]}`;
  return n.length <= 20 ? n : w[0];
}

export const priceLine = (price: number, perBoat: number) => `$${price.toLocaleString()} a boat · half day · up to ${perBoat} people · bait, fuel and tackle included`;

// Request to book on a guide's page: the guide's calendar (taken days greyed out), trip, time and group size.
export function GuideRequest({ guide }: { guide: Guide }) {
  const [trips, setTrips] = useState<Listing[]>([]);
  const [pricing, setPricing] = useState({ price: 700, perBoat: 4 });
  const [busy, setBusy] = useState<Record<string, DayMark>>({});
  const [today, setToday] = useState('');
  const [tripId, setTripId] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [guests, setGuests] = useState(2);
  const [sent, setSent] = useState<{ email: string } | null | undefined>(undefined);
  useEffect(() => {
    const t = iso(new Date());
    setToday(t);
    guideBusy(guide.id, t).then(setBusy);
    guidePricing().then(setPricing);
    liveCatalog().then((c) => {
      const f = c.listings.filter((l) => l.kind === 'trip' && l.category === 'fishing' && l.published);
      setTrips(f);
      setTripId((x) => x || f[0]?.id || '');
    });
  }, [guide.id]);
  const trip = trips.find((t) => t.id === tripId);
  useEffect(() => { setTime(trip?.start_times[0] ?? null); }, [tripId, trips.length]);
  const boats = Math.max(1, Math.ceil(guests / pricing.perBoat));
  const name = guide.full_name || 'This guide';
  const call = callName(guide.full_name);
  const here = typeof window !== 'undefined' ? `${window.location.pathname}?book=1` : `/guides/${guide.id}`;

  if (sent !== undefined) {
    return (
      <View style={{ gap: 8 }}>
        <Ionicons name="checkmark-circle" size={40} color={colors.good} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.navy }}>{`Request sent to ${call}`}</Text>
        <P>{`${name} gets a text right now. When they accept, you'll get a text and email${sent ? ` at ${sent.email}` : ''} with their welcome message and number.`}</P>
        {sent === null ? <Row><Button title="Go to My trips" href="/account" /></Row> : null}
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontWeight: '700', color: colors.navy }}>{priceLine(pricing.price, pricing.perBoat)}</Text>
      <View>
        <Text style={lbl}>Trip</Text>
        <Row gap={8}>{trips.map((t) => <Chip key={t.id} label={t.title} active={t.id === tripId} onPress={() => setTripId(t.id)} />)}</Row>
      </View>
      <View>
        <Text style={lbl}>{`Pick a day ${call} is free`}</Text>
        {today ? <Calendar busy={busy} start={day} end={day} onChange={(s) => setDay(s)} months={1} today={today} /> : null}
        <P muted style={{ fontSize: 13, marginTop: 4 }}>Crossed-out days are taken.</P>
      </View>
      {trip?.start_times.length ? (
        <View>
          <Text style={lbl}>Time</Text>
          <Row gap={8}>{trip.start_times.map((t) => <Chip key={t} label={t} active={t === time} onPress={() => setTime(t)} />)}</Row>
        </View>
      ) : null}
      <View>
        <Text style={lbl}>How many people</Text>
        <Row gap={14}>
          <Round icon="remove" label="One fewer person" onPress={() => setGuests(Math.max(1, guests - 1))} />
          <Text style={{ fontSize: 22, fontWeight: '800', color: colors.navy, minWidth: 34, textAlign: 'center' }}>{guests}</Text>
          <Round icon="add" label="One more person" onPress={() => setGuests(Math.min(16, guests + 1))} />
        </Row>
      </View>
      <Notice>{boats > 1
        ? `${guests} people is ${boats} boats ($${(boats * pricing.price).toLocaleString()}). Just ask ${call}; they line up the other guide${boats > 2 ? 's' : ''}.`
        : `1 boat · $${pricing.price.toLocaleString()} for the trip.`}</Notice>
      {day ? <Text style={{ fontWeight: '800', color: colors.navy }}>{`${niceDate(day)}${time ? ` · ${time}` : ''} · ${trip?.title ?? ''}`}</Text> : null}
      <InquiryForm
        items={(notes) => [{ listing_id: tripId, start_date: day!, end_date: day!, start_time: time, guests, guide_id: guide.id,
          notes: [`Asked for ${name}.`, boats > 1 ? `${boats} boats.` : '', notes].filter(Boolean).join(' ') }]}
        next={here} buttonTitle={`Send request to ${call}`} ready={Boolean(tripId)}
        check={() => (!day ? 'Pick a day on the calendar.' : busy[day] ? `${call} is taken that day. Pick another.` : null)}
        notesPlaceholder="Kids' ages, first time fishing, what you want to catch…"
        onSent={(g) => setSent(g)} />
    </View>
  );
}

function Round({ icon, onPress, label }: { icon: string; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon as never} size={22} color={colors.navy} />
    </Pressable>
  );
}

// For the guide the customer asked for: who's on each boat, and pick the next guide (or one at random).
export function BoatsPanel({ booking }: { booking: Booking }) {
  const [rows, setRows] = useState<BoatRow[] | null>(null);
  const [options, setOptions] = useState<{ id: string; full_name: string; photo_url: string | null; home_town: string | null }[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const boats = booking.boats ?? 1;
  const load = () => {
    bookingBoats(booking.id).then(setRows);
    boatGuideOptions(booking.id).then(setOptions).catch(() => setOptions([]));
  };
  useEffect(load, [booking.id]);
  const live = (rows ?? []).filter((r) => r.status !== 'declined');
  const need = boats - live.length;
  const send = async (id: string | null) => {
    setBusy(true); setErr('');
    try { await addBoatGuide(booking.id, id); setPick(null); load(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  if (boats < 2) return null;
  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, marginTop: 6 }}>
      <Text style={{ fontWeight: '800', color: colors.navy }}>{`${booking.guests} people · ${boats} boats`}</Text>
      {(rows ?? []).map((r) => (
        <Row key={r.assignment_id} gap={8}>
          <Ionicons name={r.status === 'accepted' ? 'checkmark-circle' : r.status === 'declined' ? 'close-circle' : 'time-outline'} size={18}
            color={r.status === 'accepted' ? colors.good : r.status === 'declined' ? colors.bad : colors.water} />
          <Text style={{ color: colors.text }}>{`${r.name} · ${r.status === 'accepted' ? 'on board' : r.status === 'declined' ? "can't make it" : 'asked, waiting'}`}</Text>
        </Row>
      ))}
      {need > 0 && booking.status !== 'cancelled' && booking.status !== 'declined' ? (
        <>
          <Text style={{ color: colors.muted }}>{`Pick the guide for ${need > 1 ? `the other ${need} boats` : 'the other boat'}. They get a text to accept.`}</Text>
          {options === null ? <P muted>Finding guides free that day…</P> : options.length ? (
            <View style={{ gap: 6 }}>
              {options.map((o) => (
                <Pressable key={o.id} onPress={() => setPick(o.id === pick ? null : o.id)} accessibilityRole="button"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: radius, borderWidth: 1.5, borderColor: pick === o.id ? colors.navy : colors.line, backgroundColor: pick === o.id ? '#eaf2f5' : '#fff' }}>
                  <GuideAvatar guide={o} size={34} />
                  <Text style={{ flex: 1, fontWeight: '700', color: colors.navy }}>{o.full_name || 'Guide'}{o.home_town ? <Text style={{ color: colors.muted, fontWeight: '400' }}>{` · ${o.home_town}`}</Text> : null}</Text>
                  {pick === o.id ? <Ionicons name="checkmark-circle" size={20} color={colors.navy} /> : null}
                </Pressable>
              ))}
              <Row gap={8}>
                <Button small title="Ask this guide" disabled={!pick} busy={busy && Boolean(pick)} onPress={() => send(pick)} />
                <Button small kind="secondary" title="Pick at random" busy={busy && !pick} onPress={() => send(null)} />
              </Row>
            </View>
          ) : <Notice>No other guides are free that day on the app. Call the office at 361-210-8494.</Notice>}
          {err ? <Notice tone="bad">{err}</Notice> : null}
        </>
      ) : null}
    </View>
  );
}

// A small ad between Community posts.
export function SponsorCard({ s }: { s: Sponsor }) {
  return (
    <Pressable onPress={() => s.link_url && Linking.openURL(s.link_url)} accessibilityRole="link"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fbfaf6', borderRadius: radius + 4, borderWidth: 1, borderColor: colors.line, padding: 12 }}>
      {s.image_url ? <Image source={{ uri: s.image_url }} style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: colors.busy }} resizeMode="cover" /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, letterSpacing: 1, textTransform: 'uppercase' }}>Sponsor</Text>
        <Text style={{ fontWeight: '800', color: colors.navy, fontSize: 16 }} numberOfLines={1}>{s.name}</Text>
        {s.blurb ? <Text style={{ color: colors.text, fontSize: 14 }} numberOfLines={2}>{s.blurb}</Text> : null}
      </View>
      {s.link_url ? <Ionicons name="open-outline" size={18} color={colors.water} /> : null}
    </Pressable>
  );
}

export function useSponsors() {
  const [list, setList] = useState<Sponsor[]>([]);
  useEffect(() => { sponsors().then(setList); }, []);
  return list;
}

// Dates helper for "is the guide free on every day of this trip".
export function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
}

export const useToday = () => {
  const [t, setT] = useState('');
  useEffect(() => setT(iso(new Date())), []);
  return t;
};

export const townsOf = (list: Guide[]) => Array.from(new Set(list.map((g) => (g.home_town || '').trim()).filter(Boolean))).sort();

const lbl = { fontSize: 13, fontWeight: '600' as const, color: colors.muted, marginBottom: 8, textTransform: 'uppercase' as const, letterSpacing: 0.5 };

// Post on a guide's page. The guide's own posts can also show in Community; anyone else's stay on the guide's page.
export function GuidePostComposer({ guideId, guideName, onPosted }: { guideId: string; guideName: string; onPosted: () => void }) {
  const { session, isAdmin } = useAuth();
  const own = session?.user.id === guideId;
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]);
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  if (!session) return null;
  const post = async () => {
    setBusy(true); setErr('');
    try {
      const urls = await uploadPhotos(`posts/${session.user.id}`, photos.map((p) => p.blob));
      await createPost(body, urls, null, { guideId, inCommunity: own ? share : false });
      setBody(''); setPhotos([]); setOpen(false); setSent(!isAdmin); onPosted();
    } catch (e) { setErr((e as Error).message || 'Could not post. Try again.'); }
    setBusy(false);
  };
  if (!open) {
    return (
      <View style={{ gap: 8 }}>
        {sent ? <Notice tone="good">Posted. It shows for everyone as soon as it's approved, usually the same day.</Notice> : null}
        <Pressable onPress={() => { setOpen(true); setSent(false); }} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: radius + 4, borderWidth: 1, borderColor: colors.line, padding: 14 }}>
          <Ionicons name="camera" size={22} color={colors.water} />
          <Text style={{ flex: 1, color: colors.muted, fontSize: 16 }}>{own ? 'Post a catch, a report or a photo…' : `Write on ${callName(guideName)}'s page…`}</Text>
          <Ionicons name="add-circle" size={28} color={colors.navy} />
        </Pressable>
      </View>
    );
  }
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: radius + 4, borderWidth: 1, borderColor: colors.water, padding: 14, gap: 12 }}>
      <PhotoPicker value={photos} onChange={setPhotos} />
      <TextInput value={body} onChangeText={setBody} multiline maxLength={2000} placeholder={own ? "Today's catch, the bite, conditions…" : 'Say thanks, share your trip photos…'}
        placeholderTextColor="#98a3ad" style={{ minHeight: 90, borderWidth: 1, borderColor: colors.line, borderRadius: radius, padding: 12, fontSize: 16, color: colors.text, textAlignVertical: 'top', outlineStyle: 'none' } as never} />
      {own ? <OptIn label="Also show it in Community" value={share} onChange={setShare} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row gap={10}>
        <Button title="Cancel" kind="ghost" onPress={() => { setOpen(false); setErr(''); }} />
        <Button title={busy ? 'Posting…' : 'Post'} onPress={post} busy={busy} disabled={!body.trim() && !photos.length} />
      </Row>
    </View>
  );
}
