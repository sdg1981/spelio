import { analyticsId } from './analyticsId.js';
import { PRACTICE_LIBRARY_COLLECTION_ID } from './wordListDisplay';
import type { SpelioStorage } from './storage';
import type { WordList } from '../../data/wordLists';
import { getTypoGracePracticeContext } from './typoGraceAnalyticsModel';
import { SPELIO_PUBLIC_ORIGIN } from '../nativeOrigin';

export const practiceLabels = {
  journey: 'Learning Journeys', library: 'Practice Library', review: 'Review practice',
  shared: 'Shared lists', custom: 'Custom lists', support: 'Spelling basics', other: 'Other'
};
export const platformLabels = { web: 'Web', ios: 'iOS', android: 'Android', unknown: 'Unknown' };
export type Snapshot = {
  id: string;
  event: 'start' | 'progress' | 'complete';
  words: number;
  reviewAttempts?: number;
  reviewRecalls?: number;
  total: number;
  kind: keyof typeof practiceLabels;
  platform: keyof typeof platformLabels;
  material: string | null;
};

export function platformFor(origin: string, native: string): Snapshot['platform'] {
  if (native === 'ios' || native === 'android') return native;
  return origin === SPELIO_PUBLIC_ORIGIN ? 'web' : 'unknown';
}

export function eligible(production: boolean, origin: string, automation: boolean, dnt: string | null) {
  return production && !automation && dnt !== '1' &&
    origin === SPELIO_PUBLIC_ORIGIN;
}

export function practiceSource(list: WordList | undefined, review: boolean, support: boolean, shared: boolean) {
  if (list?.collection?.type === 'custom' || list?.id.startsWith('custom:')) {
    return { kind: 'custom' as const, material: null };
  }
  const context = getTypoGracePracticeContext(list);
  const library = context === 'practice_library' || list?.collectionId === PRACTICE_LIBRARY_COLLECTION_ID ||
    list?.collection?.id === PRACTICE_LIBRARY_COLLECTION_ID;
  const kind: Snapshot['kind'] = review ? 'review' : support ? 'support' : shared ? 'shared' :
    context === 'foundations' ? 'journey' : library ? 'library' : 'other';
  return { kind, material: list?.id ?? null };
}

// Freeze the evidence before a mistake in this encounter can change progress.
// Only booleans indexed by queue position reach the recorder.
export function reviewEligibility(words: readonly { id: string }[], progress: SpelioStorage['wordProgress'],
  reviewDifficult: boolean, revisit: boolean) {
  // Only the standalone “Revisit a few words” launch sets includeRecapDue.
  // An injected quick recap in normal practice leaves both flags false.
  if (!reviewDifficult && !revisit) return undefined;
  return words.map(word => {
    const errors = progress[word.id]?.incorrectAttempts;
    return Number.isSafeInteger(errors) && errors > 0;
  });
}

// Owned by the launch, so remounts and repeated callbacks share the same high-water mark.
export function createRecorder(
  send: (value: Omit<Snapshot, 'platform'>) => Promise<void>,
  onCompletion?: (completedAt: number) => Promise<void>,
  signal?: AbortSignal
) {
  let start: Pick<Snapshot, 'id' | 'total' | 'kind' | 'material'> | undefined;
  let words = 0;
  let eligiblePositions: readonly boolean[] | undefined;
  let reviewAttempts = 0;
  let reviewRecalls = 0;
  let finished = false;
  let started = Promise.resolve();
  function publish(event: Snapshot['event']) {
    if (!start) return;
    const counts = eligiblePositions ? { reviewAttempts, reviewRecalls } : {};
    const value = { ...start, words, event, ...counts };
    const pending = started.then(() => signal?.aborted ? undefined : send(value)).catch(() => {});
    if (event === 'start') started = pending;
  }
  return {
    begin(total: number, source: () => Pick<Snapshot, 'kind' | 'material'>, eligibility?: readonly boolean[]) {
      if (signal?.aborted || start || !total) return;
      try {
        start = { id: analyticsId(), total, ...source() };
        if (start.kind === 'review' && eligibility?.length === total) eligiblePositions = eligibility;
        publish('start');
      } catch { /* Analytics is optional, including on older WebViews. */ }
    },
    word(position: number, clean = false) {
      if (signal?.aborted || !start || finished || position <= words || position > start.total) return;
      if (eligiblePositions?.[position - 1]) {
        reviewAttempts++;
        if (clean) reviewRecalls++;
      }
      words = position;
      publish('progress');
    },
    finish() {
      if (signal?.aborted || !start || finished || words !== start.total) return;
      finished = true;
      publish('complete');
      if (onCompletion && ['journey', 'library', 'review'].includes(start.kind)) {
        const completedAt = Date.now();
        void Promise.resolve().then(() => signal?.aborted ? undefined : onCompletion(completedAt)).catch(() => {});
      }
    }
  };
}
export type Recorder = ReturnType<typeof createRecorder>;
