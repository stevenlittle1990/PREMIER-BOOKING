import Ionicons from '@expo/vector-icons/Ionicons';
import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { colors, radius } from '../lib/theme';
import type { Area, BaySystem, Listing } from '../lib/types';
import { MapEmbed } from './MapEmbed';

// One big map for the admin: every house and trip on it, zoom and pan, street map or satellite,
// and a search box that finds house names, addresses, trips, bays and any town or address.
// Leaflet is served from /vendor/leaflet (no API key). Street tiles: OpenStreetMap. Satellite: Esri World Imagery.
// Place search: OpenStreetMap's Nominatim, only when someone types a search, plus a one-time lookup of each pin (cached on the device).

type LeafletNS = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Pin = { key: string; kind: 'house' | 'trip' | 'bay'; title: string; sub: string; lat: number; lng: number; href?: string; words: string };
type Hit = { key: string; icon: string; title: string; sub: string; lat?: number; lng?: number; pin?: string; bounds?: [[number, number], [number, number]] };

const POC: [number, number] = [28.4466, -96.4058];
const CACHE = 'pb-geo-v1';

function loadLeaflet(): Promise<LeafletNS> {
  const w = window as unknown as { L?: LeafletNS; __leaflet?: Promise<LeafletNS> };
  if (w.L) return Promise.resolve(w.L);
  w.__leaflet ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = '/vendor/leaflet/leaflet.js';
    js.onload = () => resolve(w.L);
    js.onerror = () => reject(new Error('Map could not load'));
    document.head.appendChild(js);
  });
  return w.__leaflet;
}

const readCache = (): Record<string, [number, number] | null> => { try { return JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch { return {}; } };
const writeCache = (c: Record<string, [number, number] | null>) => { try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch { /* private mode */ } };

let lastCall = 0;
async function nominatim(q: string, limit = 1) {
  const wait = Math.max(0, lastCall + 1100 - Date.now()); // Nominatim asks for at most one request a second.
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&countrycodes=us&viewbox=-98.5,29.6,-95.0,27.4&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];
  return (await res.json()) as { display_name: string; lat: string; lon: string; boundingbox?: string[]; name?: string; type?: string }[];
}

async function geocode(q: string): Promise<[number, number] | null> {
  const cache = readCache();
  if (q in cache) return cache[q];
  const r = (await nominatim(q).catch(() => []))[0];
  const hit: [number, number] | null = r ? [Number(r.lat), Number(r.lon)] : null;
  writeCache({ ...readCache(), [q]: hit });
  return hit;
}

export function BigMap({ listings, areas, bays }: { listings: Listing[]; areas: Area[]; bays: BaySystem[] }) {
  if (Platform.OS !== 'web') {
    const lodge = listings.find((l) => l.address);
    return <MapEmbed address={lodge?.address || "Port O'Connor, TX"} />;
  }
  return <WebMap listings={listings} areas={areas} bays={bays} />;
}

