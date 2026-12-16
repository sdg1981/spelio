// Keep the original session opt-out key so existing objections cover all analytics.
const key = 'spelio-exclude-learning-analytics';
const change = 'spelio-analytics-preference-change';
let blockedInMemory = false;

// Work from before an objection must stay cancelled even after a later opt-in.
let pending: AbortController | undefined;
export function analyticsSignal() {
  if (!pending || pending.signal.aborted) pending = new AbortController();
  if (!analyticsAllowed()) pending.abort();
  return pending.signal;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === key && event.newValue === '1') pending?.abort();
  });
  window.addEventListener('pageshow', () => {
    if (!analyticsAllowed()) pending?.abort();
  });
}

export function analyticsExcluded() {
  try {
    return blockedInMemory || window.localStorage.getItem(key) === '1';
  } catch {
    return true;
  }
}

export function analyticsAllowed() {
  return !analyticsExcluded() && navigator.doNotTrack !== '1';
}

export function setAnalyticsExcluded(excluded: boolean) {
  let saved = false;
  try {
    if (excluded) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
    saved = (window.localStorage.getItem(key) === '1') === excluded;
  } catch {
    // If storage is blocked or full, still honour the objection for this page.
  }
  blockedInMemory = !saved;
  if (excluded || !saved) pending?.abort();
  window.dispatchEvent(new Event(change));
  return saved;
}

export function subscribeAnalyticsPreference(refresh: () => void) {
  // Storage events only reach other tabs. Recheck restored pages as well.
  const events = [change, 'storage', 'pageshow'];
  for (const event of events) window.addEventListener(event, refresh);
  return () => {
    for (const event of events) window.removeEventListener(event, refresh);
  };
}
