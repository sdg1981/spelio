import { Component, useSyncExternalStore, type ReactNode } from 'react';
import { analyticsAllowed, subscribeAnalyticsPreference } from '../lib/analyticsPreference';
import { Analytics } from '@vercel/analytics/react';
import { analyticsPath, canMeasureVisit, filterPageView } from '../lib/webAnalytics';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

function currentPath() {
  return window.location.pathname;
}

function PageViews() {
  const allowed = useSyncExternalStore(subscribeAnalyticsPreference, analyticsAllowed);
  // App re-renders on push/replace. Back and forward can keep the same screen.
  const pathname = useSyncExternalStore(subscribe, currentPath);
  if (!allowed) return null;
  const path = analyticsPath(pathname);
  if (!path) return null;
  // An explicit route disables automatic history tracking.
  return <Analytics route={path} path={path} beforeSend={filterPageView} />;
}

// Isolate SDK render and effect failures from the spelling app.
export class WebAnalytics extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render(): ReactNode {
    if (this.state.failed || !import.meta.env.PROD) return null;
    if (!canMeasureVisit(window.location.origin, navigator.doNotTrack, document.referrer)) return null;
    return <PageViews />;
  }
}
