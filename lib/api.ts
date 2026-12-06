import { catalog } from './catalog';
import { addDays } from './format';
import { supabase } from './supabase';
import type { Area, Assignment, BaySystem, Booking, Comment, Guide, Listing, Notification, Post, Profile, Rating, Review, ReviewInfo, Sponsor, TaxForm, Waiver } from './types';
import type { DayMark } from '../components/Calendar';

// Everything that talks to the database lives here. Without a database, reads fall back to the built-in catalog.

export async function liveCatalog(): Promise<{ areas: Area[]; bays: BaySystem[]; listings: Listing[] }> {
  if (!supabase) return catalog;
  const [a, b, l] = await Promise.all([
    supabase.from('areas').select('*').eq('published', true).order('sort'),
    supabase.from('bay_systems').select('*').order('name'),
    supabase.from('listings').select('*').eq('published', true).order('created_at'),
  ]);
  if (a.error || b.error || l.error) return catalog;
  return { areas: a.data as Area[], bays: b.data as BaySystem[], listings: l.data as Listing[] };
}

export async function listingBySlugLive(slug: string): Promise<Listing | null> {
  if (!supabase) return catalog.listings.find((l) => l.slug === slug) ?? null;
  const { data } = await supabase.from('listings').select('*').eq('slug', slug).maybeSingle();
  return (data as Listing) ?? catalog.listings.find((l) => l.slug === slug) ?? null;
}

export async function busyDays(listingId: string, from: string, days = 400): Promise<Record<string, DayMark>> {
  if (!supabase) return {};
  const { data, error } = await supabase.rpc('listing_busy_days', { p_listing: listingId, p_from: from, p_to: addDays(from, days) });
  if (error || !data) return {};
  const out: Record<string, DayMark> = {};
  for (const r of data as { day: string; kind: DayMark }[]) out[r.day] = r.kind;
  return out;
}

export type BookingDraft = Omit<Booking, 'id' | 'status' | 'created_at' | 'host_note' | 'guest_id' | 'group_id'>;

// One request, or a stay plus trips sent together (they share a group id so the host sees them as one trip).
export async function requestBookings(items: BookingDraft[]) {
  if (!supabase) throw new Error('Booking opens once the database is connected.');
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Please sign in first.');
  const group = items.length > 1 ? (globalThis.crypto?.randomUUID?.() ?? null) : null;
  const { error } = await supabase.from('bookings')
    .insert(items.map((b) => ({ ...b, guest_id: u.user!.id, status: 'requested', group_id: group })));
  if (error) throw new Error(error.message);
}

export async function saveMyProfile(patch: Partial<Profile>) {
  const { data: u } = await supabase!.auth.getUser();
  const { error } = await supabase!.from('profiles').update(patch).eq('id', u.user!.id);
  if (error) throw new Error(error.message);
}

export async function customers(): Promise<Profile[]> {
  const { data } = await supabase!.from('profiles').select('*').order('created_at', { ascending: false });
  return (data as Profile[]) ?? [];
}