function WebMap({ listings, areas, bays }: { listings: Listing[]; areas: Area[]; bays: BaySystem[] }) {
  const box = useRef<HTMLDivElement | null>(null);
  const map = useRef<LeafletNS>(null);
  const markers = useRef<Record<string, LeafletNS>>({});
  const [pins, setPins] = useState<Pin[]>([]);
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');

  // Make the map once.
  useEffect(() => {
    let gone = false;
    loadLeaflet().then((L) => {
      if (gone || !box.current || map.current) return;
      const m = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(POC, 11);
      const street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' });
      const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' });
      sat.addTo(m);
      L.control.layers({ Satellite: sat, Map: street }, {}, { position: 'bottomright' }).addTo(m);
      L.control.scale({ imperial: true, metric: false }).addTo(m);
      map.current = m;
      setTimeout(() => m.invalidateSize(), 200);
    }).catch((e) => setErr((e as Error).message));
    return () => { gone = true; map.current?.remove(); map.current = null; };
  }, []);

  // Find where every house and trip goes (houses by address, trips by their bay).
  useEffect(() => {
    let gone = false;
    (async () => {
      const out: Pin[] = [];
      const push = (p: Pin) => { if (!gone) { out.push(p); setPins([...out]); } };
      for (const l of listings.filter((x) => x.kind === 'stay' && x.address)) {
        const at = await geocode(l.address!) ?? await geocode(l.address!.replace(/^\d+\s+/, ''));
        if (at) push({ key: l.id, kind: 'house', title: l.title, sub: `${l.address}${l.published ? '' : ' · hidden'}`, lat: at[0], lng: at[1], href: `/host/listing/${l.id}`, words: `${l.title} ${l.address} house lodging` });
      }
      for (const b of bays) {
        const trips = listings.filter((l) => l.kind === 'trip' && l.bay_system_id === b.id);
        const area = areas.find((a) => a.id === b.area_id);
        const at = await geocode(`${b.name.replace('Jetties and Gulf', "Matagorda Ship Channel")}, Texas`);
        if (at) push({ key: `bay-${b.id}`, kind: trips.length ? 'trip' : 'bay', title: b.name, sub: trips.length ? trips.map((t) => t.title).join(', ') : (area?.name ?? 'Bay system'), lat: at[0], lng: at[1], words: `${b.name} ${trips.map((t) => t.title).join(' ')} ${area?.name ?? ''} bay` });
      }
    })();
    return () => { gone = true; };
  }, [listings, bays, areas]);

  // Draw the pins.
  useEffect(() => {
    const L = (window as unknown as { L?: LeafletNS }).L;
    const m = map.current;
    if (!L || !m) return;
    for (const k of Object.keys(markers.current)) { markers.current[k].remove(); delete markers.current[k]; }
    for (const p of pins) {
      const color = p.kind === 'house' ? colors.navy : p.kind === 'trip' ? '#1b7896' : '#5d7a8c';
      const glyph = p.kind === 'house' ? '⌂' : '⚓';
      const icon = L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30],
        html: `<div style="width:34px;height:34px;border-radius:17px 17px 17px 0;transform:rotate(-45deg);background:${color};border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center"><span style="transform:rotate(45deg);color:#fff;font-size:17px;line-height:1">${glyph}</span></div>` });
      const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
      const gmaps = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
      const html = `<div style="font:14px system-ui;min-width:180px"><b style="color:${colors.navy};font-size:15px">${esc(p.title)}</b><div style="color:#5b6b75;margin:4px 0 8px">${esc(p.sub)}</div>`
        + `${p.href ? `<a href="${p.href}" style="color:${colors.water};font-weight:700;margin-right:12px">Edit</a>` : ''}<a href="${gmaps}" target="_blank" rel="noopener" style="color:${colors.water};font-weight:700">Directions</a></div>`;
      markers.current[p.key] = L.marker([p.lat, p.lng], { icon, title: p.title }).bindPopup(html).addTo(m);
    }
    const pts = pins.map((p) => [p.lat, p.lng]);
    if (pts.length > 1) m.fitBounds(pts, { padding: [40, 40], maxZoom: 12 });
  }, [pins]);

  const local: Hit[] = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return pins.map((p) => ({ key: p.key, icon: p.kind === 'house' ? 'home' : 'boat', title: p.title, sub: p.sub, pin: p.key, lat: p.lat, lng: p.lng }));
    return pins.filter((p) => p.words.toLowerCase().includes(t)).map((p) => ({ key: p.key, icon: p.kind === 'house' ? 'home' : 'boat', title: p.title, sub: p.sub, pin: p.key, lat: p.lat, lng: p.lng }));
  }, [q, pins]);

  async function searchPlaces() {
    const t = q.trim();
    if (t.length < 3) return;
    setSearching(true); setOpen(true);
    const rows = await nominatim(t, 6).catch(() => []);
    setPlaces(rows.map((r, i) => ({
      key: `n${i}`, icon: 'location', title: r.name || r.display_name.split(',')[0], sub: r.display_name.split(',').slice(1, 4).join(',').trim(),
      lat: Number(r.lat), lng: Number(r.lon),
      bounds: r.boundingbox ? [[Number(r.boundingbox[0]), Number(r.boundingbox[2])], [Number(r.boundingbox[1]), Number(r.boundingbox[3])]] : undefined,
    })));
    setSearching(false);
  }

  function goTo(h: Hit) {
    const m = map.current;
    setOpen(false);
    if (!m || h.lat == null || h.lng == null) return;
    if (h.bounds && !h.pin) m.flyToBounds(h.bounds, { maxZoom: 17, duration: 1.2 });
    else m.flyTo([h.lat, h.lng], h.pin ? 16 : 15, { duration: 1.2 });
    if (h.pin) setTimeout(() => markers.current[h.pin!]?.openPopup(), 1300);
  }

  const hits = [...local, ...places];
  return (
    <View style={{ gap: 8 }}>
      <View style={{ zIndex: 1000 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: open ? colors.water : colors.line, borderRadius: radius + 6, paddingHorizontal: 12 }}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput value={q} onChangeText={(t) => { setQ(t); setPlaces([]); setOpen(true); }} onFocus={() => setOpen(true)} onSubmitEditing={searchPlaces}
            placeholder="Search towns, addresses, houses, trips, bays" placeholderTextColor="#98a3ad" returnKeyType="search"
            style={{ flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 12, color: colors.text, outlineStyle: 'none' } as never} />
          {q ? <Pressable onPress={() => { setQ(''); setPlaces([]); }} hitSlop={8}><Ionicons name="close-circle" size={18} color={colors.muted} /></Pressable> : null}
        </View>
        {open ? (
          <View style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 6, backgroundColor: '#fff', borderRadius: radius + 4, borderWidth: 1, borderColor: colors.line, maxHeight: 340, overflow: 'scroll', boxShadow: '0 10px 30px rgba(12,58,82,0.18)' } as never}>
            {hits.map((h) => (
              <Pressable key={h.key} onPress={() => goTo(h)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                <Ionicons name={h.icon as never} size={18} color={h.pin ? colors.navy : colors.water} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }} numberOfLines={1}>{h.title}</Text>
                  {h.sub ? <Text style={{ color: colors.muted, fontSize: 13 }} numberOfLines={1}>{h.sub}</Text> : null}
                </View>
              </Pressable>
            ))}
            {q.trim().length >= 3 && !places.length ? (
              <Pressable onPress={searchPlaces} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 12 }}>
                <Ionicons name="globe-outline" size={18} color={colors.water} />
                <Text style={{ color: colors.water, fontWeight: '700' }}>{searching ? 'Searching…' : `Search the map for "${q.trim()}"`}</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setOpen(false)} style={{ paddingVertical: 10, alignItems: 'center' }}><Text style={{ color: colors.muted, fontWeight: '700' }}>Close</Text></Pressable>
          </View>
        ) : null}
      </View>
      {err ? <Text style={{ color: colors.bad }}>{err}</Text> : null}
      <View style={{ height: '70vh', minHeight: 420, borderRadius: radius + 4, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, backgroundColor: '#cfe3e8' } as never}>
        {createElement('div', { ref: box, style: { width: '100%', height: '100%' } })}
      </View>
      <Text style={{ color: colors.muted, fontSize: 13 }}>Pinch or scroll to zoom, drag to move. Switch between Satellite and Map at the bottom right. Tap a pin for Edit and Directions.</Text>
      <Text style={{ color: colors.water, fontWeight: '700', fontSize: 13 }} onPress={() => Linking.openURL('https://earth.google.com/web/@28.4466,-96.4058,0a,20000d,35y,0h,0t,0r')}>Open Port O'Connor in Google Earth</Text>
    </View>
  );
}
