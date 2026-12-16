import { claimMilestones, type Milestone } from './engagement';
import { Capacitor } from '@capacitor/core';
import { analyticsAllowed, analyticsSignal } from '../analyticsPreference';
import { supabase } from '../supabaseClient';
import { eligible, platformFor, type Snapshot } from './learnerAnalytics';

async function canSend() {
  if (import.meta.env.VITE_LEARNER_ANALYTICS !== 'enabled') return false;
  if (!supabase || !eligible(import.meta.env.PROD && import.meta.env.MODE === 'production',
    location.origin, navigator.webdriver, navigator.doNotTrack) || !analyticsAllowed()) return false;
  const { data, error } = await supabase.auth.getSession();
  return !error && !data.session && analyticsAllowed();
}

export async function measureEngagement(completedAt: number) {
  if (import.meta.env.VITE_ENGAGEMENT_MILESTONES !== 'enabled') return;
  const signal = analyticsSignal();
  if (signal.aborted || !await canSend()) return;
  const hits = await claimMilestones(completedAt, () => !signal.aborted && analyticsAllowed());
  if (signal.aborted) return;
  // Independent requests, never attach a session ID or group different milestones.
  await Promise.all(hits.map(send));
}

export async function sendLearningActivity(value: Omit<Snapshot, 'platform'>) {
  await send({ ...value, platform: platformFor(location.origin, Capacitor.getPlatform()) });
}

async function send(value: Snapshot | Milestone) {
  const signal = analyticsSignal();
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted || !await canSend()) return;
    if (signal.aborted || !analyticsAllowed()) return;
    try {
      const response = await fetch('/api/learning', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
        signal: AbortSignal.any?.([signal, AbortSignal.timeout(5000)]) ?? signal
      });
      if (response.status < 500) return;
    } catch { /* One bounded retry, no disk queue. */ }
    if (signal.aborted) return;
    if (!attempt) await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
