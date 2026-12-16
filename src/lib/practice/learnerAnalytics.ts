import { PRACTICE_LIBRARY_COLLECTION_ID } from './wordListDisplay';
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
    (origin === SPELIO_PUBLIC_ORIGIN || origin === 'capacitor://localhost');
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

// Owned by the launch, so remounts and repeated callbacks share the same high-water mark.
export function createRecorder(send: (value: Omit<Snapshot, 'platform'>) => Promise<void>) {
  let start: Pick<Snapshot, 'id' | 'total' | 'kind' | 'material'> | undefined;
  let words = 0;
  let finished = false;
  let started = Promise.resolve();
  function publish(event: Snapshot['event']) {
    if (!start) return;
    const value = { ...start, words, event };
    const pending = started.then(() => send(value)).catch(() => {});
    if (event === 'start') started = pending;
  }
  return {
    begin(total: number, source: () => Pick<Snapshot, 'kind' | 'material'>) {
      if (start || !total) return;
      try {
        start = { id: crypto.randomUUID(), total, ...source() };
        publish('start');
      } catch { /* Analytics is optional, including on older WebViews. */ }
    },
    word(position: number) {
      if (!start || finished || position <= words || position > start.total) return;
      words = position;
      publish('progress');
    },
    finish() {
      if (!start || finished || words !== start.total) return;
      finished = true;
      publish('complete');
    }
  };
}
export type Recorder = ReturnType<typeof createRecorder>;
