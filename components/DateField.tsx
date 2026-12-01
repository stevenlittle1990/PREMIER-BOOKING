import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { iso, parseIso } from '../lib/format';
import { colors, radius } from '../lib/theme';

// Small drop-down under a field that closes when you tap anywhere else.
function useOutsideClose(open: boolean, close: () => void) {
  const box = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onDown = (e: Event) => {
      const el = box.current as unknown as HTMLElement | null;
      if (el && !el.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, close]);
  return box;
}

const label = { fontSize: 13, fontWeight: '600' as const, color: colors.muted, marginBottom: 4, textTransform: 'uppercase' as const, letterSpacing: 0.5 };
const box = (open: boolean) => ({
  flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, borderWidth: 1, borderColor: open ? colors.water : colors.line,
  borderRadius: radius, paddingHorizontal: 12, backgroundColor: '#fff', minHeight: 46,
});
function Pop({ children, width = 300, right = false }: { children: ReactNode; width?: number; right?: boolean }) {
  return (
    <View style={{ position: 'absolute', top: '100%', ...(right ? { right: 0 } : { left: 0 }), marginTop: 6, width, maxWidth: '100vw' as never, zIndex: 50, backgroundColor: '#fff',
      borderRadius: radius + 4, borderWidth: 1, borderColor: colors.line, padding: 10, boxShadow: '0 10px 30px rgba(12,58,82,0.18)' } as never}>
      {children}
    </View>
  );
}

// Typing: digits only, slashes added for you (12152026 -> 12/15/2026). Month/day alone means the next one coming.
const fmt = (d: string) => (d ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : '');
function mask(text: string) {
  const n = text.replace(/\D/g, '').slice(0, 8);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4)].filter(Boolean).join('/');
}
function parse(text: string, today: string): string | null {
  const m = text.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (!m) return null;
  const mo = Number(m[1]), da = Number(m[2]);
  let yr = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : Number(today.slice(0, 4));
  const make = (y: number) => new Date(y, mo - 1, da);
  let d = make(yr);
  if (d.getMonth() !== mo - 1 || d.getDate() !== da) return null;
  if (!m[3] && iso(d) < today) { yr += 1; d = make(yr); }
  return iso(d);
}

