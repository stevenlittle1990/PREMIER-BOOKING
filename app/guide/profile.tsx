import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Calendar, type DayMark } from '../../components/Calendar';
import { PhotoPicker } from '../../components/Community';
import { GuideAvatar } from '../../components/Guides';
import { Button, Card, Eyebrow, Field, H1, H2, Notice, P, Page, Row, Seo } from '../../components/ui';
import { myDaysOff, saveMyProfile, setDayOff, uploadPhotos } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { iso, niceDate } from '../../lib/format';
import { colors } from '../../lib/theme';

// A guide edits their own page: photo, about, home town, where they fish, the welcome message customers get when
// the guide accepts, and the days they can't fish.
export default function GuideProfile() {
  const { ready, session, profile, refresh } = useAuth();
  const [f, setF] = useState({ full_name: '', phone: '', bio: '', home_town: '', fishing_waters: '', welcome_message: '' });
  const [photo, setPhoto] = useState<{ blob: Blob; url: string }[]>([]);
  const [off, setOff] = useState<string[]>([]);
  const [today, setToday] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const isGuide = Boolean(profile && profile.team_type === 'guide' && (profile.role === 'partner' || profile.role === 'admin'));

  useEffect(() => setToday(iso(new Date())), []);
  useEffect(() => {
    if (!profile) return;
    setF({ full_name: profile.full_name ?? '', phone: profile.phone ?? '', bio: profile.bio ?? '', home_town: profile.home_town ?? '',
      fishing_waters: profile.fishing_waters ?? '', welcome_message: profile.welcome_message ?? '' });
    myDaysOff(profile.id).then(setOff);
  }, [profile?.id]);

  if (!ready) return <Page><P>Loading…</P></Page>;
  if (!session) return <Page><H1>My guide page</H1><P>Sign in first.</P><Row><Button title="Sign in" href="/sign-in?next=/guide/profile" /></Row></Page>;
  if (!isGuide) {
    return (
      <Page>
        <H1>My guide page</H1>
        {profile?.guide_requested_at ? <Notice>Your guide page is waiting for the office to approve it. You'll get a text when it's ready.</Notice>
          : <P>This account isn't a guide yet. Ask for a guide page from your account.</P>}
        <Row style={{ marginTop: 12 }}><Button title="My account" href="/account" /></Row>
      </Page>
    );
  }

  const set = (k: keyof typeof f) => (t: string) => setF({ ...f, [k]: t });
  const marks: Record<string, DayMark> = Object.fromEntries(off.map((d) => [d, 'blocked' as DayMark]));
  const toggle = async (day: string) => {
    if (day < today) return;
    const isOff = off.includes(day);
    setOff(isOff ? off.filter((d) => d !== day) : [...off, day]);
    try { await setDayOff(profile!.id, day, !isOff); } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); setOff(off); }
  };
  async function save() {
    setMsg(null);
    if (!f.full_name.trim() || !f.phone.trim()) return setMsg({ tone: 'bad', text: 'Add your name and mobile number.' });
    setBusy(true);
    try {
      let photo_url = profile!.photo_url;
      if (photo.length) [photo_url] = await uploadPhotos(`posts/${profile!.id}`, [photo[0].blob]);
      await saveMyProfile({ ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null])), full_name: f.full_name.trim(), photo_url,
        onboarded_at: profile!.onboarded_at ?? new Date().toISOString() });
      setPhoto([]);
      await refresh?.();
      setMsg({ tone: 'good', text: 'Saved. Your page is updated.' });
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
    setBusy(false);
  }
  const upcomingOff = off.filter((d) => d >= today).sort();

  return (
    <Page>
      <Seo title="My guide page" description="Edit your guide page, welcome message and days off." />
      <Eyebrow>Guide</Eyebrow>
      <H1>My guide page</H1>
      <Row gap={8} style={{ marginBottom: 12 }}>
        <Button small title="See my page" href={`/guides/${profile!.id}`} />
        <Button small kind="secondary" title="My customers" href="/guide/customers" />
        <Button small kind="ghost" title="My jobs" href="/guide" />
      </Row>

      <Card style={{ gap: 4 }}>
        <Text style={{ fontWeight: '800', color: colors.navy, marginBottom: 6 }}>Profile picture</Text>
        <Row gap={14} style={{ alignItems: 'center', marginBottom: 10 }}>
          {photo.length ? null : <GuideAvatar guide={profile!} size={72} />}
          <PhotoPicker value={photo} onChange={setPhoto} max={1} />
        </Row>
        <Field label="Name customers see (you or your business)" value={f.full_name} onChangeText={set('full_name')} />
        <Field label="Mobile (sent to customers once you accept)" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} />
        <Field label="Home town" placeholder="Port O'Connor" value={f.home_town} onChangeText={set('home_town')} />
        <Field label="Where you fish" placeholder="Espiritu Santo Bay, San Antonio Bay, the jetties" value={f.fishing_waters} onChangeText={set('fishing_waters')} />
        <Field label="About you" multiline placeholder="Years guiding, what you fish for, your boat, what a day with you is like" value={f.bio} onChangeText={set('bio')} />
        <Field label="Welcome message (sent when you accept a trip)" multiline
          placeholder="Thanks for booking! I'll text you the day before with the time. We meet at… Bring…"
          value={f.welcome_message} onChangeText={set('welcome_message')} />
        <P muted style={{ fontSize: 13, marginBottom: 10 }}>Your phone number is added to the welcome message so customers can call or text you.</P>
        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <Button title="Save my page" onPress={save} busy={busy} />
      </Card>

      <H2>Days I can't fish</H2>
      <P muted>Tap a day to block it. Customers can't request blocked days. Tap again to open it.</P>
      <Card style={{ marginTop: 8 }}>{today ? <Calendar busy={marks} onDayPress={toggle} months={1} today={today} /> : null}</Card>
      {upcomingOff.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {upcomingOff.map((d) => (
            <Pressable key={d} onPress={() => toggle(d)} style={{ borderRadius: 999, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff', paddingVertical: 6, paddingHorizontal: 10 }}>
              <Text style={{ color: colors.text, fontSize: 13 }}>{`${niceDate(d)}  ✕`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Page>
  );
}
