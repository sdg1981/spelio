import { strict as assert } from 'node:assert';
import { analyticsPath, canMeasureVisit, filterPageView } from '../src/lib/webAnalytics';

Object.defineProperty(globalThis, 'window', { value: { localStorage: { getItem: () => null } } });
const origin = 'https://spelio.app';
assert(canMeasureVisit(origin, null, ''));
assert(canMeasureVisit(origin, '0', 'https://example.org/'));
assert(!canMeasureVisit(origin, '1', ''));
assert(!canMeasureVisit(origin, null, 'https://example.org/path?name=private'));
for (const other of ['capacitor://localhost', 'http://localhost:5173', 'https://preview.vercel.app']) {
  assert(!canMeasureVisit(other, null, ''));
}

for (const [input, expected] of [
  ['/?ref=private#secret', '/'],
  ['/cy', '/cy'],
  ['/practice?supportListId=private', '/practice'],
  ['/spelling-basics/wy', '/spelling-basics/w'],
  ['/list/private', '/list/[slug]'],
  ['/custom/private?mode=practice-test', '/custom/[id]'],
  ['/custom-list/private/share', '/custom-list/[id]/share']
]) {
  const url = origin + input;
  assert.equal(analyticsPath(new URL(url).pathname), expected);
  assert.deepEqual(filterPageView({ type: 'pageview', url }), { type: 'pageview', url: origin + expected });
}
for (const url of ['/privacy', '/admin', '/admin/settings', '/unknown', '/spelling-basics/private', 'https://other.example/']) {
  assert.equal(filterPageView({ type: 'pageview', url }), null);
}
assert.equal(filterPageView({ type: 'event', url: origin }), null);
console.log('web analytics tests passed');
