import { analyticsAllowed } from './analyticsPreference';
import type { BeforeSend } from '@vercel/analytics/react';
import { getSpellingBasicsTopicSlugFromPath } from '../content/spellingBasics';
import { SPELIO_PUBLIC_ORIGIN } from './nativeOrigin';

const pages = new Set([
  '/', '/cy', '/how-spelio-works', '/feedback', '/privacy', '/about', '/install',
  '/word-lists', '/spelling-basics', '/practice', '/custom-list/new'
]);

// Only approved public paths can reach the SDK, including for incoming shared links.
export function analyticsPath(pathname: string) {
  if (pages.has(pathname)) return pathname;
  if (/^\/list\/[^/]+\/?$/.test(pathname)) return '/list/[slug]';
  const topic = getSpellingBasicsTopicSlugFromPath(pathname);
  if (topic) return `/spelling-basics/${topic}`;
  if (/^\/custom\/[^/]+\/?$/.test(pathname)) return '/custom/[id]';
  if (/^\/custom-list\/[^/]+\/share\/?$/.test(pathname)) return '/custom-list/[id]/share';
  return null;
}

export function canMeasureVisit(origin: string, doNotTrack: string | null, referrer: string) {
  if (origin !== SPELIO_PUBLIC_ORIGIN || doNotTrack === '1') return false;
  // The SDK reads document.referrer separately. Skip detailed incoming URLs.
  if (!referrer) return true;
  try {
    const url = new URL(referrer);
    return referrer === url.origin + '/' && /^https?:$/.test(url.protocol);
  } catch {
    return false;
  }
}

export const filterPageView: BeforeSend = event => {
  // The SDK may still be loaded or have a queued view after opt-out.
  if (!analyticsAllowed() || event.type !== 'pageview') return null;
  try {
    const url = new URL(event.url, SPELIO_PUBLIC_ORIGIN);
    const path = analyticsPath(url.pathname);
    if (!path || url.origin !== SPELIO_PUBLIC_ORIGIN) return null;
    return { type: 'pageview', url: SPELIO_PUBLIC_ORIGIN + path };
  } catch {
    return null;
  }
};
