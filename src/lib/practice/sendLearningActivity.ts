import { Capacitor } from '@capacitor/core';
import { analyticsAllowed } from '../analyticsPreference';
import { supabase } from '../supabaseClient';
import { eligible, platformFor, type Snapshot } from './learnerAnalytics';

export async function sendLearningActivity(value: Omit<Snapshot, 'platform'>) {
  if (import.meta.env.VITE_LEARNER_ANALYTICS !== 'enabled') return;
  if (!supabase || !eligible(import.meta.env.PROD && import.meta.env.MODE === 'production',
    location.origin, navigator.webdriver, navigator.doNotTrack)) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!analyticsAllowed()) return;
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session || !analyticsAllowed()) return;
    try {
      const response = await fetch('/api/learning', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...value, platform: platformFor(location.origin, Capacitor.getPlatform()) }),
        signal: AbortSignal.timeout(5000)
      });
      if (response.status < 500) return;
    } catch { /* One bounded retry, no disk queue. */ }
    if (!attempt) await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
