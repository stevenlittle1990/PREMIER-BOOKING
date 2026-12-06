import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, Text, View } from 'react-native';
import { Calendar, type DayMark } from '../../components/Calendar';
import { FeedCard, PhotoPicker } from '../../components/Community';
import { GuideAvatar } from '../../components/Guides';
import { BigMap } from '../../components/BigMap';
import { Notifications } from '../../components/Notifications';
import { TeamCalendar } from '../../components/TeamCalendar';
import { DateField, GuestField } from '../../components/DateField';
import { Button, Card, Chip, Eyebrow, Field, H1, H2, Notice, OptIn, P, Page, Row, Seo, Stat } from '../../components/ui';
import {
  addTeamMember, allAreas, assign, assignmentsFor, customers, decideBooking, hostBookings, hostCalendar, hostListings, revealTin, saveArea,
  saveBay, saveSetting, getSetting, announcementAudience, sendAnnouncement, setRole, slugify, team, toggleBlocked, unassign, waiversFor, waiverText, type PendingMember,
  pendingCommunityCount, approvalQueue, pendingComments, moderate, guideSignups, approveGuide, sponsors, saveSponsor, removeSponsor, updateBooking, addWaiver, updateWaiver, deleteWaiver, guestContacts, uploadPhotos, type GuestContact, addedCustomers, saveAddedCustomer, removeAddedCustomer, type AddedCustomer,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { addDays, iso, money, niceDate, rateLabel } from '../../lib/format';
import { hasDatabase } from '../../lib/supabase';
import { catalog } from '../../lib/catalog';
import { colors } from '../../lib/theme';
import {
  CATEGORY_LABELS, TEAM_TYPES, WORKER_TYPES, type Area, type Assignment, type BaySystem, type Booking, type Listing, type Profile, type TaxForm, type Waiver,
} from '../../lib/types';
import { STATUS } from '../account';

type Tab = 'overview' | 'sponsors' | 'email' | 'bookings' | 'calendar' | 'map' | 'listings' | 'houses' | 'trips' | 'triptypes' | 'approvals' | 'team' | 'customers' | 'waivers' | 'areas' | 'settings';
type BookingRow = Booking & { listing: Listing | null };
type Ctx = { bookings: BookingRow[]; listings: Listing[]; assignments: Assignment[]; people: Profile[]; waivers: Waiver[]; reload: () => void; isAdmin: boolean; go: (t: Tab) => void };

export default function HostDashboard() {
  const { ready, session, isHost, isAdmin, profile } = useAuth();
  // The tab lives in the address (?tab=) so the toolbar at the top and the bottom tabs can open it and light up.
  const { tab: urlTab } = useLocalSearchParams<{ tab?: string }>();
  const tab = (urlTab || 'overview') as Tab;
  const setTab = useCallback((t: Tab) => router.setParams({ tab: t }), []);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [people, setPeople] = useState<Profile[]>([]);
  const [waivers, setWaivers] = useState<Waiver[]>([]);
  const load = useCallback(async () => {
    const [b, l] = await Promise.all([hostBookings(), hostListings()]);
    setBookings(b); setListings(l);
    const ids = b.map((x) => x.id);
    const [a, w] = await Promise.all([assignmentsFor(ids), waiversFor(ids)]);
    setAssignments(a); setWaivers(w);
  }, []);
  useEffect(() => { if (isHost) load(); }, [isHost, load]);
  useEffect(() => { if (isAdmin) team().then((t) => setPeople(t.members)); }, [isAdmin]);
  const [toApprove, setToApprove] = useState(0);
  const countApprovals = useCallback(() => { if (isAdmin) pendingCommunityCount().then(setToApprove); }, [isAdmin]);
  useEffect(countApprovals, [countApprovals]);

  if (!hasDatabase) return <Page><H1>Dashboard</H1><Notice>The dashboard opens once the database is connected.</Notice></Page>;
  if (!ready) return <Page><P>Loading…</P></Page>;
  if (!session) return <Page><H1>Dashboard</H1><P>Sign in to manage bookings.</P><View style={{ maxWidth: 200, marginTop: 12 }}><Button title="Sign in" href="/sign-in?next=/host" /></View></Page>;
  if (!isHost) return <Page><H1>Dashboard</H1><P>This account isn't on the team yet. Ask the admin to add your email.</P></Page>;

  const pending = bookings.filter((b) => b.status === 'requested');
  const tabs: [Tab, string][] = isAdmin ? [
    ['overview', 'Overview'], ['approvals', `Approvals${toApprove ? ` (${toApprove})` : ''}`], ['houses', 'Houses'], ['trips', 'Fishing guides'], ['bookings', `Bookings${pending.length ? ` (${pending.length})` : ''}`],
    ['calendar', 'Calendar'], ['email', 'Email'], ['team', 'Team'], ['customers', 'Customer list'], ['map', 'Map'], ['waivers', 'Waivers'], ['areas', 'Areas'], ['settings', 'Settings'], ['sponsors', 'Sponsor ads'], ['triptypes', 'Trip types'],
  ] : [['overview', 'Overview'], ['bookings', `Bookings${pending.length ? ` (${pending.length})` : ''}`], ['calendar', 'Calendar'], ['listings', 'Listings']];
  const ctx: Ctx = { bookings, listings, assignments, people, waivers, reload: load, isAdmin, go: setTab };
  return (
    <Page>
      <Seo title="Dashboard" description="Manage bookings, crew, calendars and listings." />
      <Eyebrow>{`${isAdmin ? 'Admin' : 'Owner'} · ${profile?.full_name || session.user.email}`}</Eyebrow>
      <H1>{(tabs.find(([k]) => k === tab)?.[1] ?? 'Overview').replace(/ \(\d+\)$/, '')}</H1>
      <View style={{ height: 8 }} />
      {tab === 'overview' ? <Overview {...ctx} /> : null}
      {tab === 'bookings' ? <Requests {...ctx} /> : null}
      {tab === 'calendar' ? <Calendars {...ctx} /> : null}
      {tab === 'map' ? <MapTab listings={listings} /> : null}
      {tab === 'listings' ? <Listings listings={listings} /> : null}
      {tab === 'approvals' && isAdmin ? <Approvals onChange={countApprovals} /> : null}
      {tab === 'houses' ? <Listings listings={listings} kind="stay" /> : null}
      {tab === 'trips' ? (isAdmin ? <Guides people={people} go={setTab} /> : <Listings listings={listings} kind="trip" />) : null}
      {tab === 'triptypes' ? <Listings listings={listings} kind="trip" /> : null}
      {tab === 'team' && isAdmin ? <Team onChange={() => team().then((t) => setPeople(t.members))} /> : null}
      {tab === 'customers' && isAdmin ? <Customers {...ctx} /> : null}
      {tab === 'email' && isAdmin ? <MessageAll /> : null}
      {tab === 'waivers' && isAdmin ? <Waivers {...ctx} /> : null}
      {tab === 'areas' && isAdmin ? <Areas /> : null}
      {tab === 'settings' && isAdmin ? <Settings {...ctx} /> : null}
      {tab === 'sponsors' && isAdmin ? <Sponsors /> : null}
    </Page>
  );
}

function Overview({ bookings, assignments, waivers, go, isAdmin, listings, people, reload }: Ctx) {
  const today = iso(new Date());
  const week = addDays(today, 7);
  const pending = bookings.filter((b) => b.status === 'requested');
  const upcoming = bookings.filter((b) => b.status === 'accepted' && b.end_date >= today);
  const thisWeek = upcoming.filter((b) => b.start_date <= week);
  const trips = upcoming.filter((b) => b.listing?.kind === 'trip');
  const noCrew = trips.filter((b) => !assignments.some((a) => a.booking_id === b.id && a.status !== 'declined'));
  const unanswered = assignments.filter((a) => a.status === 'pending' && upcoming.some((b) => b.id === a.booking_id));
  const declined = assignments.filter((a) => a.status === 'declined' && upcoming.some((b) => b.id === a.booking_id));
  const noWaiver = trips.filter((b) => !waivers.some((w) => w.booking_id === b.id));
  const [toApprove, setToApprove] = useState(0);
  useEffect(() => { if (isAdmin) pendingCommunityCount().then(setToApprove); }, [isAdmin]);
  return (
    <View style={{ gap: 12 }}>
      <Row gap={10}>
        <Stat value={pending.length} label="Requests waiting" tone={pending.length ? 'warn' : undefined} onPress={() => go('bookings')} />
        <Stat value={thisWeek.length} label="Coming up this week" onPress={() => go('calendar')} />
        {isAdmin ? <Stat value={noCrew.length} label="Trips with no crew" tone={noCrew.length ? 'warn' : undefined} onPress={() => go('bookings')} /> : null}
        {isAdmin ? <Stat value={noWaiver.length} label="Trips missing a waiver" tone={noWaiver.length ? 'warn' : undefined} onPress={() => go('waivers')} /> : null}
        {isAdmin ? <Stat value={toApprove} label="Photos and reviews to approve" tone={toApprove ? 'warn' : undefined} onPress={() => go('approvals')} /> : null}
      </Row>
      <Card style={{ gap: 6 }}>
        <Eyebrow>Owner briefing</Eyebrow>
        <Text role="heading" style={{ fontSize: 24, color: colors.navy }}>Needs attention</Text>
        {pending.map((b) => <Attention key={b.id} text={`New request: ${b.guest_name}, ${b.listing?.title ?? ''}, ${niceDate(b.start_date)}`} onPress={() => go('bookings')} />)}
        {noCrew.map((b) => <Attention key={`c${b.id}`} text={`Assign a guide: ${b.listing?.title ?? ''}, ${niceDate(b.start_date)}`} onPress={() => go('bookings')} />)}
        {declined.map((a) => <Attention key={`d${a.id}`} text={`A crew member declined ${bookings.find((b) => b.id === a.booking_id)?.listing?.title ?? 'a job'}. Assign someone else.`} onPress={() => go('bookings')} />)}
        {unanswered.length ? <Attention text={`${unanswered.length} job${unanswered.length > 1 ? 's' : ''} waiting on a guide to accept`} onPress={() => go('calendar')} /> : null}
        {toApprove ? <Attention text={`${toApprove} community post${toApprove > 1 ? 's or reviews' : ' or review'} waiting for your approval`} onPress={() => go('approvals')} /> : null}
        {!pending.length && !noCrew.length && !declined.length && !unanswered.length && !toApprove ? <P muted>All caught up.</P> : null}
      </Card>
      <Card style={{ gap: 6 }}>
        <Eyebrow>Calendar</Eyebrow>
        <Text role="heading" style={{ fontSize: 24, color: colors.navy }}>Trips, charters and stays</Text>
        <P muted>Tap a booking on the calendar to see it and make changes: date, time, guests, the guide or crew, notes, or cancel it.</P>
        <BookingsCalendar bookings={bookings} assignments={assignments} people={people} listings={listings} isAdmin={isAdmin} reload={reload} waivers={waivers} go={go} />
      </Card>
      <Notifications />
      {isAdmin ? (
        <Card style={{ gap: 8 }}>
          <Eyebrow>Other tools</Eyebrow>
          <Row gap={8}>
            {([['approvals', `Approvals${toApprove ? ` (${toApprove})` : ''}`], ['bookings', `Booking requests${pending.length ? ` (${pending.length})` : ''}`], ['waivers', 'All waivers'], ['team', 'Team'], ['map', 'Map'], ['areas', 'Areas'], ['settings', 'Settings'], ['sponsors', 'Sponsor ads'], ['triptypes', 'Trip types']] as [Tab, string][])
              .map(([k, label]) => <Chip key={k} label={label} onPress={() => go(k)} />)}
            <Chip label="Guide view" onPress={() => router.push('/guide' as never)} />
            <Chip label="Guides page" onPress={() => router.push('/guides' as never)} />
          </Row>
        </Card>
      ) : null}
    </View>
  );
}

// Edit one booking from the calendar. Saves straight to the booking; the guide's own calendar updates with it.
function BookingEditor({ b, listings, people, crew, reload, onClose }: {
  b: BookingRow; listings: Listing[]; people: Profile[]; crew: Assignment[]; reload: () => void; onClose: () => void;
}) {
  const [f, setF] = useState({
    listing_id: b.listing_id, start_date: b.start_date, end_date: b.end_date, start_time: b.start_time ?? '', guests: b.guests,
    guest_name: b.guest_name, guest_phone: b.guest_phone ?? '', guest_email: b.guest_email ?? '', notes: b.notes ?? '', host_note: b.host_note ?? '',
    total: b.total_cents ? String(b.total_cents / 100) : '',
  });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [sureCancel, setSureCancel] = useState(false);
  const listing = listings.find((l) => l.id === f.listing_id) ?? b.listing;
  const isTrip = listing?.kind === 'trip';
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setMsg(null); };
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.getElementById('booking-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  async function run(label: string, fn: () => Promise<void>, done: string) {
    setBusy(label); setMsg(null);
    try { await fn(); setMsg({ tone: 'good', text: done }); reload(); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
    setBusy('');
  }
  const save = () => run('save', async () => {
    if (!f.start_date) throw new Error('Pick a date.');
    const end = isTrip ? f.start_date : f.end_date;
    if (!isTrip && (!end || end <= f.start_date)) throw new Error('Check-out has to be after check-in.');
    await updateBooking(b.id, {
      listing_id: f.listing_id, start_date: f.start_date, end_date: end, start_time: f.start_time.trim() || null, guests: f.guests,
      guest_name: f.guest_name.trim(), guest_phone: f.guest_phone.trim() || null, guest_email: f.guest_email.trim(),
      notes: f.notes.trim() || null, host_note: f.host_note.trim() || null, total_cents: Math.round((Number(f.total) || 0) * 100),
    });
  }, 'Saved.');
  const sameKind = listings.filter((l) => l.kind === (listing?.kind ?? 'trip'));
  return (
    <View nativeID="booking-editor">
      <Card style={{ gap: 8, borderColor: colors.water, borderWidth: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: STATUS[b.status].color, fontWeight: '800' }}>{b.status === 'requested' ? 'New inquiry' : STATUS[b.status].label}</Text>
          <Text style={{ color: colors.water, fontWeight: '700' }} onPress={onClose}>Close</Text>
        </View>
        <Text role="heading" style={{ fontSize: 22, color: colors.navy }}>{listing?.title ?? 'Booking'}</Text>
        <Text style={lbl}>{isTrip ? 'Trip' : 'House'}</Text>
        <Row gap={8}>{sameKind.map((l) => <Chip key={l.id} label={l.title} active={f.listing_id === l.id} onPress={() => set({ listing_id: l.id })} />)}</Row>
        <Row gap={10} style={{ flexWrap: 'nowrap', alignItems: 'flex-start', marginTop: 6 }}>
          <View style={{ flex: 1, minWidth: 0 }}><DateField label={isTrip ? 'Date' : 'Check-in'} value={f.start_date} onChange={(d) => set({ start_date: d })} /></View>
          {isTrip
            ? <View style={{ flex: 1, minWidth: 0 }}><Field label="Start time" value={f.start_time} onChangeText={(t) => set({ start_time: t })} placeholder="6:30 AM" /></View>
            : <View style={{ flex: 1, minWidth: 0 }}><DateField label="Check-out" value={f.end_date} onChange={(d) => set({ end_date: d })} /></View>}
        </Row>
        <Row gap={10} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}><GuestField value={f.guests} onChange={(n) => set({ guests: n ?? 1 })} anyLabel={null} max={40} /></View>
          <View style={{ flex: 1, minWidth: 0 }}><Field label="Price quoted ($)" keyboardType="decimal-pad" value={f.total} onChangeText={(t) => set({ total: t })} placeholder="Optional" /></View>
        </Row>
        <Field label="Guest name" value={f.guest_name} onChangeText={(t) => set({ guest_name: t })} />
        <Row gap={10} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}><Field label="Phone" keyboardType="phone-pad" value={f.guest_phone} onChangeText={(t) => set({ guest_phone: t })} /></View>
          <View style={{ flex: 1, minWidth: 0 }}><Field label="Email" autoCapitalize="none" keyboardType="email-address" value={f.guest_email} onChangeText={(t) => set({ guest_email: t })} /></View>
        </Row>
        <Row gap={14}>
          {f.guest_phone ? <Text style={{ color: colors.water, fontWeight: '700' }} onPress={() => Linking.openURL(`tel:${f.guest_phone}`)}>Call guest</Text> : null}
          {f.guest_phone ? <Text style={{ color: colors.water, fontWeight: '700' }} onPress={() => Linking.openURL(`sms:${f.guest_phone.replace(/[^0-9+]/g, '')}`)}>Text guest</Text> : null}
        </Row>
        <Field label="Guest's notes" value={f.notes} onChangeText={(t) => set({ notes: t })} multiline />
        <Field label="Your note to the guest" value={f.host_note} onChangeText={(t) => set({ host_note: t })} multiline />
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <Row>
          <Button title="Save changes" onPress={save} busy={busy === 'save'} />
          {b.status === 'requested' ? <Button title="Accept" kind="secondary" busy={busy === 'accept'} onPress={() => run('accept', () => decideBooking(b.id, 'accepted', f.host_note), 'Accepted. The guest gets a confirmation.')} /> : null}
          {b.status === 'requested' ? <Button title="Decline" kind="ghost" busy={busy === 'decline'} onPress={() => run('decline', () => decideBooking(b.id, 'declined', f.host_note), 'Declined.')} /> : null}
        </Row>
        {b.status !== 'declined' && b.status !== 'cancelled' ? <CrewBox b={b} crew={crew} people={people} reload={reload} /> : null}
        {b.status === 'accepted' ? (
          <View style={{ borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8, gap: 6 }}>
            <Text style={{ fontWeight: '800', color: colors.navy }}>Cancel this booking</Text>
            <P muted>{sureCancel ? 'Sure? It comes off the calendar and frees the date. Let the guest know.' : 'Takes it off the calendar and frees up the date.'}</P>
            <Row>
              <Button small kind="danger" title={sureCancel ? 'Yes, cancel it' : 'Cancel booking'} busy={busy === 'cancel'}
                onPress={() => (sureCancel ? run('cancel', () => updateBooking(b.id, { status: 'cancelled' }), 'Cancelled.') : setSureCancel(true))} />
              {sureCancel ? <Button small kind="ghost" title="Keep it" onPress={() => setSureCancel(false)} /> : null}
            </Row>
          </View>
        ) : null}
      </Card>
    </View>
  );
}