// Date box: type the date, or tap it and pick from a small calendar that drops down underneath.
export function DateField({ label: title, value, onChange, placeholder = 'Any date' }: {
  label: string; value: string; onChange: (d: string) => void; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(fmt(value));
  const [today, setToday] = useState('');
  const [month, setMonth] = useState<Date | null>(null);
  useEffect(() => { const t = iso(new Date()); setToday(t); }, []);
  useEffect(() => { setText(fmt(value)); if (value) setMonth(startOfMonth(parseIso(value))); }, [value]);
  const ref = useOutsideClose(open, () => setOpen(false));
  const shown = month ?? startOfMonth(today ? parseIso(today) : new Date());

  const type = (t: string) => {
    const m = mask(t);
    setText(m);
    setOpen(true);
    const d = today ? parse(m, today) : null;
    if (d && (m.length === 10 || m.length === 5)) { setMonth(startOfMonth(parseIso(d))); if (m.length === 10 && d >= today) onChange(d); }
    if (!m) onChange('');
  };
  const commit = () => {
    const d = today ? parse(text, today) : null;
    if (d && d >= today) onChange(d); else setText(fmt(value));
  };

  return (
    <View ref={ref} style={{ marginBottom: 12, flexGrow: 1, zIndex: open ? 60 : 1 }}>
      <Text style={label}>{title}</Text>
      <View style={box(open)}>
        <TextInput value={text} onChangeText={type} onFocus={() => setOpen(true)} onBlur={commit} onSubmitEditing={() => { commit(); setOpen(false); }}
          placeholder={open ? 'MM/DD/YYYY' : placeholder} placeholderTextColor="#98a3ad" keyboardType="number-pad" inputMode="numeric" maxLength={10}
          accessibilityLabel={`${title}, month day year`}
          style={{ flex: 1, minWidth: 0, fontSize: 16, color: colors.text, paddingVertical: 11, outlineStyle: 'none' } as never} />
        <Pressable onPress={() => setOpen(!open)} hitSlop={8} accessibilityLabel={open ? 'Close calendar' : 'Open calendar'}>
          <Ionicons name="calendar-outline" size={20} color={colors.water} />
        </Pressable>
      </View>
      {open && today ? (
        <Pop>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Pressable onPress={() => setMonth(addMonths(shown, -1))} disabled={shown <= startOfMonth(parseIso(today))} hitSlop={8} accessibilityLabel="Previous month"
              style={{ padding: 6, opacity: shown <= startOfMonth(parseIso(today)) ? 0.3 : 1 }}>
              <Ionicons name="chevron-back" size={20} color={colors.navy} />
            </Pressable>
            <Text style={{ fontWeight: '800', color: colors.navy, fontSize: 15 }}>{shown.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
            <Pressable onPress={() => setMonth(addMonths(shown, 1))} hitSlop={8} accessibilityLabel="Next month" style={{ padding: 6 }}>
              <Ionicons name="chevron-forward" size={20} color={colors.navy} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', color: colors.muted, fontSize: 12, fontWeight: '700' }}>{w}</Text>)}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {cells(shown).map((day, i) => {
              if (!day) return <View key={i} style={{ width: `${100 / 7}%` as never, height: 38 }} />;
              const past = day < today, picked = day === value, isToday = day === today;
              return (
                <Pressable key={day} disabled={past} onPress={() => { onChange(day); setOpen(false); }} accessibilityLabel={day}
                  style={{ width: `${100 / 7}%` as never, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: picked ? colors.navy : 'transparent', borderWidth: isToday && !picked ? 1 : 0, borderColor: colors.water }}>
                    <Text style={{ fontSize: 15, color: picked ? '#fff' : past ? '#c2c7cc' : colors.text, fontWeight: picked ? '800' : '500' }}>{Number(day.slice(8))}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={{ color: colors.water, fontWeight: '700', padding: 6 }} onPress={() => { onChange(''); setText(''); setOpen(false); }}>Clear</Text>
            <Text style={{ color: colors.navy, fontWeight: '700', padding: 6 }} onPress={() => setOpen(false)}>Done</Text>
          </View>
        </Pop>
      ) : null}
    </View>
  );
}

// Guests box: tap it and pick 1 guest, 2 guests, ... from a short list underneath.
export function GuestField({ label: title = 'Guests', value, onChange, max = 16, anyLabel = 'Any' }: {
  label?: string; value: number | null; onChange: (n: number | null) => void; max?: number; anyLabel?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const word = (n: number) => `${n} guest${n === 1 ? '' : 's'}`;
  const options: (number | null)[] = [...(anyLabel ? [null] : []), ...Array.from({ length: max }, (_, i) => i + 1)];
  return (
    <View ref={ref} style={{ marginBottom: 12, flexGrow: 1, zIndex: open ? 60 : 1 }}>
      <Text style={label}>{title}</Text>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityLabel={`${title}: ${value ? word(value) : anyLabel ?? 'pick'}`} style={box(open)}>
        <Text style={{ flex: 1, fontSize: 16, color: value ? colors.text : '#98a3ad', paddingVertical: 11 }} numberOfLines={1}>{value ? word(value) : anyLabel ?? 'Pick'}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.water} />
      </Pressable>
      {open ? (
        <Pop width={170} right>
          <ScrollView style={{ maxHeight: 264 }}>
            {options.map((n) => (
              <Pressable key={String(n)} onPress={() => { onChange(n); setOpen(false); }}
                style={{ paddingVertical: 11, paddingHorizontal: 10, borderRadius: 8, backgroundColor: n === value ? colors.shallows : 'transparent' }}>
                <Text style={{ fontSize: 16, color: colors.navy, fontWeight: n === value ? '800' : '500' }}>{n ? word(n) : anyLabel}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Pop>
      ) : null}
    </View>
  );
}

const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
function cells(first: Date): (string | null)[] {
  const out: (string | null)[] = Array(first.getDay()).fill(null);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= days; d++) out.push(iso(new Date(first.getFullYear(), first.getMonth(), d)));
  while (out.length % 7) out.push(null);
  return out;
}
