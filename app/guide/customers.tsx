import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Text, TextInput, View } from 'react-native';
import { Button, Card, Eyebrow, Field, H1, H2, Notice, OptIn, P, Page, Row, Seo } from '../../components/ui';
import { myGuideCustomers, removeAddedCustomer, saveGuideCustomer, sendGuideMessage, type GuideCustomer } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { niceDate } from '../../lib/format';
import { colors } from '../../lib/theme';

const SOURCE: Record<string, string> = { added: 'Added by you', booked: 'Booked you', favorite: 'Picked you as their guide' };

// A guide's own customers: people they added, people who booked them, people who picked them as their guide.
// Only this guide sees this list. Admins see everyone in the main customer list.
export default function GuideCustomers() {
  const { ready, session, profile } = useAuth();
  const isGuide = Boolean(profile && profile.team_type === 'guide' && (profile.role === 'partner' || profile.role === 'admin'));
  const [rows, setRows] = useState<GuideCustomer[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<GuideCustomer | 'new' | null>(null);
  const [messaging, setMessaging] = useState(false);
  const load = useCallback(() => { myGuideCustomers().then(setRows).catch((e) => setErr((e as Error).message)); }, []);
  useEffect(() => { if (isGuide) load(); }, [isGuide, load]);
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (rows ?? []).filter((c) => !n || [c.name, c.phone, c.email].some((x) => (x || '').toLowerCase().includes(n)));
  }, [rows, q]);

  if (!ready) return <Page><P>Loading…</P></Page>;
  if (!session || !isGuide) return <Page><H1>My customers</H1><P>This page is for guides on the app.</P><Row style={{ marginTop: 10 }}><Button title="Sign in" href="/sign-in?next=/guide/customers" /></Row></Page>;

  const texts = (rows ?? []).filter((c) => c.marketing_sms && c.phone).length;
  const emails = (rows ?? []).filter((c) => c.marketing_email && c.email).length;
  return (
    <Page>
      <Seo title="My customers" description="Your own customer list." />
      <Eyebrow>Guide</Eyebrow>
      <H1>My customers</H1>
      <P muted>Only you see this list. Customers you add here also go on the lodge's main list.</P>
      <Row gap={8} style={{ marginTop: 10 }}>
        <Button title="Add customer" onPress={() => { setEditing('new'); setMessaging(false); }} />
        <Button title="Message all" kind="secondary" onPress={() => { setMessaging(true); setEditing(null); }} />
      </Row>

      {editing ? <CustomerForm c={editing === 'new' ? null : editing} onDone={() => { setEditing(null); load(); }} /> : null}
      {messaging ? <MessageAll count={rows?.length ?? 0} texts={texts} emails={emails} onClose={() => setMessaging(false)} /> : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, marginTop: 14 }}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search name, phone or email" placeholderTextColor="#98a3ad"
          style={{ flex: 1, height: 44, fontSize: 16, color: colors.text, outlineStyle: 'none' } as never} />
      </View>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Text style={{ color: colors.muted, marginTop: 10 }}>{rows ? `${rows.length} customer${rows.length === 1 ? '' : 's'}` : 'Loading…'}</Text>
      <View style={{ gap: 8, marginTop: 8 }}>
        {shown.map((c) => (
          <Card key={c.key} style={{ gap: 4 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: colors.navy, flexShrink: 1 }}>{c.name || 'Customer'}</Text>
              {c.contact_id ? <Text onPress={() => setEditing(c)} style={{ color: colors.water, fontWeight: '700', padding: 4 }}>Edit</Text> : null}
            </Row>
            <Text style={{ color: colors.muted, fontSize: 13 }}>
              {[...c.source.split(',').map((s) => SOURCE[s] ?? s), c.last_trip ? `Last trip ${niceDate(c.last_trip)}` : null].filter(Boolean).join(' · ')}
            </Text>
            {c.notes ? <P muted style={{ fontSize: 14 }}>{c.notes}</P> : null}
            <Row gap={16}>
              {c.phone ? <Text style={link} onPress={() => Linking.openURL(`tel:${c.phone}`)}>Call</Text> : null}
              {c.phone ? <Text style={link} onPress={() => Linking.openURL(`sms:${c.phone}`)}>Text</Text> : null}
              {c.email ? <Text style={link} onPress={() => Linking.openURL(`mailto:${c.email}`)}>Email</Text> : null}
              <Text style={{ color: colors.muted, fontSize: 12 }}>{[c.marketing_sms ? 'Texts OK' : null, c.marketing_email ? 'Emails OK' : null].filter(Boolean).join(' · ') || 'No specials'}</Text>
            </Row>
          </Card>
        ))}
        {rows && !rows.length ? <P muted>No customers yet. Add the people who fish with you, and anyone who books you on the app shows up here.</P> : null}
      </View>
    </Page>
  );
}