const lbl = { fontSize: 13, fontWeight: '600' as const, color: colors.muted, textTransform: 'uppercase' as const, letterSpacing: 0.5, marginTop: 4 };

function Attention({ text, onPress }: { text: string; onPress: () => void }) {
  return <Text onPress={onPress} style={{ color: colors.text, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.line }}>{`→ ${text}`}</Text>;
}

function when(b: Booking) {
  return `${b.start_date === b.end_date ? niceDate(b.start_date) : `${niceDate(b.start_date)} → ${niceDate(b.end_date)}`}${b.start_time ? ` · ${b.start_time}` : ''}`;
}

function Requests({ bookings, assignments, people, waivers, reload, isAdmin }: Ctx) {
  const today = iso(new Date());
  const pending = bookings.filter((b) => b.status === 'requested');
  const upcoming = bookings.filter((b) => b.status === 'accepted' && b.end_date >= today);
  const recent = bookings.filter((b) => b.status === 'accepted' && b.end_date < today && b.end_date >= iso(new Date(Date.now() - 30 * 86400e3)));
  const card = (b: BookingRow) => <BookingCard key={b.id} b={b} reload={reload} isAdmin={isAdmin} people={people}
    crew={assignments.filter((x) => x.booking_id === b.id)} signed={waivers.filter((w) => w.booking_id === b.id).length} />;
  return (
    <View style={{ gap: 12 }}>
      <H2 style={{ marginTop: 0 }}>Waiting on you</H2>
      {pending.length ? pending.map(card) : <P muted>No new requests.</P>}
      <H2>Coming up</H2>
      {upcoming.length ? upcoming.map(card) : <P muted>Nothing confirmed yet.</P>}
      {recent.length ? <><H2>Just finished: ask for a review</H2>{recent.map(card)}</> : null}
    </View>
  );
}

