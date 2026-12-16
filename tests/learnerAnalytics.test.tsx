import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { LearningSummary } from '../src/admin/components/LearningSummary';
import { createRecorder, eligible, platformFor, practiceSource, type Snapshot } from '../src/lib/practice/learnerAnalytics';
import type { WordList } from '../src/data/wordLists';
import handler, { validSnapshot } from '../api/learning';

async function run() {
  const web = 'https://spelio.app';
  assert(eligible(true, web, false, null));
  assert(!eligible(true, 'capacitor://localhost', false, null));
  assert(!eligible(false, web, false, null));
  assert(!eligible(true, web, true, null));
  assert(!eligible(true, web, false, '1'));
  assert(!eligible(true, 'https://preview.vercel.app', false, null));
  assert.equal(platformFor(web, 'web'), 'web');
  assert.equal(platformFor('capacitor://localhost', 'ios'), 'ios');
  assert.equal(platformFor('', 'android'), 'android');
  assert.equal(platformFor('', ''), 'unknown');
  const list = { id: 'list', collectionId: 'practice', stage: '' } as WordList;
  const source = () => practiceSource(list, false, false, false);
  assert.equal(source().kind, 'library');
  assert.equal(practiceSource({ ...list, stage: 'Foundations' }, false, false, false).kind, 'journey');
  assert.equal(practiceSource(list, true, false, false).kind, 'review');
  assert.equal(practiceSource(list, false, true, false).kind, 'support');
  assert.equal(practiceSource(list, false, false, true).kind, 'shared');
  assert.deepEqual(practiceSource({ ...list, id: 'custom:secret' }, false, false, true), { kind: 'custom', material: null });

  const events: Snapshot[] = [];
  const session = createRecorder(async v => { events.push({ ...v, platform: 'web' }); });
  session.finish();
  session.begin(0, source);
  assert.equal(events.length, 0);
  session.begin(2, source);
  session.begin(2, source);
  session.word(1);
  session.word(1);
  session.finish();
  session.word(2);
  session.finish();
  session.finish();
  const offline = createRecorder(async () => { throw Error('offline'); });
  offline.begin(1, source);
  offline.word(1);
  offline.finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(events.map(v => [v.event, v.words]), [['start',0],['progress',1],['progress',2],['complete',2]]);
  assert.equal(new Set(events.map(v => v.id)).size, 1);
  assert(events.every(validSnapshot));
  for (const change of [{ id: 'x' }, { event: 'complete' }, { event: 'unknown' }, { answer: 'secret' },
    { words: -1 }, { total: 12 }, { kind: 'custom' }, { material: 'custom:secret' }, { platform: 'x' }]) {
    assert(!validSnapshot({ ...events[0], ...change }));
  }
  let code = 0;
  const res = { setHeader() {}, status(n: number) { code = n; return this; }, end() {} };
  process.env.VERCEL_ENV = 'preview';
  process.env.LEARNER_ANALYTICS = 'enabled';
  const req = { method: 'POST', headers: { origin: web, host: 'spelio.app', 'content-type': 'application/json' }, body: events[0] };
  await handler(req, res);
  assert.equal(code, 403);
  process.env.VERCEL_ENV = 'production';
  await handler({ ...req, body: {} }, res);
  assert.equal(code, 400);
  const empty = { first: null, today: '2026-12-16', started: 0, words: 0, completed: 0, rate: null,
    daily: null, platforms: null, kinds: null, popular: null };
  assert.match(renderToStaticMarkup(<LearningSummary report={empty} />), /No sessions recorded yet/);
  assert.match(renderToStaticMarkup(<LearningSummary report={{ ...empty, first: '2026-11-01' }} />), /No sessions started/);
  console.log('Learner analytics tests passed');
}
void run();
