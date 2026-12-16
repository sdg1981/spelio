import assert from 'node:assert/strict';
import { build } from 'vite';

// Exercise the shipped modules with production build conditions in memory.
// Replace the database client and network. Never read a project's .env files.
const result = await build({
  configFile: false, envFile: false, logLevel: 'error',
  define: { 'import.meta.env.VITE_ENGAGEMENT_MILESTONES': JSON.stringify('enabled'),
    'import.meta.env.VITE_LEARNER_ANALYTICS': JSON.stringify('enabled') },
  plugins: [{
    name: 'analytics-test', enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/test-entry')) return '\0test-entry';
      if (id === '../supabaseClient') return '\0' + id;
    },
    load(id) {
      if (id === '\0../supabaseClient') return 'export const supabase = globalThis.fakeClient';
      if (id === '\0test-entry') return [
        'analyticsPreference', 'webAnalytics', 'practice/learnerAnalytics', 'practice/sendLearningActivity',
        'practice/typoGraceAnalytics', 'practice/inputFlow', 'practice/mobileTypoGrace',
        'practice/storage'
      ].map(path => 'export * from "/src/lib/' + path + '.ts"').join(';');
    }
  }],
  build: { write: false, lib: { entry: 'test-entry', formats: ['es'] } }
});
const code = result[0].output[0].code;
const key = 'spelio-exclude-learning-analytics';
const values = new Map([[key, '1'], ['spelio-storage-v1', 'progress'], ['spelio-custom-list-client-id', 'security']]);
const storage = {
  getItem: k => values.get(k) ?? null,
  setItem: (k, value) => values.set(k, value),
  removeItem: k => values.delete(k)
};
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
globalThis.location = { origin: 'https://spelio.app' };
Object.defineProperty(globalThis, 'navigator', { value: { webdriver: false, doNotTrack: null } });
const calls = [];
globalThis.fakeClient = {
  auth: { getSession: async () => ({ data: { session: null } }) },
  rpc: name => ({ abortSignal: async signal => { if (!signal.aborted) calls.push(name); return {}; } })
};
globalThis.fetch = async url => { calls.push(url); return { status: 204 }; };
const api = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const send = () => Promise.all([
  api.sendLearningActivity({ event: 'progress', kind: 'review', words: 1, reviewAttempts: 1, reviewRecalls: 1 }),
  api.recordMobileTypoGraceEvent({ eventName: 'mobile_adjacent_typo_detected', platform: 'android' })
]);
const view = () => api.filterPageView({ type: 'pageview', url: 'https://spelio.app/practice' });
async function expectBlocked() {
  assert.equal(api.analyticsAllowed(), false);
  assert.equal(view(), null);
  await send();
  assert.deepEqual(calls, []);
}

await expectBlocked(); // Opt-out saved by a previous version
assert(api.shouldOfferMobileTypoGrace({ attempted: 's', expected: 'w', mobileTouchInput: true,
  strictAssessmentMode: false, alreadyUsedAtPosition: false }));
assert(api.processPracticeInput({ targetAnswer: 'ci', letters: api.createInitialPracticeLetters('ci'),
  rawInput: 'ci', mode: 'strict' }).completed);

const changes = [];
const unsubscribe = api.subscribeAnalyticsPreference(() => changes.push(api.analyticsAllowed()));
assert(api.setAnalyticsExcluded(false));
assert(view());
await send();
assert.deepEqual(calls.splice(0).sort(), ['/api/learning', 'increment_mobile_typo_grace_counter']);
const pending = send();
assert(api.setAnalyticsExcluded(true)); // before auth resumes
await pending;
await expectBlocked();
assert.equal(values.get(key), '1');
assert.equal(values.get('spelio-storage-v1'), 'progress');
assert.equal(values.get('spelio-custom-list-client-id'), 'security');
api.clearSpelioStorageData(storage);
assert.equal(values.get(key), '1');
values.delete(key);
window.dispatchEvent(new Event('storage'));
assert.deepEqual(changes, [true, false, true]);
unsubscribe();

navigator.doNotTrack = '1';
api.setAnalyticsExcluded(false);
await expectBlocked();
navigator.doNotTrack = null;
// Simulate two tabs sharing the same exclusive lock and storage.
const milestoneKey = 'spelio-engagement-v1';
const before = Date.parse('2026-12-16T23:59:59.999Z');
const midnight = before + 1;
let lock = Promise.resolve();
navigator.locks = { request(name, task) {
  assert.equal(name, milestoneKey);
  const next = lock.then(task);
  lock = next.catch(() => {});
  return next;
} };
const anonymous = fakeClient.auth.getSession;
fakeClient.auth.getSession = async () => ({ data: { session: {} } });
await api.measureEngagement(before);
fakeClient.auth.getSession = anonymous;
navigator.doNotTrack = '1';
await api.measureEngagement(before);
navigator.doNotTrack = null;
api.setAnalyticsExcluded(true);
await api.measureEngagement(before);
api.setAnalyticsExcluded(false);
navigator.webdriver = true;
await api.measureEngagement(before);
navigator.webdriver = false;
assert(!values.has(milestoneKey));
assert.deepEqual(calls, []);