function BookingCard({ b, reload, isAdmin, people, crew, signed }: {
  b: BookingRow; reload: () => void; isAdmin: boolean; people: Profile[]; crew: Assignment[]; signed: number;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'accepted' | 'declined'>('');
  const [error, setError] = useState('');
  async function decide(status: 'accepted' | 'declined') {
    setBusy(status); setError('');
    try { await decideBooking(b.id, status, note); reload(); } catch (e) { setError((e as Error).message); }
    setBusy('');
  }
  return (
    <Card style={{ gap: 4 }}>
      <Text style={{ color: STATUS[b.status].color, fontWeight: '800' }}>{b.status === 'requested' ? 'New inquiry' : STATUS[b.status].label}</Text>
      <Text role="heading" style={{ fontSize: 20, color: colors.navy }}>{b.listing?.title ?? 'Listing'}</Text>
      {b.group_id ? <Text style={{ color: colors.water, fontWeight: '700' }}>Part of a stay + trip package from this guest</Text> : null}
      <P>{`${when(b)} · ${b.guests} guests${b.total_cents ? ` · ${money(b.total_cents)}` : ''}`}</P>
      <P>{b.guest_name}</P>
      <Row gap={14}>
        {b.guest_phone ? <Text style={{ color: colors.water }} onPress={() => Linking.openURL(`tel:${b.guest_phone}`)}>{b.guest_phone}</Text> : null}
        {b.guest_email ? <Text style={{ color: colors.water }} onPress={() => Linking.openURL(`mailto:${b.guest_email}`)}>{b.guest_email}</Text> : null}
      </Row>
      {b.listing?.kind === 'trip' ? <P muted>{signed ? `Waivers signed: ${signed}` : 'Waiver not signed yet'}</P> : null}
      {b.notes ? <Notice>{`Guest says: ${b.notes}`}</Notice> : null}
      {b.status === 'requested' ? (
        <>
          <Field label="Note to the guest (optional)" value={note} onChangeText={setNote} />
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Row>
            <Button title="Accept" onPress={() => decide('accepted')} busy={busy === 'accepted'} />
            <Button title="Decline" kind="ghost" onPress={() => decide('declined')} busy={busy === 'declined'} />
          </Row>
        </>
      ) : null}
      {b.status === 'accepted' && b.review_token && b.start_date <= todayIso() ? <ReviewAsk b={b} /> : null}
      {isAdmin && b.status !== 'declined' && b.status !== 'cancelled' ? <CrewBox b={b} crew={crew} people={people} reload={reload} /> : null}
    </Card>
  );
}

const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// After the trip: text the guest their review link from this phone (works today, before automatic texts are set up).
function ReviewAsk({ b }: { b: BookingRow }) {
  const [copied, setCopied] = useState(false);
  const site = process.env.EXPO_PUBLIC_SITE_URL || 'https://premier-booking.netlify.app';
  const link = `${site}/review/${b.review_token}`;
  const first = (b.guest_name || '').split(' ')[0];
  const msg = `Hi ${first}, thanks for coming out with us! Would you leave a quick review and share your photos from ${b.listing?.title ?? 'your trip'}? ${link}`;
  const phone = (b.guest_phone || '').replace(/[^0-9+]/g, '');
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8, gap: 6 }}>
      <Text style={{ fontWeight: '800', color: colors.navy }}>Ask for a review</Text>
      <Row gap={8}>
        {phone ? <Button small title="Text review link" onPress={() => Linking.openURL(`sms:${phone}${Platform.OS === 'ios' || /iPhone|iPad/.test(globalThis.navigator?.userAgent ?? '') ? '&' : '?'}body=${encodeURIComponent(msg)}`)} /> : null}
        {b.guest_email ? <Button small kind="secondary" title="Email it" onPress={() => Linking.openURL(`mailto:${b.guest_email}?subject=${encodeURIComponent('How was your trip?')}&body=${encodeURIComponent(msg)}`)} /> : null}
        <Button small kind="ghost" title={copied ? 'Copied' : 'Copy link'} onPress={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* shown below */ } }} />
      </Row>
      {b.review_asked_at ? <P muted style={{ fontSize: 13 }}>{`The app asked automatically on ${new Date(b.review_asked_at).toLocaleDateString()}.`}</P> : null}
    </View>
  );
}

// Admin assigns guides (or cleaners, deckhands, house owners) to a booking. They get an alert and accept in their own view.
function CrewBox({ b, crew, people, reload }: { b: BookingRow; crew: Assignment[]; people: Profile[]; reload: () => void }) {
  const [job, setJob] = useState(b.listing?.kind === 'stay' ? 'Cleaning' : 'Guide');
  const [error, setError] = useState('');
  const who = (id: string) => people.find((p) => p.id === id);
  const free = people.filter((p) => !crew.some((c) => c.assignee_id === p.id));
  async function run(fn: () => Promise<void>) { setError(''); try { await fn(); reload(); } catch (e) { setError((e as Error).message); } }
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8, gap: 6 }}>
      <Text style={{ fontWeight: '800', color: colors.navy }}>Crew</Text>
      {crew.length ? crew.map((c) => (
        <Row key={c.id} gap={8}>
          <Text style={{ fontWeight: '700' }}>{who(c.assignee_id)?.full_name || who(c.assignee_id)?.email || 'Crew'}</Text>
          <Text style={{ color: colors.muted }}>{c.job}</Text>
          <Text style={{ color: c.status === 'accepted' ? colors.good : c.status === 'declined' ? colors.bad : colors.water, fontWeight: '700' }}>
            {c.status === 'accepted' ? 'Accepted' : c.status === 'declined' ? 'Declined' : 'Sent, not answered'}
          </Text>
          {c.note ? <Text style={{ color: colors.muted }}>{`"${c.note}"`}</Text> : null}
          <Button small kind="ghost" title="Remove" onPress={() => run(() => unassign(c.id))} />
        </Row>
      )) : <P muted>No one assigned yet.</P>}
      {free.length ? (
        <>
          <Row gap={8}>
            <Text style={{ color: colors.muted }}>Job:</Text>
            {['Guide', 'Captain', 'Deckhand', 'Cleaning', 'Check-in'].map((j) => <Chip key={j} label={j} active={job === j} onPress={() => setJob(j)} />)}
          </Row>
          <Row gap={8}>
            <Text style={{ color: colors.muted }}>Assign:</Text>
            {free.map((p) => <Chip key={p.id} label={`+ ${p.full_name || p.email}`} onPress={() => run(() => assign(b.id, p.id, job))} />)}
          </Row>
        </>
      ) : <P muted>Add people under Team to assign them.</P>}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </View>
  );
}

// Everything, Lodging or Guides, on one calendar. Tapping a booking opens it to edit (admins).
function BookingsCalendar({ listings, bookings, assignments, people, isAdmin, reload }: Ctx) {
  const [show, setShow] = useState<'all' | 'stay' | 'trip'>('all');
  const [editing, setEditing] = useState<string | null>(null);
  const editingRow = editing ? bookings.find((b) => b.id === editing) ?? null : null;
  const shown = show === 'all' ? bookings : bookings.filter((b) => b.listing?.kind === show);
  return (
    <>
      <Row gap={8}>
        <Chip label="Everything" active={show === 'all'} onPress={() => setShow('all')} />
        <Chip label="Lodging" active={show === 'stay'} onPress={() => setShow('stay')} />
        <Chip label="Guides" active={show === 'trip'} onPress={() => setShow('trip')} />
      </Row>
      <TeamCalendar bookings={shown} assignments={assignments} people={people} onPick={isAdmin ? (b) => setEditing(b.id) : undefined} />
      {editingRow ? <BookingEditor key={editingRow.id} b={editingRow} listings={listings} people={people} reload={reload}
        crew={assignments.filter((a) => a.booking_id === editingRow.id)} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function Calendars(ctx: Ctx) {
  const { listings, bookings, isAdmin } = ctx;
  const [id, setId] = useState('');
  const [marks, setMarks] = useState<Record<string, DayMark>>({});
  const [error, setError] = useState('');
  const today = iso(new Date());
  const load = useCallback(() => { if (id) hostCalendar(id, today).then(setMarks); }, [id, today]);
  useEffect(load, [load]);
  if (!listings.length) return <P muted>Add a listing first.</P>;
  const dayBookings = bookings.filter((b) => b.listing_id === id && (b.status === 'accepted' || b.status === 'requested') && b.end_date >= today);

  async function tap(day: string) {
    setError('');
    const m = marks[day];
    if (m === 'booked' || m === 'requested') return setError(`${niceDate(day)} has a booking. Tap it on the calendar above to change it.`);
    try { await toggleBlocked(id, day, m !== 'blocked'); load(); } catch (e) { setError((e as Error).message); }
  }
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ gap: 10 }}><BookingsCalendar {...ctx} /></Card>
      {!isAdmin ? null : <P muted style={{ fontSize: 13 }}>Guides see their own jobs on their own calendar.</P>}
      <H2>Block off days</H2>
      <P muted>For maintenance, personal use or weather. Pick a house or trip, then tap a day to block it or open it back up.</P>
      <Row gap={8}>{listings.map((l) => <Chip key={l.id} label={l.title} active={id === l.id} onPress={() => setId(id === l.id ? '' : l.id)} />)}</Row>
      {id ? (
        <>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <Card><Calendar busy={marks} onDayPress={tap} months={2} /></Card>
          {dayBookings.length ? dayBookings.map((b) => (
            <P key={b.id}>{`${STATUS[b.status].label}: ${when(b)} · ${b.guest_name}, ${b.guests} guests`}</P>
          )) : null}
        </>
      ) : null}
    </View>
  );
}

