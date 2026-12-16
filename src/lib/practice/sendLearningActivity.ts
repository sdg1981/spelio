import { Capacitor } from '@capacitor/core';
import { getApiUrl } from '../nativeOrigin';
import { supabase } from '../supabaseClient';
import { eligible, platformFor, type Snapshot } from './learnerAnalytics';

export const exclusionKey = 'spelio-exclude-learning-analytics';

export async function sendLearningActivity(value: Omit<Snapshot, 'platform'>) {
  if (import.meta.env.VITE_LEARNER_ANALYTICS !== 'enabled') return;
  if (!supabase || !eligible(import.meta.env.PROD && import.meta.env.MODE === 'production',
    location.origin, navigator.webdriver, navigator.doNotTrack)) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session || localStorage.getItem(exclusionKey) === '1') return;
    try {
      const response = await fetch(getApiUrl('/api/learning'), {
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
