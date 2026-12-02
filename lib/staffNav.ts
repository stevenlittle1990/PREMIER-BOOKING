import type Ionicons from '@expo/vector-icons/Ionicons';
import type { Profile } from './types';

// The staff view's own toolbars: the row of buttons at the top and the bottom tabs.
// Customers (and staff in the customer view) get the normal Explore / Plan / Community / My trips instead.
export type StaffLink = { key: string; label: string; href: string; icon: keyof typeof Ionicons.glyphMap; bottom?: boolean };

const host = (tab: string) => `/host?tab=${tab}`;

export function staffLinks(p: Profile | null): StaffLink[] {
  if (p?.role === 'admin') return [
    { key: 'overview', label: 'Overview', href: host('overview'), icon: 'grid-outline', bottom: true },
    { key: 'approvals', label: 'Approvals', href: host('approvals'), icon: 'checkmark-done-outline', bottom: true },
    { key: 'bookings', label: 'Bookings', href: host('bookings'), icon: 'clipboard-outline', bottom: true },
    { key: 'calendar', label: 'Calendar', href: host('calendar'), icon: 'calendar-outline', bottom: true },
    { key: 'customers', label: 'Customer list', href: host('customers'), icon: 'people-outline', bottom: true },
    { key: 'houses', label: 'Houses', href: host('houses'), icon: 'home-outline' },
    { key: 'trips', label: 'Fishing guides', href: host('trips'), icon: 'boat-outline' },
    { key: 'team', label: 'Team', href: host('team'), icon: 'person-add-outline' },
    { key: 'map', label: 'Map', href: host('map'), icon: 'map-outline' },
    { key: 'waivers', label: 'Waivers', href: host('waivers'), icon: 'document-text-outline' },
    { key: 'community', label: 'Community', href: '/community', icon: 'images-outline' },
    { key: 'guide', label: 'Guide view', href: '/guide', icon: 'fish-outline' },
    { key: 'areas', label: 'Areas', href: host('areas'), icon: 'location-outline' },
    { key: 'settings', label: 'Settings', href: host('settings'), icon: 'settings-outline' },
  ];
  if (p?.team_type === 'house_owner') return [
    { key: 'overview', label: 'Overview', href: host('overview'), icon: 'grid-outline', bottom: true },
    { key: 'bookings', label: 'Bookings', href: host('bookings'), icon: 'clipboard-outline', bottom: true },
    { key: 'calendar', label: 'Calendar', href: host('calendar'), icon: 'calendar-outline', bottom: true },
    { key: 'listings', label: 'My houses', href: host('listings'), icon: 'home-outline', bottom: true },
  ];
  return [
    { key: 'guide', label: 'My jobs', href: '/guide', icon: 'boat-outline', bottom: true },
    { key: 'community', label: 'Community', href: '/community', icon: 'images-outline', bottom: true },
    { key: 'paperwork', label: 'Paperwork', href: '/guide/onboarding', icon: 'document-text-outline', bottom: true },
  ];
}

// Which staff button is lit for this page.
export function activeStaffKey(path: string, tab: string | undefined) {
  if (path.startsWith('/host/listing')) return 'houses';
  if (path.startsWith('/host')) return tab || 'overview';
  if (path.startsWith('/guide/onboarding')) return 'paperwork';
  if (path.startsWith('/guide')) return 'guide';
  if (path.startsWith('/community') || path.startsWith('/post/')) return 'community';
  return '';
}

export const staffViewName = (p: Profile | null) => (p?.role === 'admin' ? 'Admin' : p?.team_type === 'house_owner' ? 'My houses' : 'My jobs');