function MapTab({ listings }: { listings: Listing[] }) {
  const [places, setPlaces] = useState<{ areas: Area[]; bays: BaySystem[] }>({ areas: catalog.areas, bays: catalog.bays });
  useEffect(() => { allAreas().then((p) => p.bays.length && setPlaces(p)); }, []);
  return <BigMap listings={listings} areas={places.areas} bays={places.bays} />;
}

// Community posts and reviews waiting for an admin, plus the latest ones denied and why.
function Approvals({ onChange }: { onChange: () => void }) {
  const [q, setQ] = useState<Awaited<ReturnType<typeof approvalQueue>> | null>(null);
  const [cm, setCm] = useState<Awaited<ReturnType<typeof pendingComments>>>([]);
  const [signups, setSignups] = useState<Profile[]>([]);
  const [err, setErr] = useState('');
  const fetchAll = useCallback(() => { approvalQueue().then(setQ); pendingComments().then(setCm); guideSignups().then(setSignups); }, []);
  const load = useCallback(() => { fetchAll(); onChange(); }, [fetchAll, onChange]);
  useEffect(fetchAll, [fetchAll]);
  const act = async (fn: () => Promise<void>) => { setErr(''); try { await fn(); load(); } catch (e) { setErr((e as Error).message); } };
  if (!q) return <P muted>Loading…</P>;
  return (
    <View style={{ gap: 14, maxWidth: 620 }}>
      <P muted>New guides, community photos, posts, comments and trip reviews wait here until you or Jason approve them. Deny asks for a reason, which is kept and sent to the person who posted it.</P>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {signups.length ? (
        <>
          <H2 style={{ marginTop: 0 }}>{`New guides (${signups.length})`}</H2>
          {signups.map((p) => (
            <Card key={p.id} style={{ gap: 6 }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: colors.navy }}>{p.full_name || p.email}</Text>
              <P muted>{[p.email, p.phone, p.guide_requested_at ? `asked ${niceDate(p.guide_requested_at.slice(0, 10))}` : null].filter(Boolean).join(' · ')}</P>
              <P muted style={{ fontSize: 13 }}>Approving gives them a guide page, their own jobs and customer list, and the W-9 at first sign-in.</P>
              <Row gap={8}>
                <Button small title="Approve guide" onPress={() => act(() => approveGuide(p.id, true))} />
                <Button small kind="ghost" title="Deny" onPress={() => act(() => approveGuide(p.id, false))} />
              </Row>
            </Card>
          ))}
        </>
      ) : null}
      {cm.length ? (
        <>
          <H2 style={{ marginTop: 0 }}>{`Comments (${cm.length})`}</H2>
          {cm.map((c) => <CommentApproval key={c.id} c={c} onDone={load} />)}
        </>
      ) : null}
      {cm.length || signups.length ? <H2 style={{ marginTop: 0 }}>Posts and reviews</H2> : null}
      {q.waiting.length ? q.waiting.map((it) => <FeedCard key={`${it.type}-${it.id}`} item={it} isAdmin onChanged={load} />)
        : <Card><Text style={{ fontWeight: '700', color: colors.navy }}>All caught up. Nothing waiting.</Text></Card>}
      {q.denied.length ? (
        <>
          <H2>Recently denied</H2>
          {q.denied.map((it) => (
            <Card key={`d-${it.type}-${it.id}`} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              {it.photos[0] ? <Image source={{ uri: it.photos[0] }} style={{ width: 56, height: 56, borderRadius: 8, backgroundColor: colors.busy }} /> : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontWeight: '700', color: colors.navy }} numberOfLines={1}>{`${it.author_name} · ${it.type === 'post' ? 'post' : `${it.stars}-star review`}`}</Text>
                <P muted>{`Reason: ${it.deny_reason}${it.decided_at ? ` · ${niceDate(it.decided_at.slice(0, 10))}` : ''}`}</P>
              </View>
            </Card>
          ))}
        </>
      ) : null}
    </View>
  );
}