// An opt-out while waiting for the lock must survive a quick re-enable.
const originalLocks = navigator.locks;
navigator.locks = { request: async (_, task) => {
  api.setAnalyticsExcluded(true);
  api.setAnalyticsExcluded(false);
  return task();
} };
await api.measureEngagement(before);
navigator.locks = originalLocks;
assert(!values.has(milestoneKey));
assert.deepEqual(calls, []);

// A storage event from another tab cancels the launch and queued review data.
const queued = api.createRecorder(api.sendLearningActivity, api.measureEngagement, api.analyticsSignal());
queued.begin(1, () => ({ kind: 'review', material: null }), [true]);
queued.word(1, true);
queued.finish();
values.set(key, '1');
window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: '1' }));
api.setAnalyticsExcluded(false);
await new Promise(resolve => setTimeout(resolve, 0));
assert(!values.has(milestoneKey));
assert.deepEqual(calls, []);

values.set('spelio-storage-v1', JSON.stringify({ learningStats: { totalSessionsCompleted: 48 } }));
const hits = [];
globalThis.fetch = async (url, options) => {
  assert.equal(url, '/api/learning');
  const hit = JSON.parse(options.body);
  assert.deepEqual(Object.keys(hit).sort(), ['event','id','measure','threshold']);
  assert.equal(hit.event, 'milestone');
  assert.equal(hit.id[14], '8');
  hits.push(hit);
  return { status: 204 };
};
await Promise.all([api.measureEngagement(before), api.measureEngagement(before)]);
assert.deepEqual(hits.map(h => h.measure + h.threshold).sort(), ['days1','sessions1','sessions2']);
await api.measureEngagement(midnight);
assert.equal(hits.at(-1).measure, 'days');
assert.equal(hits.at(-1).threshold, 2);
await api.measureEngagement(before); // delayed completion on an already counted day
assert.equal(hits.length, 4);
const timeout = globalThis.setTimeout;
globalThis.setTimeout = resolve => resolve();
const deliver = globalThis.fetch;
let lost;
globalThis.fetch = async (url, options) => {
  if (!lost) { lost = options.body; throw Error('response lost'); }
  assert.equal(options.body, lost);
  return deliver(url, options);
};
await api.measureEngagement(midnight);
assert.equal(hits.at(-1).threshold, 5);
globalThis.fetch = deliver;
globalThis.setTimeout = timeout;
for (let i = 1; i <= 60; i++) await api.measureEngagement(midnight + i * 86400000);
assert.deepEqual(hits.filter(h => h.measure === 'sessions').map(h => h.threshold), [1,2,5,10,20,50]);
assert.deepEqual(hits.filter(h => h.measure === 'days').map(h => h.threshold), [1,2,5,10]);
assert.equal(new Set(hits.map(h => h.id)).size, 10);
assert.deepEqual(JSON.parse(values.get(milestoneKey)), { sessions: 50, days: 'done' });
assert.equal(JSON.parse(values.get('spelio-storage-v1')).learningStats.totalSessionsCompleted, 48);

globalThis.setTimeout = resolve => { api.setAnalyticsExcluded(true); api.setAnalyticsExcluded(false); resolve(); };
globalThis.fetch = async url => { calls.push(url); return { status: 503 }; };
await api.sendLearningActivity({ event: 'progress', kind: 'review', words: 1, reviewAttempts: 1, reviewRecalls: 1 });
globalThis.setTimeout = timeout;
assert.deepEqual(calls.splice(0), ['/api/learning']); // retry cancelled
api.setAnalyticsExcluded(false);
const active = [];
globalThis.fetch = async (_, options) => { active.push(options.signal); return { status: 204 }; };
fakeClient.rpc = () => ({ abortSignal: async signal => { active.push(signal); return {}; } });
await send();
api.setAnalyticsExcluded(true);
assert.equal(active.length, 2);
assert(active.every(signal => signal.aborted));
api.setAnalyticsExcluded(false);
storage.setItem = () => { throw Error('quota'); };
assert.equal(api.setAnalyticsExcluded(true), false);
await expectBlocked();
api.setAnalyticsExcluded(false);
storage.getItem = () => { throw Error('blocked'); };
await expectBlocked();
console.log('Unified analytics preference tests passed');
