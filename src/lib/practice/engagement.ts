import { analyticsId } from './analyticsId.js';
export const thresholds = {
  sessions: [1, 2, 5, 10, 20, 50],
  days: [1, 2, 5, 10]
};
export type Measure = keyof typeof thresholds;
export type Milestone = { event: 'milestone'; id: string; measure: Measure; threshold: number };

const key = 'spelio-engagement-v1';
type Progress = { sessions: number; days: string[] | 'done' };

// Independent baseline: historical progress also contains unmeasured sessions.
// Write the new high-water marks before releasing the cross-tab lock or sending.
function advanceEngagement(storage: Storage, completedAt: number): Milestone[] {
  const raw = storage.getItem(key);
  const state: Progress = raw === null ? { sessions: 0, days: [] } : JSON.parse(raw);
  const hits: Milestone[] = [];
  function crossing(measure: Measure, threshold: number) {
    if (thresholds[measure].includes(threshold)) {
      hits.push({ event: 'milestone', id: analyticsId(), measure, threshold });
    }
  }
  if (state.sessions < Math.max(...thresholds.sessions)) {
    state.sessions++;
    crossing('sessions', state.sessions);
  }
  const day = new Date(completedAt).toISOString().slice(0, 10);
  if (state.days !== 'done' && !state.days.includes(day)) {
    state.days.push(day);
    crossing('days', state.days.length);
    if (state.days.length === Math.max(...thresholds.days)) state.days = 'done';
  }
  const next = JSON.stringify(state);
  if (raw !== next) storage.setItem(key, next);
  return hits;
}

export async function claimMilestones(completedAt: number, allowed: () => boolean) {
  // Skip unsupported browsers instead of racing a read/modify/write across tabs.
  if (!navigator.locks) return [];
  return navigator.locks.request(key, () => allowed() ? advanceEngagement(window.localStorage, completedAt) : []);
}