function CommentApproval({ c, onDone }: { c: Awaited<ReturnType<typeof pendingComments>>[number]; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [denying, setDenying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (ok: boolean) => {
    setBusy(true); setErr('');
    try { await moderate('comment', c.id, ok, reason); onDone(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <Card style={{ gap: 6 }}>
      <Text style={{ fontWeight: '800', color: colors.navy }}>{`${c.author_name}${c.author_badge ? ` · ${c.author_badge}` : ''}`}</Text>
      <P>{c.body}</P>
      {c.post ? (
        <Row gap={8}>
          {c.post.photos[0] ? <Image source={{ uri: c.post.photos[0] }} style={{ width: 40, height: 40, borderRadius: 6, backgroundColor: colors.busy }} /> : null}
          <Text style={{ color: colors.muted, fontSize: 13, flex: 1 }} numberOfLines={2}>{`On the post: ${c.post.body || 'photo'}`}</Text>
        </Row>
      ) : null}
      {denying ? <Field label="Why are you denying it?" value={reason} onChangeText={setReason} maxLength={300} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row gap={8}>
        {denying ? <Button small kind="danger" title="Deny it" busy={busy} disabled={!reason.trim()} onPress={() => go(false)} /> : <Button small title="Approve" busy={busy} onPress={() => go(true)} />}
        <Button small kind="ghost" title={denying ? 'Back' : 'Deny'} onPress={() => setDenying(!denying)} />
      </Row>
    </Card>
  );
}

// Small sponsor ads that show between Community posts (boat builders, tackle shops, outfitters).
function Sponsors() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof sponsors>>>([]);
  const [f, setF] = useState({ id: '', name: '', blurb: '', link_url: '', image_url: '' });
  const [photo, setPhoto] = useState<{ blob: Blob; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => { sponsors(true).then(setRows); }, []);
  useEffect(load, [load]);
  const save = async () => {
    setErr('');
    if (!f.name.trim()) return setErr('Add the company name.');
    let link = f.link_url.trim();
    if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`;
    setBusy(true);
    try {
      let image = f.image_url || null;
      if (photo.length) [image] = await uploadPhotos('sponsors', [photo[0].blob]);
      await saveSponsor({ ...(f.id ? { id: f.id } : {}), name: f.name.trim(), blurb: f.blurb.trim() || null, link_url: link || null, image_url: image, active: true });
      setF({ id: '', name: '', blurb: '', link_url: '', image_url: '' }); setPhoto([]); load();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <View style={{ gap: 12, maxWidth: 620 }}>
      <P muted>Sponsor ads show as a small card between Community posts. Add the company, a short line, their logo or a photo, and their website.</P>
      <Card>
        <H2 style={{ marginTop: 0 }}>{f.id ? 'Edit sponsor' : 'Add a sponsor'}</H2>
        <Field label="Company" placeholder="Boat builder, tackle shop…" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} />
        <Field label="Short line" placeholder="Built for the Texas coast" value={f.blurb} onChangeText={(t) => setF({ ...f, blurb: t })} maxLength={140} />
        <Field label="Website" autoCapitalize="none" placeholder="example.com" value={f.link_url} onChangeText={(t) => setF({ ...f, link_url: t })} />
        <Text style={{ fontWeight: '700', color: colors.muted, marginBottom: 6 }}>Logo or photo</Text>
        <Row gap={10} style={{ marginBottom: 10 }}>
          {f.image_url && !photo.length ? <Image source={{ uri: f.image_url }} style={{ width: 84, height: 84, borderRadius: 8 }} /> : null}
          <PhotoPicker value={photo} onChange={setPhoto} max={1} />
        </Row>
        {err ? <Notice tone="bad">{err}</Notice> : null}
        <Row gap={8}>
          <Button title={f.id ? 'Save' : 'Add sponsor'} onPress={save} busy={busy} />
          {f.id ? <Button title="Cancel" kind="ghost" onPress={() => { setF({ id: '', name: '', blurb: '', link_url: '', image_url: '' }); setPhoto([]); }} /> : null}
        </Row>
      </Card>
      {rows.map((r) => (
        <Card key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {r.image_url ? <Image source={{ uri: r.image_url }} style={{ width: 52, height: 52, borderRadius: 8 }} /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontWeight: '800', color: colors.navy }} numberOfLines={1}>{r.name}</Text>
            <P muted style={{ fontSize: 13 }}>{`${r.active ? 'Showing' : 'Paused'}${r.link_url ? ` · ${r.link_url}` : ''}`}</P>
          </View>
          <Button small kind="ghost" title="Edit" onPress={() => setF({ id: r.id, name: r.name, blurb: r.blurb ?? '', link_url: r.link_url ?? '', image_url: r.image_url ?? '' })} />
          <Button small kind="ghost" title={r.active ? 'Pause' : 'Show'} onPress={() => saveSponsor({ id: r.id, name: r.name, active: !r.active }).then(load)} />
          <Button small kind="danger" title="Remove" onPress={() => removeSponsor(r.id).then(load)} />
        </Card>
      ))}
      {!rows.length ? <P muted>No sponsors yet.</P> : null}
    </View>
  );
}

// Houses or trips: each with its photo, rate and whether it's live, plus Add, Edit and Remove.
function Listings({ listings, kind }: { listings: Listing[]; kind?: 'stay' | 'trip' }) {
  const rows = kind ? listings.filter((l) => l.kind === kind) : listings;
  const noun = kind === 'stay' ? 'house' : 'trip';
  return (
    <View style={{ gap: 10 }}>
      <Row>
        {kind !== 'trip' ? <Button title="Add a house" href="/host/listing/new?kind=stay" /> : null}
        {kind !== 'stay' ? <Button title="Add a trip" href="/host/listing/new?kind=trip" kind={kind ? 'primary' : 'secondary'} /> : null}
      </Row>
      {kind ? <P muted>{`Tap Edit to change the name, photos, details, pricing and who runs it, or to remove the ${noun}. Rates are only for you; customers always see "Inquire".`}</P> : null}
      {rows.map((l) => (
        <Card key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {l.photos[0]
            ? <Image source={{ uri: l.photos[0] }} style={{ width: 64, height: 52, borderRadius: 8, backgroundColor: colors.busy }} />
            : <View style={{ width: 64, height: 52, borderRadius: 8, backgroundColor: colors.busy }} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 17, fontWeight: '700', color: colors.navy }} numberOfLines={1}>{l.title}</Text>
            <P muted>{`${rateLabel(l)} · ${l.published ? 'Live' : 'Hidden'}`}</P>
          </View>
          <Button small kind="ghost" title="Edit" href={`/host/listing/${l.id}`} />
        </Card>
      ))}
      {!rows.length ? <P muted>{`No ${noun}s yet.`}</P> : null}
    </View>
  );
}

// The fishing guides on the team. Adding and removing people happens on the Team tab.
function Guides({ people, go }: { people: Profile[]; go: (t: Tab) => void }) {
  const guides = people.filter((p) => p.team_type === 'guide' && (p.role === 'partner' || p.role === 'admin'));
  return (
    <View style={{ gap: 10 }}>
      <P muted>{`${guides.length} active guide${guides.length === 1 ? '' : 's'}. Tap a guide to open their page.`}</P>
      {guides.map((p) => (
        <Card key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable onPress={() => router.push(`/guides/${p.id}` as never)} accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
            <GuideAvatar guide={p} size={52} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.navy }} numberOfLines={1}>{p.full_name || p.email}</Text>
              <P muted style={{ fontSize: 14 }}>{[p.home_town, p.phone].filter(Boolean).join(' · ') || (p.onboarded_at ? 'Guide' : 'Has not filled out their page yet')}</P>
            </View>
          </Pressable>
          {p.phone ? (
            <Pressable onPress={() => Linking.openURL(`tel:${p.phone}`)} accessibilityLabel={`Call ${p.full_name}`} hitSlop={6}
              style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.shallows, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="call" size={18} color={colors.navy} />
            </Pressable>
          ) : null}
        </Card>
      ))}
      {!guides.length ? <P muted>No guides on the team yet.</P> : null}
      <View style={{ alignSelf: 'flex-start' }}><Button title="Add or remove guides" kind="secondary" onPress={() => go('team')} /></View>
    </View>
  );
}

function Team({ onChange }: { onChange: () => void }) {
  const [data, setData] = useState<{ members: Profile[]; waiting: PendingMember[]; forms: TaxForm[] }>({ members: [], waiting: [], forms: [] });
  const [f, setF] = useState({ name: '', email: '', phone: '', team_type: 'guide', worker_type: 'subcontractor' });
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tins, setTins] = useState<Record<string, string>>({});
  const load = useCallback(() => { team().then(setData); onChange(); }, [onChange]);
  useEffect(() => { team().then(setData); }, []);
  const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://premier-booking.netlify.app';

  async function add() {
    setMsg(null); setBusy(true);
    try {
      const had = await addTeamMember({ ...f, email: f.email.trim() });
      setMsg({ tone: 'good', text: had
        ? `${f.name} already had an account, so they're on the team now. They'll see the Guide view next time they open the app.`
        : `${f.name} is added. Send them this: "Make your login at ${origin}/sign-in with ${f.email.trim()} (tap New account), then fill out your profile${f.worker_type === 'subcontractor' ? ' and W-9' : ''}."` });
      setF({ ...f, name: '', email: '', phone: '' });
      load();
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
    setBusy(false);
  }
  async function showTin(id: string) {
    try { setTins({ ...tins, [id]: (await revealTin(id)) ?? 'none' }); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
  }
  const form = (id: string) => data.forms.find((x) => x.profile_id === id);
  return (
    <View style={{ gap: 12 }}>
      <H2 style={{ marginTop: 0 }}>Add a guide, house owner or employee</H2>
      <Card>
        <Row gap={12}>
          <View style={{ flexBasis: 220, flexGrow: 1 }}><Field label="Name" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} /></View>
          <View style={{ flexBasis: 220, flexGrow: 1 }}><Field label="Email (their login)" autoCapitalize="none" keyboardType="email-address" value={f.email} onChangeText={(t) => setF({ ...f, email: t })} /></View>
          <View style={{ flexBasis: 160, flexGrow: 1 }}><Field label="Mobile" keyboardType="phone-pad" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} /></View>
        </Row>
        <Row gap={8} style={{ marginBottom: 10 }}>
          {(Object.keys(TEAM_TYPES) as (keyof typeof TEAM_TYPES)[]).map((k) => <Chip key={k} label={TEAM_TYPES[k]} active={f.team_type === k} onPress={() => setF({ ...f, team_type: k })} />)}
          <Text style={{ color: colors.muted }}>·</Text>
          {(Object.keys(WORKER_TYPES) as (keyof typeof WORKER_TYPES)[]).map((k) => <Chip key={k} label={WORKER_TYPES[k]} active={f.worker_type === k} onPress={() => setF({ ...f, worker_type: k })} />)}
        </Row>
        <P muted style={{ fontSize: 14, marginBottom: 10 }}>
          They make their own login with this email. Subcontractors fill out a W-9 the first time they sign in. They only see their own jobs, never the admin side.
        </P>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <Button title="Add to team" onPress={add} busy={busy} disabled={!f.name.trim() || !f.email.includes('@')} />
      </Card>

      <H2>Team</H2>
      {data.members.map((p) => {
        const w = form(p.id);
        return (
          <Card key={p.id} style={{ gap: 4 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', fontSize: 17, color: colors.navy }}>{p.full_name || p.email}</Text>
              <Text style={{ color: colors.muted }}>{[p.role === 'admin' ? 'Administrator' : null, p.team_type ? TEAM_TYPES[p.team_type] : null, p.worker_type ? WORKER_TYPES[p.worker_type] : null].filter(Boolean).join(' · ')}</Text>
            </Row>
            <P muted>{[p.email, p.phone].filter(Boolean).join(' · ')}</P>
            <P muted>{[
              p.onboarded_at ? 'Profile done' : 'Profile not filled out yet',
              p.worker_type === 'subcontractor' ? (w ? `W-9 on file (${w.tin_type.toUpperCase()} ending ${w.tin_last4})` : 'W-9 missing') : null,
              p.guide_license ? `Guide license ${p.guide_license}` : null, p.captain_license ? `Captain ${p.captain_license}` : null,
            ].filter(Boolean).join(' · ')}</P>
            {w ? <P muted>{`W-9: ${w.legal_name}${w.business_name ? ` (${w.business_name})` : ''}, ${w.address}, ${w.city_state_zip}`}</P> : null}
            {tins[p.id] ? <Notice>{`Full tax ID: ${tins[p.id]} (for 1099 filing; don't share)`}</Notice> : null}
            <Row gap={8}>
              <Button small kind="ghost" title="See their dashboard" href={`/guide?as=${p.id}`} />
              {w ? <Button small kind="ghost" title="Show full tax ID" onPress={() => showTin(p.id)} /> : null}
              {p.role === 'partner' ? <Button small kind="ghost" title="Remove from team" onPress={async () => { await setRole(p.id, 'guest'); load(); }} /> : null}
            </Row>
          </Card>
        );
      })}
      {data.waiting.length ? (
        <>
          <H2>Added, no login yet</H2>
          {data.waiting.map((p) => (
            <P key={p.email}>{`${p.full_name || p.email} · ${p.email}${p.team_type ? ` · ${TEAM_TYPES[p.team_type]}` : ''}${p.worker_type ? ` · ${WORKER_TYPES[p.worker_type]}` : ''}`}</P>
          ))}
        </>
      ) : null}
    </View>
  );
}

function Waivers({ bookings, waivers, reload, go }: Ctx) {
  const today = iso(new Date());
  const monthAgo = addDays(today, -30);
  const trips = bookings.filter((b) => b.listing?.kind === 'trip' && (b.status === 'accepted' || b.status === 'requested') && b.end_date >= monthAgo)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const [adding, setAdding] = useState<string | null>(null); // booking id, or '' to pick one
  const [editing, setEditing] = useState<string | null>(null);
  const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://premier-booking.netlify.app';
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Button title="Add waiver" onPress={() => { setAdding(''); setEditing(null); }} />
        <Button title="Edit waiver wording" kind="ghost" onPress={() => go('settings')} />
      </Row>
      <P muted>Guests sign from My trips on their phone or from their link. Use Add waiver to fill one out for a guest: hand them your phone, or type in one they signed on paper.</P>
      {adding !== null ? <WaiverForm trips={trips} bookingId={adding} onDone={() => { setAdding(null); reload(); }} onCancel={() => setAdding(null)} /> : null}
      {trips.map((b) => {
        const w = waivers.filter((x) => x.booking_id === b.id);
        return (
          <Card key={b.id} style={{ gap: 4 }}>
            <Text style={{ fontWeight: '800', color: w.length ? colors.good : colors.water }}>{w.length ? `Signed (${w.length})` : 'Waiting for signature'}</Text>
            <Text style={{ fontWeight: '700', fontSize: 16 }}>{`${b.guest_name} · ${b.listing?.title ?? ''}`}</Text>
            <P muted>{`${when(b)} · ${b.guests} guests`}</P>
            {w.map((x) => editing === x.id
              ? <WaiverForm key={x.id} trips={trips} bookingId={b.id} waiver={x} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />
              : (
                <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 6 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontWeight: '700' }}>{x.signer_name}</Text>
                    <P muted>{[x.minors ? `For minors: ${x.minors}` : '', new Date(x.signed_at).toLocaleDateString(), x.note || (x.signer_id ? 'Signed on their phone' : ''), x.edited_at ? 'edited' : ''].filter(Boolean).join(' · ')}</P>
                  </View>
                  <Button small kind="ghost" title="Edit" onPress={() => { setEditing(x.id); setAdding(null); }} />
                </View>
              ))}
            <Row gap={8} style={{ marginTop: 4 }}>
              <Button small kind="secondary" title={w.length ? 'Add another signer' : 'Fill out waiver'} onPress={() => { setAdding(b.id); setEditing(null); }} />
            </Row>
            {!w.length ? <P muted selectable style={{ fontSize: 13 }}>{`Or send the guest: ${origin}/waiver/${b.id}`}</P> : null}
          </Card>
        );
      })}
      {!trips.length ? <P muted>No upcoming trips.</P> : null}
    </View>
  );
}

