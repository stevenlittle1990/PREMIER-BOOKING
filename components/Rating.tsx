import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { ratings } from '../lib/api';
import { colors } from '../lib/theme';
import type { Rating } from '../lib/types';

export const GOLD = '#e0a526';

// Live star average for one house or trip (null until loaded or with no approved reviews).
export function useRating(listingId: string) {
  const [r, setR] = useState<Rating | null>(null);
  useEffect(() => { let on = true; ratings().then((all) => on && setR(all[listingId] ?? null)); return () => { on = false; }; }, [listingId]);
  return r;
}

// "★ 4.8 (12)" like Google shows next to a place. Says "New" when nothing's been reviewed yet.
export function RatingBadge({ listingId, size = 14, showNew = false }: { listingId: string; size?: number; showNew?: boolean }) {
  const r = useRating(listingId);
  if (!r) return showNew ? <Text style={{ fontSize: size, color: colors.muted, fontWeight: '700' }}>No reviews yet</Text> : null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={`Rated ${r.avg} out of 5 from ${r.count} reviews`}>
      <Ionicons name="star" size={size} color={GOLD} />
      <Text style={{ fontSize: size, fontWeight: '800', color: colors.text }}>{r.avg.toFixed(1)}</Text>
      <Text style={{ fontSize: size, color: colors.muted }}>{`(${r.count})`}</Text>
    </View>
  );
}
