import { thresholds, type Milestone } from '../src/lib/practice/engagement.js';
import { createClient } from '@supabase/supabase-js';
import type { Snapshot } from '../src/lib/practice/learnerAnalytics';

declare const process: { env: Record<string, string | undefined> };
type Request = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Response = { setHeader(key: string, value: string): void; status(code: number): Response; end(): void };

function validId(id: unknown) {
  return typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[48][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);
}

export function validMilestone(input: unknown): input is Milestone {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const v = input as Milestone;
  return Object.keys(v).length === 4 && v.event === 'milestone' && validId(v.id) &&
    (v.measure === 'sessions' || v.measure === 'days') && thresholds[v.measure].includes(v.threshold);
}

export function validSnapshot(input: unknown): input is Snapshot {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const v = input as Snapshot;
  const extended = 'reviewAttempts' in v || 'reviewRecalls' in v;
  if (extended && !(v.kind === 'review' &&
    typeof v.reviewAttempts === 'number' && Number.isInteger(v.reviewAttempts) &&
    typeof v.reviewRecalls === 'number' && Number.isInteger(v.reviewRecalls) &&
    v.reviewRecalls >= 0 && v.reviewRecalls <= v.reviewAttempts && v.reviewAttempts <= v.words)) return false;
  return Object.keys(v).length === (extended ? 9 : 7) &&
    validId(v.id) &&
    ['journey','library','review','custom','shared','support','other'].includes(v.kind) &&
    ['web','ios','android','unknown'].includes(v.platform) &&
    (v.material === null || (v.kind !== 'custom' && typeof v.material === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v.material))) &&
    Number.isInteger(v.total) && v.total >= 1 && v.total <= 11 &&
    Number.isInteger(v.words) && v.words >= 0 && v.words <= v.total &&
    ((v.event === 'start' && v.words === 0) || (v.event === 'progress' && v.words > 0) ||
      (v.event === 'complete' && v.words === v.total));
}

// Short-lived, instance-local abuse control. No request addresses go to Supabase.
const buckets = new Map<string, number>();
let minute = 0;
function allowed(headers: Request['headers']) {
  const now = Math.floor(Date.now() / 60000);
  if (minute !== now) {
    minute = now;
    buckets.clear();
    const expiry: unknown = setTimeout(() => {
      if (minute === now) buckets.clear();
    }, 60000);
    (expiry as { unref?: () => void }).unref?.();
  }
  const key = String(headers['x-vercel-forwarded-for'] ?? headers['x-real-ip'] ?? 'unknown').slice(0, 64);
  const count = buckets.get(key) ?? 0;
  if (count >= 240 || (!count && buckets.size >= 4096)) return false;
  buckets.set(key, count + 1);
  return true;
}

export default async function handler(req: Request, res: Response) {
  const env = process.env;
  const origin = req.headers.origin;
  res.setHeader('Cache-Control', 'no-store');
  if (env.VERCEL_ENV !== 'production' || env.LEARNER_ANALYTICS !== 'enabled' ||
      req.headers.host !== 'spelio.app' || (origin !== 'https://spelio.app' && origin !== 'capacitor://localhost')) {
    return res.status(403).end();
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();
  if (!allowed(req.headers)) return res.status(429).end();
  const v = req.body;
  if (Number(req.headers['content-length']) > 512 || req.headers['content-type'] !== 'application/json') return res.status(400).end();
  if (validMilestone(v)) {
    if (origin !== 'https://spelio.app' || env.ENGAGEMENT_MILESTONES !== 'enabled') return res.status(403).end();
  } else if (!validSnapshot(v) || (origin === 'https://spelio.app' && v.platform !== 'web')) {
    return res.status(400).end();
  }
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return res.status(503).end();
  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    if (v.event === 'milestone') {
      const { error } = await db.rpc('record_engagement_milestone', {
        p_id: v.id, p_measure: v.measure, p_threshold: v.threshold
      });
      return res.status(error ? 503 : 204).end();
    }
    const args = {
      p_id: v.id, p_event: v.event, p_platform: v.platform,
      p_material: v.material, p_words: v.words, p_total: v.total
    };
    const { error } = v.reviewAttempts === undefined
      ? await db.rpc('record_learning', { ...args, p_kind: v.kind })
      : await db.rpc('record_review_learning', {
        ...args, p_attempts: v.reviewAttempts, p_recalls: v.reviewRecalls
      });
    return res.status(error ? 503 : 204).end();
  } catch {
    return res.status(503).end();
  }
}