// Fill out a new waiver for a guest, or fix one that's already signed.
function WaiverForm({ trips, bookingId, waiver, onDone, onCancel }: {
  trips: BookingRow[]; bookingId: string; waiver?: Waiver; onDone: () => void; onCancel: () => void;
}) {
  const [bid, setBid] = useState(bookingId || trips.find((t) => t.start_date >= iso(new Date()))?.id || trips[0]?.id || '');
  const b = trips.find((t) => t.id === bid);
  const [f, setF] = useState({
    signer_name: waiver?.signer_name ?? (bookingId ? b?.guest_name ?? '' : ''), signer_email: waiver?.signer_email ?? '', signer_phone: waiver?.signer_phone ?? '',
    minors: waiver?.minors ?? '', note: waiver?.note ?? 'Signed in person on our phone',
  });
  const [text, setText] = useState('');
  const [agree, setAgree] = useState(Boolean(waiver));
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (!waiver) waiverText().then(setText); }, [waiver]);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError('');
    try { await fn(); onDone(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const save = () => run(async () => {
    if (f.signer_name.trim().length < 3) throw new Error('Type the full name of the person signing.');
    if (waiver) await updateWaiver(waiver.id, f);
    else {
      if (!bid) throw new Error('Pick the trip this waiver is for.');
      await addWaiver({ booking_id: bid, ...f });
    }
  });
  return (
    <Card style={{ gap: 6, borderColor: colors.water, borderWidth: 2 }}>
      <Text role="heading" style={{ fontSize: 20, color: colors.navy }}>{waiver ? `Edit ${waiver.signer_name}'s waiver` : 'Fill out a waiver'}</Text>
      {!waiver && !bookingId ? (
        <>
          <Text style={lbl}>Which trip</Text>
          {trips.length ? (
            <Row gap={8}>{trips.map((t) => <Chip key={t.id} label={`${t.guest_name} · ${t.listing?.title ?? ''} · ${niceDate(t.start_date)}`} active={bid === t.id}
              onPress={() => { setBid(t.id); if (!f.signer_name) set({ signer_name: t.guest_name }); }} />)}</Row>
          ) : <P muted>No trips to add a waiver to yet. Waivers go with a trip booking.</P>}
        </>
      ) : <P muted>{b ? `${b.guest_name} · ${b.listing?.title ?? ''} · ${when(b)}` : ''}</P>}
      {!waiver && text ? (
        <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, maxHeight: 220, overflow: 'scroll', padding: 10, backgroundColor: '#fff' } as never}>
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{text}</Text>
        </View>
      ) : null}
      <Field label="Full name of the person signing" value={f.signer_name} onChangeText={(t) => set({ signer_name: t })} autoComplete="name" />
      <Row gap={10} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, minWidth: 0 }}><Field label="Phone" keyboardType="phone-pad" value={f.signer_phone} onChangeText={(t) => set({ signer_phone: t })} /></View>
        <View style={{ flex: 1, minWidth: 0 }}><Field label="Email" autoCapitalize="none" keyboardType="email-address" value={f.signer_email} onChangeText={(t) => set({ signer_email: t })} /></View>
      </Row>
      <Field label="Minors they're signing for (names and ages)" value={f.minors} onChangeText={(t) => set({ minors: t })} placeholder="Jake, 12; Emma, 9" />
      <Text style={lbl}>How it was signed</Text>
      <Row gap={8}>{['Signed in person on our phone', 'Signed on paper'].map((n) => <Chip key={n} label={n} active={f.note === n} onPress={() => set({ note: n })} />)}</Row>
      {!waiver ? (
        <Pressable onPress={() => setAgree(!agree)} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginVertical: 6 }}>
          <View style={{ width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: colors.navy, backgroundColor: agree ? colors.navy : '#fff', alignItems: 'center', justifyContent: 'center' }}>
            {agree ? <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text> : null}
          </View>
          <Text style={{ flex: 1, fontSize: 15, lineHeight: 21 }}>The person signing read this waiver and agreed to it.</Text>
        </Pressable>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Row>
        <Button title={waiver ? 'Save changes' : 'Save waiver'} onPress={save} busy={busy} disabled={!agree || (!waiver && !bid)} />
        <Button title="Cancel" kind="ghost" onPress={onCancel} />
      </Row>
      {waiver ? (
        <Row gap={8}>
          <Button small kind="danger" title={sure ? 'Yes, delete this waiver' : 'Delete waiver'} onPress={() => (sure ? run(() => deleteWaiver(waiver.id)) : setSure(true))} />
          {sure ? <Button small kind="ghost" title="Keep it" onPress={() => setSure(false)} /> : null}
        </Row>
      ) : null}
    </Card>
  );
}