// People who booked or asked without making an account (admin only).
export type GuestContact = { email: string; name: string | null; phone: string | null; marketing_email: boolean; marketing_sms: boolean; updated_at: string };
// Customers the admin added by hand (people who called in). Name and phone is enough.
export type AddedCustomer = { id: string; guide_id?: string | null; name: string; phone: string | null; email: string | null; notes: string | null; marketing_sms: boolean; marketing_email: boolean; consent_at: string | null; created_at: string };
export async function addedCustomers(): Promise<AddedCustomer[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('customer_contacts').select('*').order('created_at', { ascending: false });
  return error ? [] : ((data as AddedCustomer[]) ?? []);
}
export async function saveAddedCustomer(c: { id?: string; name: string; phone: string; email: string; notes: string; marketing_sms: boolean; marketing_email: boolean }) {
  const row = { name: c.name.trim(), phone: c.phone.trim() || null, email: c.email.trim().toLowerCase() || null, notes: c.notes.trim() || null,
    marketing_sms: c.marketing_sms, marketing_email: c.marketing_email, consent_at: c.marketing_sms || c.marketing_email ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
  const { error } = c.id ? await supabase!.from('customer_contacts').update(row).eq('id', c.id) : await supabase!.from('customer_contacts').insert(row);
  if (error) throw new Error(error.message);
}
export async function removeAddedCustomer(id: string) {
  const { error } = await supabase!.from('customer_contacts').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function guestContacts(): Promise<GuestContact[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('guest_contacts').select('*').order('updated_at', { ascending: false });
  return error ? [] : ((data as GuestContact[]) ?? []);
}

export async function myBookings(): Promise<(Booking & { listing: Listing | null })[]> {
  if (!supabase) return [];
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return [];
  const { data } = await supabase.from('bookings').select('*, listing:listings(*)').eq('guest_id', u.user.id).order('start_date', { ascending: false });
  return (data as never) ?? [];
}

export async function cancelBooking(id: string) {
  const { error } = await supabase!.from('bookings').update({ status: 'cancelled' }).eq('id', id);
  if (error) throw new Error(error.message);
}

// Host side ------------------------------------------------------------------------------

export async function hostListings(): Promise<Listing[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('listings').select('*').order('kind').order('created_at');
  return (data as Listing[]) ?? [];
}

export async function hostBookings(): Promise<(Booking & { listing: Listing | null })[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('bookings').select('*, listing:listings(*)').order('start_date');
  return (data as never) ?? [];
}

// Admin edits to a booking from the calendar: dates, time, group size, guest details, notes, status.
export async function updateBooking(id: string, patch: Partial<Booking>) {
  const { error } = await supabase!.from('bookings').update(patch).eq('id', id);
  if (error) {
    if (error.message.includes('bookings_no_overlap')) throw new Error('Those dates overlap another confirmed booking on the same house or trip.');
    throw new Error(error.message);
  }
}

export async function decideBooking(id: string, status: 'accepted' | 'declined', hostNote?: string) {
  const { data: u } = await supabase!.auth.getUser();
  const { error } = await supabase!.from('bookings')
    .update({ status, host_note: hostNote || null, decided_by: u.user?.id, decided_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    if (error.message.includes('bookings_no_overlap')) throw new Error('Those dates overlap a booking you already accepted.');
    throw new Error(error.message);
  }
}

export async function hostCalendar(listingId: string, from: string): Promise<Record<string, DayMark>> {
  const marks = await busyDays(listingId, from);
  const { data } = await supabase!.from('bookings').select('start_date,end_date').eq('listing_id', listingId).eq('status', 'requested');
  for (const b of (data as { start_date: string; end_date: string }[]) ?? []) {
    for (let d = b.start_date; d < (b.end_date > b.start_date ? b.end_date : addDays(b.start_date, 1)); d = addDays(d, 1)) {
      if (!marks[d]) marks[d] = 'requested';
    }
  }
  return marks;
}

export async function toggleBlocked(listingId: string, day: string, blocked: boolean) {
  const q = blocked
    ? supabase!.from('blocked_dates').insert({ listing_id: listingId, day })
    : supabase!.from('blocked_dates').delete().eq('listing_id', listingId).eq('day', day);
  const { error } = await q;
  if (error) throw new Error(error.message);
}

// Remove a house or trip. One with bookings on it can't be deleted (the bookings keep their history), so it's hidden instead.
export async function removeListing(id: string): Promise<'deleted' | 'hidden'> {
  const del = await supabase!.from('listings').delete().eq('id', id).select('id');
  if (!del.error && del.data?.length) return 'deleted';
  if (del.error && del.error.code !== '23503') throw new Error(del.error.message);
  const hid = await supabase!.from('listings').update({ published: false, updated_at: new Date().toISOString() }).eq('id', id);
  if (hid.error) throw new Error(hid.error.message);
  return 'hidden';
}

export async function saveListing(l: Partial<Listing> & { id?: string }) {
  const { id, ...rest } = l;
  const res = id
    ? await supabase!.from('listings').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id).select().single()
    : await supabase!.from('listings').insert(rest).select().single();
  if (res.error) throw new Error(res.error.message);
  return res.data as Listing;
}

export async function hosts(): Promise<Profile[]> {
  const { data } = await supabase!.from('profiles').select('*').in('role', ['admin', 'partner']).order('full_name');
  return (data as Profile[]) ?? [];
}

export async function setRole(id: string, role: Profile['role']) {
  const { error } = await supabase!.from('profiles').update({ role }).eq('id', id);
  if (error) throw new Error(error.message);
}

export type Invite = { code: string; label: string; role: string; used_at: string | null; expires_at: string; created_at: string };
export async function invites(): Promise<Invite[]> {
  const { data } = await supabase!.from('invites').select('*').order('created_at', { ascending: false });
  return (data as Invite[]) ?? [];
}
export async function createInvite(label: string, email?: string) {
  const { data: u } = await supabase!.auth.getUser();
  const { data, error } = await supabase!.from('invites').insert({ label, email: email || null, created_by: u.user?.id }).select().single();
  if (error) throw new Error(error.message);
  return data as Invite;
}
export async function redeemInvite(code: string) {
  const { data, error } = await supabase!.rpc('redeem_invite', { invite_code: code });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function saveArea(a: Partial<Area>) {
  const res = a.id ? await supabase!.from('areas').update(a).eq('id', a.id) : await supabase!.from('areas').insert(a);
  if (res.error) throw new Error(res.error.message);
}
export async function saveBay(b: Partial<BaySystem>) {
  const res = b.id ? await supabase!.from('bay_systems').update(b).eq('id', b.id) : await supabase!.from('bay_systems').insert(b);
  if (res.error) throw new Error(res.error.message);
}
export async function allAreas(): Promise<{ areas: Area[]; bays: BaySystem[] }> {
  const [a, b] = await Promise.all([
    supabase!.from('areas').select('*').order('sort'),
    supabase!.from('bay_systems').select('*').order('name'),
  ]);
  return { areas: (a.data as Area[]) ?? [], bays: (b.data as BaySystem[]) ?? [] };
}

export const slugify = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');


// Team: guides, house owners, staff ------------------------------------------------------
export type PendingMember = { email: string; full_name: string | null; phone: string | null; team_type: Profile['team_type']; worker_type: Profile['worker_type']; created_at: string };

export async function team(): Promise<{ members: Profile[]; waiting: PendingMember[]; forms: TaxForm[] }> {
  const [m, p, f] = await Promise.all([
    supabase!.from('profiles').select('*').in('role', ['admin', 'partner']).order('full_name'),
    supabase!.from('preset_roles').select('*').order('created_at', { ascending: false }),
    supabase!.from('tax_forms').select(TAX_COLS),
  ]);
  const members = (m.data as Profile[]) ?? [];
  const known = new Set(members.map((x) => (x.email ?? '').toLowerCase()));
  const waiting = ((p.data as PendingMember[]) ?? []).filter((x) => !known.has(x.email.toLowerCase()));
  return { members, waiting, forms: (f.data as unknown as TaxForm[]) ?? [] };
}

export async function addTeamMember(m: { email: string; name: string; phone: string; team_type: string; worker_type: string }) {
  const { data, error } = await supabase!.rpc('add_team_member', {
    p_email: m.email, p_name: m.name, p_phone: m.phone, p_team_type: m.team_type, p_worker_type: m.worker_type,
  });
  if (error) throw new Error(error.message);
  return data as boolean; // true when they already had an account
}

export async function profileById(id: string): Promise<Profile | null> {
  const { data } = await supabase!.from('profiles').select('*').eq('id', id).maybeSingle();
  return data as Profile | null;
}

export async function publicTeam(): Promise<Pick<Profile, 'id' | 'full_name' | 'bio' | 'photo_url' | 'team_type'>[]> {
  if (!supabase) return [];
  const { data } = await supabase.rpc('public_team');
  return (data as never[]) ?? [];
}

// W-9 -----------------------------------------------------------------------------------
const TAX_COLS = 'profile_id, legal_name, business_name, tax_class, address, city_state_zip, tin_type, tin_last4, signature_name, signed_at';

export async function myTaxForm(userId: string): Promise<TaxForm | null> {
  const { data } = await supabase!.from('tax_forms').select(TAX_COLS).eq('profile_id', userId).maybeSingle();
  return data as unknown as TaxForm | null;
}

export async function saveW9(f: { legal_name: string; business_name: string; tax_class: string; address: string; city_state_zip: string; tin_type: string; tin: string; signature_name: string }) {
  const { data, error } = await supabase!.rpc('save_w9', {
    p_legal_name: f.legal_name, p_business_name: f.business_name, p_tax_class: f.tax_class, p_address: f.address,
    p_city_state_zip: f.city_state_zip, p_tin_type: f.tin_type, p_tin: f.tin, p_signature_name: f.signature_name,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function revealTin(profileId: string) {
  const { data, error } = await supabase!.rpc('reveal_tin', { p_profile: profileId });
  if (error) throw new Error(error.message);
  return data as string | null;
}

// Jobs (booking assignments) --------------------------------------------------------------
export type JobRow = Assignment & { booking: (Booking & { listing: Listing | null }) | null };

export async function assignmentsFor(bookingIds: string[]): Promise<Assignment[]> {
  if (!bookingIds.length) return [];
  const { data } = await supabase!.from('booking_assignments').select('*').in('booking_id', bookingIds);
  return (data as Assignment[]) ?? [];
}

export async function assign(bookingId: string, assigneeId: string, job: string) {
  const { data: u } = await supabase!.auth.getUser();
  const { error } = await supabase!.from('booking_assignments').insert({ booking_id: bookingId, assignee_id: assigneeId, job, assigned_by: u.user?.id });
  if (error) throw new Error(error.message.includes('duplicate') ? 'They are already on this booking.' : error.message);
}

export async function unassign(id: string) {
  const { error } = await supabase!.from('booking_assignments').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function jobsFor(userId: string): Promise<JobRow[]> {
  const { data, error } = await supabase!.from('booking_assignments').select('*, booking:bookings(*, listing:listings(*))')
    .eq('assignee_id', userId).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data as JobRow[]) ?? []).filter((j) => j.booking).sort((a, b) => a.booking!.start_date.localeCompare(b.booking!.start_date));
}

export async function respondJob(id: string, accept: boolean, note?: string) {
  const { error } = await supabase!.rpc('respond_assignment', { p_id: id, p_accept: accept, p_note: note || null });
  if (error) throw new Error(error.message);
}

// Notifications ---------------------------------------------------------------------------
export async function myNotifications(limit = 30): Promise<Notification[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(limit);
  return (data as Notification[]) ?? [];
}

export async function markAllRead() {
  const { error } = await supabase!.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
  if (error) throw new Error(error.message);
}

// Waivers -----------------------------------------------------------------------------------
export async function waiverText(): Promise<string> {
  const { data } = await supabase!.from('app_settings').select('value').eq('key', 'waiver_text').maybeSingle();
  return (data?.value as string) ?? '';
}

export async function getSetting(key: string): Promise<string> {
  const { data } = await supabase!.from('app_settings').select('value').eq('key', key).maybeSingle();
  return (data?.value as string) ?? '';
}

export async function saveSetting(key: string, value: string) {
  const { error } = await supabase!.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function waiversFor(bookingIds: string[]): Promise<Waiver[]> {
  if (!bookingIds.length) return [];
  const { data } = await supabase!.from('waivers').select('id, booking_id, signer_id, signer_name, signer_email, signer_phone, minors, note, added_by, edited_at, signed_at').in('booking_id', bookingIds);
  return (data as Waiver[]) ?? [];
}

export async function signWaiver(bookingId: string, signerName: string, minors: string, text: string) {
  const { data: u } = await supabase!.auth.getUser();
  const { error } = await supabase!.from('waivers').insert({
    booking_id: bookingId, signer_id: u.user?.id, signer_name: signerName, signer_email: u.user?.email, minors: minors || null, waiver_text: text,
  });
  if (error) throw new Error(error.message);
}

// Admin: add a waiver for a guest (signed in person on this phone, or on paper), fix one, or delete one.
export type WaiverInput = { booking_id: string; signer_name: string; signer_email?: string; signer_phone?: string; minors?: string; note?: string };
export async function addWaiver(w: WaiverInput) {
  const { data: u } = await supabase!.auth.getUser();
  const text = await waiverText();
  const { error } = await supabase!.from('waivers').insert({
    booking_id: w.booking_id, signer_id: null, signer_name: w.signer_name.trim(), signer_email: w.signer_email?.trim() || null,
    signer_phone: w.signer_phone?.trim() || null, minors: w.minors?.trim() || null, note: w.note?.trim() || null, waiver_text: text, added_by: u.user?.id,
  });
  if (error) throw new Error(error.message);
}
export async function updateWaiver(id: string, w: Partial<WaiverInput>) {
  const { error } = await supabase!.from('waivers').update({
    signer_name: w.signer_name?.trim(), signer_email: w.signer_email?.trim() || null, signer_phone: w.signer_phone?.trim() || null,
    minors: w.minors?.trim() || null, note: w.note?.trim() || null, edited_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function deleteWaiver(id: string) {
  const { error } = await supabase!.from('waivers').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function bookingById(id: string): Promise<(Booking & { listing: Listing | null }) | null> {
  const { data } = await supabase!.from('bookings').select('*, listing:listings(*)').eq('id', id).maybeSingle();
  return data as (Booking & { listing: Listing | null }) | null;
}

// Guest checkout: no account. The database checks the request and files it with no guest login attached.
export type InquiryItem = Pick<BookingDraft, 'listing_id' | 'start_date' | 'end_date' | 'start_time' | 'guests' | 'notes'> & { guide_id?: string | null };
export async function guestInquiry(items: InquiryItem[], contact: { name: string; email: string; phone: string; marketingSms?: boolean; marketingEmail?: boolean }) {
  if (!supabase) throw new Error('Booking opens once the database is connected.');
  const base = { p_items: items, p_name: contact.name, p_email: contact.email, p_phone: contact.phone };
  let { error } = await supabase.rpc('guest_inquiry', { ...base, p_marketing_sms: Boolean(contact.marketingSms), p_marketing_email: Boolean(contact.marketingEmail) });
  // Until the opt-in database update is applied, the older version (no opt-in) still takes the request.
  if (error && /could not find|PGRST202/i.test(`${error.code} ${error.message}`)) ({ error } = await supabase.rpc('guest_inquiry', base));
  if (error) throw new Error(error.message);
}

// Specials and check-ins from the admin: who would get it, and sending it.
export async function announcementAudience(): Promise<{ app: number; text: number; email: number } | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('announcement_audience');
  return error ? null : (data as { app: number; text: number; email: number } | null);
}
export async function sendAnnouncement(m: { title: string; body: string; link: string; text: boolean; email: boolean; image?: string | null }) {
  const { data, error } = await supabase!.rpc('send_announcement', { p_title: m.title, p_body: m.body, p_link: m.link, p_text: m.text, p_email: m.email, p_image: m.image ?? null });
  if (error) throw new Error(/could not find|PGRST202/i.test(`${error.code} ${error.message}`) ? 'This needs the messages database update first (see the script in your files).' : error.message);
  return data as number;
}

// ---- Community posts and reviews ----

export type FeedItem = ({ type: 'post' } & Post) | ({ type: 'review' } & Review);

export async function communityFeed(limit = 40): Promise<FeedItem[]> {
  if (!supabase) return [];
  const [p, r] = await Promise.all([
    supabase.from('posts').select('*').eq('in_community', true).order('created_at', { ascending: false }).limit(limit),
    supabase.from('reviews').select('*').order('created_at', { ascending: false }).limit(limit),
  ]);
  const items: FeedItem[] = [
    ...((p.data ?? []) as Post[]).map((x) => ({ type: 'post' as const, ...x })),
    ...((r.data ?? []) as Review[]).map((x) => ({ type: 'review' as const, ...x })),
  ];
  return items.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}

export async function feedItem(id: string): Promise<FeedItem | null> {
  if (!supabase) return null;
  const p = await supabase.from('posts').select('*').eq('id', id).maybeSingle();
  if (p.data) return { type: 'post', ...(p.data as Post) };
  const r = await supabase.from('reviews').select('*').eq('id', id).maybeSingle();
  return r.data ? { type: 'review', ...(r.data as Review) } : null;
}

// guideId: post on a guide's page. A guide's own post shows in Community too unless inCommunity is false.
export async function createPost(body: string, photos: string[], listingId: string | null, opts?: { guideId?: string; inCommunity?: boolean }) {
  const { data: u } = await supabase!.auth.getUser();
  const row: Record<string, unknown> = { author_id: u.user?.id, body: body.trim(), photos, listing_id: listingId };
  if (opts?.guideId) row.guide_id = opts.guideId;
  if (opts?.inCommunity === false) row.in_community = false;
  const { error } = await supabase!.from('posts').insert(row);
  if (error) throw error;
}

export async function deletePost(id: string) {
  const { error } = await supabase!.from('posts').delete().eq('id', id);
  if (error) throw error;
}

export async function setHidden(type: 'post' | 'review', id: string, hidden: boolean) {
  const { error } = await supabase!.from(type === 'post' ? 'posts' : 'reviews').update({ hidden, pending: false }).eq('id', id);
  if (error) throw error;
  ratingsCache = null;
}

// How many posts and reviews are waiting for an admin.
export async function pendingCommunityCount(): Promise<number> {
  if (!supabase) return 0;
  const [p, r, c, g] = await Promise.all([
    supabase.from('posts').select('id', { count: 'exact', head: true }).eq('pending', true),
    supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('pending', true),
    supabase.from('post_comments').select('id', { count: 'exact', head: true }).eq('pending', true),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).not('guide_requested_at', 'is', null),
  ]);
  return (p.count ?? 0) + (r.count ?? 0) + (c.count ?? 0) + (g.count ?? 0);
}

// Approve, or deny with a reason (kept, and sent to the person who posted it).
export async function moderate(type: 'post' | 'review' | 'comment', id: string, approve: boolean, reason?: string) {
  const { error } = await supabase!.rpc('moderate', { p_type: type, p_id: id, p_approve: approve, p_reason: reason ?? null });
  if (error) throw new Error(error.message);
  ratingsCache = null;
}

// The admin Approvals tab: everything waiting, and the latest ones denied with their reasons.
export async function approvalQueue(): Promise<{ waiting: FeedItem[]; denied: FeedItem[] }> {
  if (!supabase) return { waiting: [], denied: [] };
  const [pp, pr, dp, dr] = await Promise.all([
    supabase.from('posts').select('*').eq('pending', true).order('created_at'),
    supabase.from('reviews').select('*').eq('pending', true).order('created_at'),
    supabase.from('posts').select('*').not('deny_reason', 'is', null).order('decided_at', { ascending: false }).limit(20),
    supabase.from('reviews').select('*').not('deny_reason', 'is', null).order('decided_at', { ascending: false }).limit(20),
  ]);
  const tag = (rows: unknown, type: 'post' | 'review') => ((rows ?? []) as (Post & Review)[]).map((x) => ({ type, ...x }) as FeedItem);
  return {
    waiting: [...tag(pp.data, 'post'), ...tag(pr.data, 'review')].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    denied: [...tag(dp.data, 'post'), ...tag(dr.data, 'review')].sort((a, b) => (b.decided_at ?? '').localeCompare(a.decided_at ?? '')).slice(0, 20),
  };
}

// Admin approval: show it to everyone.
export const approveItem = (type: 'post' | 'review', id: string) => moderate(type, id, true);

// Stars per house and trip, fetched once per visit and shared by every card.
let ratingsCache: Promise<Record<string, Rating>> | null = null;
export function ratings(): Promise<Record<string, Rating>> {
  if (!supabase) return Promise.resolve({});
  ratingsCache ??= (async () => {
    const { data, error } = await supabase!.from('listing_ratings').select('*');
    if (error) { ratingsCache = null; return {}; }
    return Object.fromEntries(((data ?? []) as Rating[]).map((r) => [r.listing_id, r]));
  })();
  return ratingsCache;
}

export async function reviewsFor(listingId: string): Promise<Review[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('reviews').select('*').eq('listing_id', listingId).eq('hidden', false).order('created_at', { ascending: false });
  return (data ?? []) as Review[];
}

export async function reviewInfo(token: string): Promise<ReviewInfo | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('review_info', { p_token: token });
  if (error) return null;
  return (data as ReviewInfo) ?? null;
}

export async function submitReview(token: string, r: { stars: number; body: string; photos: string[]; name?: string }) {
  const { data, error } = await supabase!.rpc('submit_review', { p_token: token, p_stars: r.stars, p_body: r.body, p_photos: r.photos, p_name: r.name ?? null });
  if (error) throw error;
  return data as string;
}

// Upload already-shrunk photos to the community bucket under folder (posts/<user id> or reviews/<token>).
export async function uploadPhotos(folder: string, blobs: Blob[]): Promise<string[]> {
  const urls: string[] = [];
  for (const b of blobs) {
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase!.storage.from('community').upload(path, b, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
    urls.push(supabase!.storage.from('community').getPublicUrl(path).data.publicUrl);
  }
  return urls;
}


// ---- Guides: pages, booking, favorites, their own customers ----

export async function publicGuides(): Promise<Guide[]> {
  if (!supabase) return [];
  const { data } = await supabase.rpc('public_guides');
  return (data as Guide[]) ?? [];
}

// Days the guide can't take a trip: their days off and confirmed trips. Only dates, nothing about the trips.
export async function guideBusy(guideId: string, from: string, days = 400): Promise<Record<string, DayMark>> {
  if (!supabase) return {};
  const { data } = await supabase.rpc('guide_busy_days', { p_guide: guideId, p_from: from, p_to: addDays(from, days) });
  const out: Record<string, DayMark> = {};
  for (const r of (data as { day: string; why: string }[]) ?? []) out[r.day] = r.why === 'off' ? 'blocked' : 'booked';
  return out;
}

export async function guidesFree(from: string, to: string): Promise<string[]> {
  if (!supabase) return [];
  const { data } = await supabase.rpc('guides_free', { p_from: from, p_to: to });
  return ((data as (string | { guides_free: string })[]) ?? []).map((x) => (typeof x === 'string' ? x : x.guides_free));
}

export async function myFishedGuides(): Promise<string[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('my_fished_guides');
  if (error) return [];
  return ((data as (string | { my_fished_guides: string })[]) ?? []).map((x) => (typeof x === 'string' ? x : x.my_fished_guides));
}

export async function myReviewToken(guideId: string): Promise<string | null> {
  const { data, error } = await supabase!.rpc('my_review_token', { p_guide: guideId });
  return error ? null : ((data as string | null) ?? null);
}

export async function guidePosts(guideId: string): Promise<Post[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('posts').select('*').eq('guide_id', guideId).order('created_at', { ascending: false }).limit(50);
  return (data as Post[]) ?? [];
}

export async function guideReviews(guideId: string): Promise<Review[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('reviews').select('*').eq('guide_id', guideId).eq('hidden', false).order('created_at', { ascending: false });
  return (data as Review[]) ?? [];
}

// Favorite guide: saved on the account, or on this phone when signed out.
const FAV_KEY = 'pb-fav-guide';
export function localFavorite(): string | null {
  try { return typeof localStorage !== 'undefined' ? localStorage.getItem(FAV_KEY) : null; } catch { return null; }
}
export async function setFavoriteGuide(id: string | null, signedIn: boolean) {
  try { if (typeof localStorage !== 'undefined') { if (id) localStorage.setItem(FAV_KEY, id); else localStorage.removeItem(FAV_KEY); } } catch { /* private mode */ }
  if (signedIn) await saveMyProfile({ favorite_guide_id: id });
}

// Comments on posts.
export async function commentsFor(postId: string): Promise<Comment[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('post_comments').select('*').eq('post_id', postId).order('created_at');
  return (data as Comment[]) ?? [];
}
export async function addComment(postId: string, body: string) {
  const { data: u } = await supabase!.auth.getUser();
  const { error } = await supabase!.from('post_comments').insert({ post_id: postId, author_id: u.user?.id, body: body.trim() });
  if (error) throw new Error(error.message);
}
export async function deleteComment(id: string) {
  const { error } = await supabase!.from('post_comments').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
export async function pendingComments(): Promise<(Comment & { post: Pick<Post, 'id' | 'body' | 'photos' | 'guide_id'> | null })[]> {
  if (!supabase) return [];
  const { data } = await supabase.from('post_comments').select('*, post:posts(id, body, photos, guide_id)').eq('pending', true).order('created_at');
  return (data as never) ?? [];
}

// Guide days off.
export async function myDaysOff(guideId: string): Promise<string[]> {
  const { data } = await supabase!.from('guide_days_off').select('day').eq('guide_id', guideId);
  return ((data as { day: string }[]) ?? []).map((d) => d.day);
}
export async function setDayOff(guideId: string, day: string, off: boolean) {
  const { error } = off
    ? await supabase!.from('guide_days_off').insert({ guide_id: guideId, day })
    : await supabase!.from('guide_days_off').delete().eq('guide_id', guideId).eq('day', day);
  if (error) throw new Error(error.message);
}

// A guide's own customer list. Only that guide sees it (admins see everyone in the main list).
export type GuideCustomer = { key: string; name: string; phone: string | null; email: string | null; source: string; marketing_sms: boolean; marketing_email: boolean; last_trip: string | null; contact_id: string | null; notes: string | null };
export async function myGuideCustomers(): Promise<GuideCustomer[]> {
  const { data, error } = await supabase!.rpc('my_guide_customers');
  if (error) throw new Error(error.message);
  return ((data as GuideCustomer[]) ?? []).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}
export async function saveGuideCustomer(c: { id?: string; name: string; phone: string; email: string; notes: string; marketing_sms: boolean; marketing_email: boolean }) {
  const { data: u } = await supabase!.auth.getUser();
  const row = { name: c.name.trim(), phone: c.phone.trim() || null, email: c.email.trim().toLowerCase() || null, notes: c.notes.trim() || null, guide_id: u.user?.id,
    marketing_sms: c.marketing_sms, marketing_email: c.marketing_email, consent_at: c.marketing_sms || c.marketing_email ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
  const { error } = c.id ? await supabase!.from('customer_contacts').update(row).eq('id', c.id) : await supabase!.from('customer_contacts').insert(row);
  if (error) throw new Error(error.message);
}
export async function sendGuideMessage(m: { title: string; body: string; text: boolean; email: boolean }) {
  const { data, error } = await supabase!.rpc('send_guide_message', { p_title: m.title, p_body: m.body, p_text: m.text, p_email: m.email });
  if (error) throw new Error(error.message);
  return data as number;
}

// Guide sign-up: ask for a guide page, and the admin's approve or deny.
export async function requestGuidePage() {
  const { error } = await supabase!.rpc('request_guide_page');
  if (error) throw new Error(error.message);
}
export async function guideSignups(): Promise<Profile[]> {
  const { data } = await supabase!.from('profiles').select('*').not('guide_requested_at', 'is', null).order('guide_requested_at');
  return (data as Profile[]) ?? [];
}
export async function approveGuide(id: string, ok: boolean) {
  const { error } = await supabase!.rpc('approve_guide', { p_id: id, p_ok: ok });
  if (error) throw new Error(error.message);
}

// Price for a guided trip and people per boat (app settings, easy to change).
export async function guidePricing(): Promise<{ price: number; perBoat: number }> {
  if (!supabase) return { price: 700, perBoat: 4 };
  const { data } = await supabase.from('app_settings').select('key, value').in('key', ['guide_trip_price', 'guests_per_boat']);
  const m = Object.fromEntries(((data as { key: string; value: string }[]) ?? []).map((r) => [r.key, r.value]));
  return { price: Number(m.guide_trip_price) || 700, perBoat: Number(m.guests_per_boat) || 4 };
}

// Extra boats: who's on each boat, who's free to take one, and asking one (or a random one).
export type BoatRow = { assignment_id: string; assignee_id: string; name: string; photo_url: string | null; job: string; status: 'pending' | 'accepted' | 'declined'; note: string | null };
export async function bookingBoats(bookingId: string): Promise<BoatRow[]> {
  const { data, error } = await supabase!.rpc('booking_boats', { p_booking: bookingId });
  return error ? [] : ((data as BoatRow[]) ?? []);
}
export async function boatGuideOptions(bookingId: string): Promise<{ id: string; full_name: string; photo_url: string | null; home_town: string | null }[]> {
  const { data, error } = await supabase!.rpc('boat_guide_options', { p_booking: bookingId });
  if (error) throw new Error(error.message);
  return (data as never) ?? [];
}
export async function addBoatGuide(bookingId: string, guideId: string | null) {
  const { data, error } = await supabase!.rpc('add_boat_guide', { p_booking: bookingId, p_guide: guideId });
  if (error) throw new Error(error.message);
  return data as string;
}

// Sponsor ads in Community.
export async function sponsors(all = false): Promise<Sponsor[]> {
  if (!supabase) return [];
  let q = supabase.from('sponsors').select('*').order('sort').order('created_at');
  if (!all) q = q.eq('active', true);
  const { data } = await q;
  return (data as Sponsor[]) ?? [];
}
export async function saveSponsor(s: Partial<Sponsor> & { name: string }) {
  const { id, ...rest } = s;
  const { error } = id ? await supabase!.from('sponsors').update(rest).eq('id', id) : await supabase!.from('sponsors').insert(rest);
  if (error) throw new Error(error.message);
}
export async function removeSponsor(id: string) {
  const { error } = await supabase!.from('sponsors').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