function CustomerForm({ c, onDone }: { c: GuideCustomer | null; onDone: () => void }) {
  const [f, setF] = useState({ name: c?.name ?? '', phone: c?.phone ?? '', email: c?.email ?? '', notes: c?.notes ?? '', marketing_sms: c?.marketing_sms ?? false, marketing_email: c?.marketing_email ?? false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setErr('');
    if (!f.name.trim()) return setErr('Add their name.');
    if (!f.phone.trim() && !f.email.trim()) return setErr('Add a phone number or an email.');
    setBusy(true);
    try { await saveGuideCustomer({ id: c?.contact_id ?? undefined, ...f }); onDone(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const remove = async () => {
    if (!c?.contact_id) return;
    setBusy(true);
    try { await removeAddedCustomer(c.contact_id); onDone(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <Card style={{ marginTop: 12, borderColor: colors.water }}>
      <H2 style={{ marginTop: 0 }}>{c ? 'Edit customer' : 'Add a customer'}</H2>
      <Field label="Name" value={f.name} onChangeText={(t) => setF({ ...f, name: t })} />
      <Field label="Mobile" keyboardType="phone-pad" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} />
      <Field label="Email (optional)" autoCapitalize="none" keyboardType="email-address" value={f.email} onChangeText={(t) => setF({ ...f, email: t })} />
      <Field label="Notes (optional)" multiline value={f.notes} onChangeText={(t) => setF({ ...f, notes: t })} />
      <OptIn label="They said I can text them specials and open dates" value={f.marketing_sms} onChange={(v) => setF({ ...f, marketing_sms: v })} />
      <OptIn label="They said I can email them specials" value={f.marketing_email} onChange={(v) => setF({ ...f, marketing_email: v })} />
      <P muted style={{ fontSize: 13, marginBottom: 8 }}>Only check these if they told you yes. They can reply STOP any time.</P>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row gap={8}>
        <Button title="Save" onPress={save} busy={busy} />
        <Button title="Cancel" kind="ghost" onPress={onDone} />
        {c?.contact_id ? <Button title="Remove" kind="danger" onPress={remove} /> : null}
      </Row>
    </Card>
  );
}

function MessageAll({ count, texts, emails, onClose }: { count: number; texts: number; emails: number; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [text, setText] = useState(true);
  const [email, setEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const n = await sendGuideMessage({ title, body, text, email });
      setMsg({ tone: 'good', text: `Sent to ${n} customer${n === 1 ? '' : 's'}.` });
      setTitle(''); setBody('');
    } catch (e) { setMsg({ tone: 'bad', text: (e as Error).message }); }
    setBusy(false);
  };
  return (
    <Card style={{ marginTop: 12, borderColor: colors.water }}>
      <H2 style={{ marginTop: 0 }}>Message all my customers</H2>
      <P muted style={{ fontSize: 14, marginBottom: 8 }}>{`${count} on your list. In the app for everyone with an account; by text to the ${texts} and email to the ${emails} who said yes.`}</P>
      <Field label="Title" placeholder="Open dates this weekend" value={title} onChangeText={setTitle} maxLength={120} />
      <Field label="Message" multiline placeholder="Trout are on fire on the shorelines. I have Saturday open…" value={body} onChangeText={setBody} maxLength={1200} />
      <OptIn label={`Also text it (${texts} said yes)`} value={text} onChange={setText} />
      <OptIn label={`Also email it (${emails} said yes)`} value={email} onChange={setEmail} />
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <Row gap={8}>
        <Button title="Send" onPress={send} busy={busy} disabled={!title.trim() || !body.trim()} />
        <Button title="Close" kind="ghost" onPress={onClose} />
      </Row>
      <View style={{ height: 6 }} />
      <P muted style={{ fontSize: 13 }}>Up to 3 messages a day. Your name is added at the end.</P>
    </Card>
  );
}

const link = { color: colors.water, fontWeight: '700' as const, paddingVertical: 4 };