function Settings({ bookings, assignments, people }: Ctx) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [tripNote, setTripNote] = useState('');
  const [noteMsg, setNoteMsg] = useState('');
  useEffect(() => { waiverText().then(setText); getSetting('trip_confirmation_text').then(setTripNote); }, []);
  const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://premier-booking.netlify.app';
  function csv(name: string, rows: (string | number | null | undefined)[][]) {
    if (Platform.OS !== 'web') return;
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = name; a.click();
  }
  const who = (id: string) => people.find((p) => p.id === id)?.full_name ?? '';
  function exportBookings() {
    csv('premier-booking-bookings.csv', [['Start', 'End', 'Listing', 'Guest', 'Email', 'Phone', 'Guests', 'Status', 'Estimated total', 'Crew'],
      ...bookings.map((b) => [b.start_date, b.end_date, b.listing?.title, b.guest_name, b.guest_email, b.guest_phone, b.guests, b.status,
        (b.total_cents / 100).toFixed(2), assignments.filter((a) => a.booking_id === b.id && a.status === 'accepted').map((a) => `${who(a.assignee_id)} (${a.job})`).join('; ')])]);
  }
  async function exportContractors() {
    const t = await team();
    csv('premier-booking-contractors.csv', [['Name', 'Email', 'Phone', 'Type', 'W-9 legal name', 'Business', 'Tax class', 'Address', 'City/State/ZIP', 'TIN type', 'TIN last 4', 'Signed', 'Jobs accepted'],
      ...t.members.filter((p) => p.worker_type === 'subcontractor').map((p) => {
        const w = t.forms.find((x) => x.profile_id === p.id);
        return [p.full_name, p.email, p.phone, p.team_type, w?.legal_name, w?.business_name, w?.tax_class, w?.address, w?.city_state_zip, w?.tin_type, w?.tin_last4,
          w?.signed_at?.slice(0, 10), assignments.filter((a) => a.assignee_id === p.id && a.status === 'accepted').length];
      })]);
  }
  return (
    <View style={{ gap: 12 }}>
      <H2 style={{ marginTop: 0 }}>Waiver wording</H2>
      <Card>
        <P muted style={{ fontSize: 14, marginBottom: 8 }}>This is a starting draft. Have your attorney or insurance agent check it. New signatures use the wording saved here; past ones keep what the guest signed.</P>
        <Field label="Waiver" multiline value={text} onChangeText={setText} style={{ minHeight: 320 }} />
        {msg ? <Notice tone="good">{msg}</Notice> : null}
        <Button title="Save waiver" onPress={async () => { await saveSetting('waiver_text', text); setMsg('Saved.'); }} />
      </Card>
      <H2>Trip confirmation note</H2>
      <Card>
        <P muted style={{ fontSize: 14, marginBottom: 8 }}>Sent by email with every confirmed guided trip, after "Your booking is confirmed". This is Jason's note to guests.</P>
        <Field label="Note" multiline value={tripNote} onChangeText={setTripNote} style={{ minHeight: 260 }} />
        {noteMsg ? <Notice tone={noteMsg === 'Saved.' ? 'good' : 'bad'}>{noteMsg}</Notice> : null}
        <Button title="Save note" onPress={async () => { try { await saveSetting('trip_confirmation_text', tripNote); setNoteMsg('Saved.'); } catch (e) { setNoteMsg((e as Error).message); } }} />
      </Card>
      <H2>For your accountant</H2>
      <Card style={{ gap: 8 }}>
        <P>Download spreadsheets to send your accountant. Full tax IDs are not in the download; open them one at a time under Team when filing 1099s.</P>
        <Row>
          <Button kind="secondary" title="Bookings spreadsheet" onPress={exportBookings} />
          <Button kind="secondary" title="Subcontractors and W-9s" onPress={exportContractors} />
        </Row>
      </Card>
      <H2>Links for pocpremierlodge.com</H2>
      <Card style={{ gap: 4 }}>
        <P>Point the website's buttons here:</P>
        <P selectable>{`Book the lodge: ${origin}/stays/poc-premier-lodge`}</P>
        <P selectable>{`Book a fishing trip: ${origin}/search?kind=trip`}</P>
        <P selectable>{`Everything: ${origin}/`}</P>
        <P selectable>{`Guide and crew login: ${origin}/guide`}</P>
      </Card>
    </View>
  );
}

function Areas() {
  const [data, setData] = useState<{ areas: Area[]; bays: BaySystem[] }>({ areas: [], bays: [] });
  const [areaName, setAreaName] = useState('');
  const [region, setRegion] = useState('');
  const [bayName, setBayName] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const load = useCallback(() => { allAreas().then(setData); }, []);
  useEffect(load, [load]);
  async function run(fn: () => Promise<void>) { setError(''); try { await fn(); load(); } catch (e) { setError((e as Error).message); } }
  return (
    <View style={{ gap: 12 }}>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {data.areas.map((a) => (
        <Card key={a.id} style={{ gap: 6 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: colors.navy }}>{a.name}</Text>
          <P muted>{a.region}</P>
          <P>{`Bays: ${data.bays.filter((b) => b.area_id === a.id).map((b) => b.name).join(', ') || 'none yet'}`}</P>
          <Row style={{ alignItems: 'flex-end' }}>
            <View style={{ flexBasis: 220, flexGrow: 1 }}>
              <Field label="Add a bay system" value={bayName[a.id] ?? ''} onChangeText={(t) => setBayName({ ...bayName, [a.id]: t })} />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Button small title="Add bay" disabled={!bayName[a.id]?.trim()}
                onPress={() => run(async () => { await saveBay({ area_id: a.id, name: bayName[a.id].trim(), slug: slugify(bayName[a.id]) }); setBayName({ ...bayName, [a.id]: '' }); })} />
            </View>
          </Row>
        </Card>
      ))}
      <H2>Add an area</H2>
      <Card>
        <Field label="Area name" placeholder="Rockport" value={areaName} onChangeText={setAreaName} />
        <Field label="Region" placeholder="Texas Gulf Coast" value={region} onChangeText={setRegion} />
        <Button title="Add area" disabled={!areaName.trim()}
          onPress={() => run(async () => { await saveArea({ name: areaName.trim(), slug: slugify(areaName), region: region.trim(), sort: data.areas.length + 1 }); setAreaName(''); setRegion(''); })} />
      </Card>
      <P muted>New areas and listings get their own Google-friendly page on the next site build.</P>
      <Link href="/search"><Text style={{ color: colors.water }}>View the site</Text></Link>
    </View>
  );
}

