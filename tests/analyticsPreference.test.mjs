import assert from 'node:assert/strict';
import { build } from 'vite';

// Exercise the shipped modules with production build conditions in memory.
// Replace the database client and network. Never read a project's .env files.
const result = await build({
  configFile: false, envFile: false, logLevel: 'error',
  define: { 'import.meta.env.VITE_LEARNER_ANALYTICS': JSON.stringify('enabled') },
  plugins: [{
    name: 'analytics-test', enforce: 'pre',
    resolveId(id) {
      if (id.endsWith('/test-entry')) return '\0test-entry';
      if (id === '../supabaseClient') return '\0' + id;
    },
    load(id) {
      if (id === '\0../supabaseClient') return 'export const supabase = globalThis.fakeClient';
      if (id === '\0test-entry') return [
        'analyticsPreference', 'webAnalytics', 'practice/sendLearningActivity',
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
  rpc: async name => { calls.push(name); return {}; }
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
const timeout = globalThis.setTimeout;
globalThis.setTimeout = resolve => { api.setAnalyticsExcluded(true); resolve(); };
globalThis.fetch = async url => { calls.push(url); return { status: 503 }; };
await api.sendLearningActivity({ event: 'progress', kind: 'review', words: 1, reviewAttempts: 1, reviewRecalls: 1 });
globalThis.setTimeout = timeout;
assert.deepEqual(calls.splice(0), ['/api/learning']); // retry cancelled
api.setAnalyticsExcluded(false);
storage.setItem = () => { throw Error('quota'); };
assert.equal(api.setAnalyticsExcluded(true), false);
await expectBlocked();
api.setAnalyticsExcluded(false);
storage.getItem = () => { throw Error('blocked'); };
await expectBlocked();
console.log('Unified analytics preference tests passed');
