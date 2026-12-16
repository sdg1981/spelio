import { analyticsAllowed, analyticsSignal } from '../analyticsPreference';
import { supabase } from '../supabaseClient';
import type { MobileTypoGraceEvent } from './mobileTypoGrace';
import type { TypoGracePlatform, TypoGracePracticeContext } from './typoGraceAnalyticsModel';

export async function recordMobileTypoGraceEvent({
  eventName,
  platform,
  practiceContext,
  strictMode
}: {
  eventName: MobileTypoGraceEvent;
  platform: TypoGracePlatform;
  practiceContext: TypoGracePracticeContext;
  strictMode: boolean;
}) {
  try {
    if (!supabase || !analyticsAllowed()) return;

    const signal = analyticsSignal();
    // Admin-authenticated browser sessions are excluded from aggregate learning signals.
    const { data, error: authError } = await supabase.auth.getSession();
    if (authError || data.session || signal.aborted || !analyticsAllowed()) return;

    const { error } = await supabase.rpc('increment_mobile_typo_grace_counter', {
      p_event_name: eventName,
      p_platform: platform,
      p_practice_context: practiceContext,
      p_strict_mode: strictMode
    }).abortSignal(signal);
    if (error && !signal.aborted) console.warn('Unable to record aggregate mobile typo-grace outcome.');
  } catch {
    // Aggregate measurement is non-critical and must never interrupt practice.
    console.warn('Unable to record aggregate mobile typo-grace outcome.');
  }
}