// "Message all": a title, a message and maybe a picture. Everyone with a customer account sees it in the app;
// texts and emails go only to people who said yes to specials (the law for marketing texts), with a way to stop.
function MessageAll({ onClose }: { onClose?: () => void }) {
  const { session } = useAuth();
  const [aud, setAud] = useState<{ app: number; text: number; email: number } | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('/');
  const [photo, setPhoto] = useState<{ blob: Blob; url: string }[]>([]);
  const [byText, setByText] = useState(true);
  const [byEmail, setByEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { announcementAudience().then(setAud); }, []);
  const s = (n: number) => (n === 1 ? '' : 's');
  async function send() {
    setBusy(true); setMsg(null);
    try {
      const image = photo.length ? (await uploadPhotos(`broadcasts/${session?.user.id ?? 'admin'}`, [photo[0].blob]))[0] : null;
      const n = await sendAnnouncement({ title: title.trim(), body: body.trim(), link: link.trim() || '/', text: byText, email: byEmail, image });
      setMsg({ tone: 'good', text: `Sent to ${n} customer${s(n)}.` }); setTitle(''); setBody(''); setPhoto([]); setConfirm(false);
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
    setBusy(false);
  }
  const ready = title.trim().length >= 2 && body.trim().length >= 2;
  return (
    <Card style={{ gap: 4, borderColor: colors.water, borderWidth: 1.5 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '800', fontSize: 18, color: colors.navy }}>Message all customers</Text>
        {onClose ? <Button small kind="ghost" title="Close" onPress={onClose} /> : null}
      </Row>
      <P muted style={{ fontSize: 14, marginBottom: 6 }}>{aud
        ? `Shows in the app for all ${aud.app} customer${s(aud.app)}. Goes by text to ${aud.text} and by email to ${aud.email} who said yes to specials.`
        : 'Shows in the app for every customer. Texts and emails go to people who said yes to specials.'}</P>
      <Field label="Title" placeholder="December special: lodge + 2 days fishing" value={title} onChangeText={setTitle} maxLength={120} />
      <Field label="Message" multiline placeholder="Book within 7 days and get…" value={body} onChangeText={setBody} style={{ minHeight: 120 }} maxLength={1200} />
      <Text style={{ fontWeight: '700', color: colors.text, marginTop: 6 }}>Picture (optional)</Text>
      <PhotoPicker value={photo} onChange={setPhoto} max={1} />
      <Field label="Opens this page when tapped" autoCapitalize="none" value={link} onChangeText={setLink} placeholder="/plan" />
      <OptIn label="Send as a text too" value={byText} onChange={setByText} />
      <OptIn label="Send as an email too" value={byEmail} onChange={setByEmail} />
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {confirm ? (
        <View style={{ gap: 8 }}>
          <Notice tone="info">{`Send "${title.trim()}" to ${aud ? `${aud.app} customer${s(aud.app)}` : 'all customers'}${photo.length ? ' with the picture' : ''}? This can't be taken back.`}</Notice>
          <Row>
            <Button title="Yes, send it now" onPress={send} busy={busy} />
            <Button title="Not yet" kind="ghost" onPress={() => setConfirm(false)} />
          </Row>
        </View>
      ) : <Button title="Send to everyone" onPress={() => setConfirm(true)} disabled={!ready} />}
    </Card>
  );
}

// Add someone who called in (name and phone is enough), or fix their details.
function AddCustomerForm({ customer, onDone, onCancel }: { customer?: AddedCustomer; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: customer?.name ?? '', phone: customer?.phone ?? '', email: customer?.email ?? '', notes: customer?.notes ?? '',
    marketing_sms: customer?.marketing_sms ?? false, marketing_email: customer?.marketing_email ?? false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const set = (k: keyof typeof f) => (v: string | boolean) => setF({ ...f, [k]: v });
  async function save() {
    setBusy(true); setError('');
    try { await saveAddedCustomer({ id: customer?.id, ...f }); onDone(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  async function remove() {
    if (!customer) return;
    setBusy(true);
    try { await removeAddedCustomer(customer.id); onDone(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Card style={{ gap: 4, borderColor: colors.water, borderWidth: 1.5 }}>
      <Text style={{ fontWeight: '800', fontSize: 18, color: colors.navy }}>{customer ? 'Edit customer' : 'Add a customer'}</Text>
      <P muted style={{ fontSize: 14 }}>For people who call in. A name and phone number is enough.</P>
      <Field label="Name" value={f.name} onChangeText={set('name')} placeholder="First and last name" />
      <Field label="Phone" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="361-555-1234" />
      <Field label="Email (optional)" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" placeholder="name@example.com" />
      <Field label="Notes (optional)" value={f.notes} onChangeText={set('notes')} multiline placeholder="Called about a weekend in March, group of 6" style={{ minHeight: 70 }} />
      <OptIn label="They said OK to texts about specials" value={f.marketing_sms} onChange={set('marketing_sms')} />
      <OptIn label="They said OK to emails about specials" value={f.marketing_email} onChange={set('marketing_email')} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Row style={{ marginTop: 4 }}>
        <Button title={customer ? 'Save' : 'Add customer'} onPress={save} busy={busy} disabled={f.name.trim().length < 1 || (!f.phone.trim() && !f.email.trim())} />
        <Button title="Cancel" kind="ghost" onPress={onCancel} />
      </Row>
      {customer ? (sure
        ? <Row style={{ marginTop: 6 }}><Button small kind="danger" title={`Yes, remove ${customer.name}`} onPress={remove} busy={busy} /><Button small kind="ghost" title="Keep" onPress={() => setSure(false)} /></Row>
        : <View style={{ alignSelf: 'flex-start', marginTop: 6 }}><Button small kind="ghost" title="Remove from list" onPress={() => setSure(true)} /></View>) : null}
    </Card>
  );
}

// Under a customer in the list: their trips and stays, and the waivers signed for each, with fill out and edit.
function CustomerTrips({ id, email, phone, bookings, waivers, reload }: { id: string | null; email: string | null; phone?: string | null; bookings: BookingRow[]; waivers: Waiver[]; reload: () => void }) {
  const em = (email ?? '').toLowerCase();
  const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '').slice(-10);
  const ph = digits(phone);
  const mine = bookings.filter((b) => (id && b.guest_id === id) || (em && (b.guest_email ?? '').toLowerCase() === em) || (ph.length === 10 && digits(b.guest_phone) === ph))
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  const trips = mine.filter((b) => b.listing?.kind === 'trip');
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  if (!mine.length) return <View style={{ borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8 }}><P muted>No trips or stays yet.</P></View>;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8, gap: 10 }}>
      {mine.map((b) => {
        const w = waivers.filter((x) => x.booking_id === b.id);
        const trip = b.listing?.kind === 'trip';
        return (
          <View key={b.id} style={{ gap: 3 }}>
            <Text style={{ fontWeight: '700' }}>{b.listing?.title ?? 'Booking'}</Text>
            <P muted style={{ fontSize: 14 }}>{`${when(b)} · ${b.guests} guest${b.guests === 1 ? '' : 's'} · ${STATUS[b.status]?.label ?? b.status}`}</P>
            {trip ? (
              <View style={{ gap: 4, paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: w.length ? colors.good : colors.water }}>
                <Text style={{ fontWeight: '800', color: w.length ? colors.good : colors.water, fontSize: 13 }}>{w.length ? `Waiver signed (${w.length})` : 'Waiver not signed yet'}</Text>
                {w.map((x) => editing === x.id
                  ? <WaiverForm key={x.id} trips={trips} bookingId={b.id} waiver={x} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />
                  : (
                    <Row key={x.id} gap={8}>
                      <P style={{ fontSize: 14, flex: 1 }}>{[x.signer_name, x.minors ? `for minors: ${x.minors}` : '', new Date(x.signed_at).toLocaleDateString(), x.signer_email, x.signer_phone].filter(Boolean).join(' · ')}</P>
                      <Button small kind="ghost" title="Edit" onPress={() => { setEditing(x.id); setAdding(null); }} />
                    </Row>
                  ))}
                {adding === b.id
                  ? <WaiverForm trips={trips} bookingId={b.id} onDone={() => { setAdding(null); reload(); }} onCancel={() => setAdding(null)} />
                  : <View style={{ alignSelf: 'flex-start' }}><Button small kind="secondary" title={w.length ? 'Add another signer' : 'Fill out waiver'} onPress={() => { setAdding(b.id); setEditing(null); }} /></View>}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Customers({ bookings, waivers, reload, people }: Ctx) {
  const [open, setOpen] = useState<string | null>(null);
  const [rows, setRows] = useState<Profile[]>([]);
  const [extra, setExtra] = useState<GuestContact[]>([]);
  const [filter, setFilter] = useState<'all' | 'email' | 'sms'>('all');
  const [composing, setComposing] = useState(false);
  const [added, setAdded] = useState<AddedCustomer[]>([]);
  const [form, setForm] = useState<AddedCustomer | 'new' | null>(null);
  const loadAdded = useCallback(() => { addedCustomers().then(setAdded); }, []);
  useEffect(() => { customers().then((r) => setRows(r.filter((p) => p.role === 'guest'))); guestContacts().then(setExtra); loadAdded(); }, [loadAdded]);
  // One list: people you added (callers), customers with an account, then people who booked as a guest (no account).
  const known = new Set(rows.map((p) => (p.email ?? '').toLowerCase()));
  const all = [
    ...added.map((c) => ({ key: `a-${c.id}`, name: c.name, email: c.email, phone: c.phone, city: null as string | null,
      mEmail: c.marketing_email, mSms: c.marketing_sms, joined: c.created_at, last: null as string | null, account: false, added: c })),
    ...rows.map((p) => ({ key: p.id, name: p.full_name || p.email || 'Customer', email: p.email, phone: p.phone, city: p.home_city,
      mEmail: p.marketing_email, mSms: p.marketing_sms, joined: p.created_at, last: p.last_booking_at, account: true, added: null })),
    ...extra.filter((c) => !known.has(c.email.toLowerCase())).map((c) => ({ key: `g-${c.email}`, name: c.name || c.email, email: c.email, phone: c.phone, city: null,
      mEmail: c.marketing_email, mSms: c.marketing_sms, joined: c.updated_at, last: null, account: false, added: null })),
  ];
  const shown = all.filter((p) => filter === 'all' || (filter === 'email' ? p.mEmail : p.mSms));
  function download() {
    if (Platform.OS !== 'web') return;
    const head = ['Name', 'Email', 'Phone', 'Home city', 'Emails OK', 'Texts OK', 'Account', 'Joined', 'Last booking'];
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [head, ...shown.map((p) => [p.name, p.email, p.phone, p.city, p.mEmail ? 'yes' : 'no', p.mSms ? 'yes' : 'no',
      p.account ? 'yes' : p.added?.guide_id ? 'added by a guide' : p.added ? 'added by admin' : 'guest checkout', p.joined?.slice(0, 10), p.last?.slice(0, 10)])].map((r) => r.map(q).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `premier-booking-customers-${filter}.csv`;
    a.click();
  }
  return (
    <View style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <H2>{`Customers (${all.length})`}</H2>
        <Row gap={8}>
          <Button title="Add customer" kind="secondary" onPress={() => setForm('new')} />
          {!composing ? <Button title="Message all" onPress={() => setComposing(true)} /> : null}
        </Row>
      </Row>
      {form === 'new' ? <AddCustomerForm onDone={() => { setForm(null); loadAdded(); }} onCancel={() => setForm(null)} /> : null}
      {composing ? <MessageAll onClose={() => setComposing(false)} /> : null}
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        <Chip label={`All (${all.length})`} active={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label={`OK to email (${all.filter((p) => p.mEmail).length})`} active={filter === 'email'} onPress={() => setFilter('email')} />
        <Chip label={`OK to text (${all.filter((p) => p.mSms).length})`} active={filter === 'sms'} onPress={() => setFilter('sms')} />
        {Platform.OS === 'web' ? <Button small kind="secondary" title="Download list" onPress={download} /> : null}
      </Row>
      {shown.map((p) => (
        <Card key={p.key} style={{ gap: 2 }}>
          <Pressable onPress={() => setOpen(open === p.key ? null : p.key)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontWeight: '700', fontSize: 16, flex: 1 }}>{p.name}</Text>
            <Text style={{ color: colors.water, fontWeight: '700', fontSize: 13 }}>{open === p.key ? 'Close' : 'Trips and waivers'}</Text>
          </Pressable>
          <P muted>{[p.email, p.phone, p.city].filter(Boolean).join(' · ')}</P>
          <Row gap={10} style={{ flexWrap: 'wrap' }}>
            {p.phone ? <Pressable onPress={() => Linking.openURL(`tel:${p.phone}`)}><Text style={{ color: colors.water, fontWeight: '700' }}>Call</Text></Pressable> : null}
            {p.phone ? <Pressable onPress={() => Linking.openURL(`sms:${p.phone}`)}><Text style={{ color: colors.water, fontWeight: '700' }}>Text</Text></Pressable> : null}
            {p.email ? <Pressable onPress={() => Linking.openURL(`mailto:${p.email}`)}><Text style={{ color: colors.water, fontWeight: '700' }}>Email</Text></Pressable> : null}
          </Row>
          {p.added?.notes ? <P style={{ fontSize: 14 }}>{p.added.notes}</P> : null}
          <P muted style={{ fontSize: 13 }}>{`${p.mEmail ? 'Emails OK' : 'No deal emails'} · ${p.mSms ? 'Texts OK' : 'No deal texts'}${p.account ? '' : p.added?.guide_id ? ` · ${people.find((x) => x.id === p.added!.guide_id)?.full_name || 'a guide'}'s customer` : p.added ? ' · added by the office' : ' · booked as a guest'}${p.last ? ` · last request ${p.last.slice(0, 10)}` : ''}`}</P>
          {p.added && form !== null && form !== 'new' && form.id === p.added.id
            ? <AddCustomerForm customer={p.added} onDone={() => { setForm(null); loadAdded(); }} onCancel={() => setForm(null)} />
            : p.added ? <View style={{ alignSelf: 'flex-start' }}><Button small kind="ghost" title="Edit" onPress={() => setForm(p.added)} /></View> : null}
          {open === p.key ? <CustomerTrips id={p.account ? p.key : null} email={p.email} phone={p.phone} bookings={bookings} waivers={waivers} reload={reload} /> : null}
        </Card>
      ))}
      {!shown.length ? <P muted>{all.length ? 'No one in this group.' : 'No customers yet. Everyone who makes an account or books shows up here.'}</P> : null}
    </View>
  );
}
