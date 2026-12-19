import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { EngagementSummary } from '../src/admin/components/EngagementSummary';
import { LearningSummary } from '../src/admin/components/LearningSummary';
import { createRecorder, eligible, platformFor, practiceSource, reviewEligibility, type Snapshot } from '../src/lib/practice/learnerAnalytics';
import { wordLists, type WordList } from '../src/data/wordLists';
import { createRecapPracticeStart } from '../src/lib/practice/sessionStart';
import { createPracticeSession } from '../src/lib/practice/sessionEngine';
import { applyWordProgressPatch, createDefaultStorage } from '../src/lib/practice/storage';
import handler, { validMilestone, validSnapshot } from '../api/learning';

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
  let completions = 0;
  const session = createRecorder(async v => { events.push({ ...v, platform: 'web' }); },
    async () => { completions++; throw Error('storage unavailable'); });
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
  assert.equal(completions, 1); // unfinished session, repeated words and finish callbacks
  const hit = { event: 'milestone', measure: 'sessions', threshold: 50, id: crypto.randomUUID() };
  assert(validMilestone(hit)); // Cached clients still use UUIDv4.
  assert(validSnapshot({ ...events[0], id: hit.id }));
  assert.equal(events[0].id[14], '8');
  assert.equal(parseInt(events[0].id.slice(0, 8), 16), Math.floor(Date.now() / 86400000));
  assert(validMilestone({ ...hit, id: events[0].id }));
  assert(!validSnapshot(hit));
  for (const change of [{ measure: 'days' }, { threshold: 3 }, { threshold: '1' }, { id: 'x' },
    { event: 'complete' }, { session: events[0].id }, { word: 'private' }]) {
    assert(!validMilestone({ ...hit, ...change }));
  }
  assert(events.every(validSnapshot));
  for (const change of [{ id: 'x' }, { event: 'complete' }, { event: 'unknown' }, { answer: 'secret' },
    { words: -1 }, { total: 12 }, { kind: 'custom' }, { material: 'custom:secret' }, { platform: 'x' }]) {
    assert(!validSnapshot({ ...events[0], ...change }));
  }
  const review = createRecorder(async v => { events.push({ ...v, platform: 'web' }); });
  const words = ['clean', 'wrong', 'assisted', 'revealOnly', 'unseen'].map(id => ({ id }));
  const prior = { difficult: true, seen: true, completedCount: 1, incorrectAttempts: 1, revealedCount: 0 };
  const progress = { clean: prior, wrong: prior, assisted: prior,
    revealOnly: { ...prior, incorrectAttempts: 0, revealedCount: 1 } };
  const eligibility = reviewEligibility(words, progress, true, false);
  assert.deepEqual(eligibility, [true, true, true, false, false]);
  assert.equal(reviewEligibility(words, progress, false, false), undefined);
  progress.revealOnly.incorrectAttempts++; // current error must not retrospectively qualify
  review.begin(words.length, () => practiceSource(list, true, false, false), eligibility);
  review.word(1, true);
  review.word(1, true);
  review.word(2, false);
  review.word(2, true);
  review.word(3, false);
  review.word(4, false);
  review.word(5, true);
  review.finish();
  review.finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  const measured = events.slice(4);
  assert.deepEqual(measured.map(e => [e.reviewAttempts, e.reviewRecalls]),
    [[0,0],[1,1],[2,1],[3,1],[3,1],[3,1],[3,1]]);
  assert(measured.every(validSnapshot));
  assert(validSnapshot({ ...events[0], kind: 'review' })); // cached client
  for (const change of [{ reviewAttempts: 6 }, { reviewRecalls: 4 }, { reviewRecalls: -1 },
    { reviewAttempts: 1.5 }, { reviewAttempts: null }, { kind: 'library' }, { wordId: 'secret' }]) {
    assert(!validSnapshot({ ...measured[6], ...change }));
  }
  assert(!validSnapshot({ ...events[0], kind: 'review', reviewAttempts: 0 }));
  assert(!validSnapshot({ ...measured[0], reviewAttempts: 1 }));

  // The home action revisits resolved, recap-due words, including reveal-only history.
  const catalogue = wordLists.find(item => item.isActive && item.words.length >= 3)!;
  const selected = catalogue.words.slice(0, 3);
  let storage = createDefaultStorage();
  for (const word of selected) {
    storage = applyWordProgressPatch(storage, word, word === selected[2] ? { revealed: true } : { incorrect: true });
    storage = applyWordProgressPatch(storage, word, { completed: true, cleanCompleted: true });
  }
  const launch = createRecapPracticeStart(storage);
  assert.equal(launch.mode, 'recap');
  const queue = createPracticeSession([catalogue], launch.storage, launch.review, launch.recap);
  assert.equal(queue.words.length, 3);
  const revisit = createRecorder(async v => { events.push({ ...v, platform: 'web' }); });
  revisit.begin(queue.words.length, () => practiceSource(catalogue, launch.review || launch.recap, false, false),
    reviewEligibility(queue.words, launch.storage.wordProgress, launch.review, launch.recap));
  queue.words.forEach((word, index) => {
    revisit.word(index + 1, word.id !== selected[1].id);
    revisit.word(index + 1, true); // retry cannot upgrade or duplicate a result
  });
  revisit.finish();
  revisit.finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  const result = events[events.length - 1];
  assert(validSnapshot(result));
  assert.equal(result.kind, 'review');
  assert.equal(result.event, 'complete');
  assert.equal(result.reviewAttempts, 2);
  assert.equal(result.reviewRecalls, 1);
  assert.equal(reviewEligibility(queue.words, storage.wordProgress, false, false), undefined);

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
  process.env.ENGAGEMENT_MILESTONES = 'disabled';
  await handler({ ...req, body: hit }, res);
  assert.equal(code, 403);
  process.env.ENGAGEMENT_MILESTONES = 'enabled';
  await handler({ ...req, body: { ...hit, threshold: 0 } }, res);
  assert.equal(code, 400);
  const milestones = renderToStaticMarkup(<EngagementSummary days={7} report={{
    first: '2026-09-01', rows: [
      { measure: 'sessions', threshold: 2, period: 7, total: 60 },
      { measure: 'sessions', threshold: 1, period: 9, total: 73 },
      { measure: 'days', threshold: 1, period: 8, total: 20 },
      { measure: 'days', threshold: 2, period: 11, total: 12 },
    ]
  }} />);
  assert.match(milestones, /Last 7 days/);
  assert.match(milestones, /All time/);
  const cells = [...milestones.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(match => match[1].replace(/<[^>]+>/g, ''));
  assert.deepEqual(cells.slice(0, 4), ['9', '73 (100%)', '7', '60 (82.2%)']);
  assert.deepEqual(cells.slice(-8, -2), ['8', '20 (100%)', '11', '12 (60%)', '0', '0 (0%)']);
  const zeroBaseline = renderToStaticMarkup(<EngagementSummary days={7} report={{
    first: '2026-09-01', rows: [
      { measure: 'days', threshold: 1, period: 0, total: 0 },
      { measure: 'days', threshold: 2, period: 11, total: 74 },
    ]
  }} />);
  assert.match(zeroBaseline.replace(/<[^>]+>/g, ' '), /74\s+—/);
  assert.match(milestones, /2026-09-01/);
  assert.match(renderToStaticMarkup(<EngagementSummary days={30} report={{ first: null, rows: [] }} />), /No milestones/);
  assert.match(renderToStaticMarkup(<EngagementSummary days={30} report="error" />), /unavailable/);
  const empty = { first: null, today: '2026-12-16', started: 0, words: 0, completed: 0, rate: null,
    daily: null, platforms: null, kinds: null, popular: null };
  assert.match(renderToStaticMarkup(<LearningSummary report={empty} />), /No sessions recorded yet/);
  assert.match(renderToStaticMarkup(<LearningSummary report={{ ...empty, first: '2026-11-01' }} />), /No sessions started/);
  const history = { ...empty, first: '2026-12-15', started: 2 };
  assert.match(renderToStaticMarkup(<LearningSummary report={history} />), /No measured reviews/);
  assert.match(renderToStaticMarkup(<LearningSummary report={{ ...history, reviewAttempts: 0, reviewRecalls: 0 }} />), /No eligible attempts/);
  assert.match(renderToStaticMarkup(<LearningSummary report={{ ...history, reviewAttempts: 2, reviewRecalls: 0, recallRate: 0 }} />), />0%</);
  console.log('Learner analytics tests passed');
}
void run();
