// Tests for the iCloud progress merge rules. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forCloud, merge, mergeHist, parse, sameProgress } from '../src/syncMerge.ts';

const h = (d, g, s, ts, lv = 1) => ({ d, g, s, o: 10, lv, ...(ts ? { ts } : {}) });

const base = () => ({
  lvl: { spot: 1, math: 1, pairs: 1, words: 1, seq: 1, color: 1 },
  lvd: { spot: 1, math: 1, pairs: 1, words: 1, seq: 1, color: 1 },
  hist: [],
  days: {},
  set: { size: 'l', mt: true, rem: '17' },
  tro: {},
  prem: false,
});

test('missing copies: nothing in iCloud keeps the device copy; nothing on the device takes iCloud', () => {
  const a = { ...base(), games: 3 };
  assert.equal(merge(a, null), a);
  assert.equal(merge(null, null), null);
  const b = { ...base(), prem: true, tst: 1 };
  const m = merge(null, b);
  assert.equal(m.prem, undefined, 'premium never comes from iCloud');
  assert.equal(m.tst, undefined, 'tester unlock never comes from iCloud');
});

test('first launch on the iPad picks up everything from the iPhone', () => {
  const iphone = {
    ...base(),
    lvl: { ...base().lvl, math: 6 },
    lvd: { ...base().lvd, math: 7 },
    hist: [h('2026-12-15', 'math', 9, 300, 6), h('2026-12-14', 'spot', 8, 200)],
    days: { '2026-12-14': ['spot'], '2026-12-15': ['math'] },
    tro: { first: '2026-12-14' },
    games: 2,
  };
  const ipadFresh = { ...base() };
  const m = merge(ipadFresh, iphone);
  assert.equal(m.lvl.math, 6);
  assert.equal(m.lvd.math, 7);
  assert.equal(m.hist.length, 2);
  assert.deepEqual(m.days, iphone.days);
  assert.deepEqual(m.tro, iphone.tro);
  assert.equal(m.games, 2);
});

test('both devices played while apart (offline): nothing is lost', () => {
  const shared = [h('2026-12-14', 'spot', 7, 100)];
  const phone = {
    ...base(),
    hist: [h('2026-12-15', 'math', 9, 300), ...shared],
    days: { '2026-12-14': ['spot'], '2026-12-15': ['math'] },
    lvd: { ...base().lvd, math: 4 },
    tro: { first: '2026-12-14', perf: '2026-12-15' },
    games: 2,
  };
  const pad = {
    ...base(),
    hist: [h('2026-12-15', 'pairs', 6, 250), ...shared],
    days: { '2026-12-14': ['spot'], '2026-12-15': ['pairs'] },
    lvd: { ...base().lvd, pairs: 3 },
    tro: { first: '2026-12-13' },
    games: 2,
  };
  const m = merge(phone, pad);
  assert.deepEqual(
    m.hist.map((x) => x.ts),
    [300, 250, 100],
    'every game, newest first, no duplicates'
  );
  assert.deepEqual(m.days['2026-12-15'].sort(), ['math', 'pairs']);
  assert.equal(m.lvd.math, 4);
  assert.equal(m.lvd.pairs, 3);
  assert.equal(m.tro.first, '2026-12-13', 'keeps the earlier trophy date');
  assert.equal(m.tro.perf, '2026-12-15');
  assert.equal(m.games, 3, 'shared game counted once');
  // Merging is the same whichever side goes first.
  assert.ok(sameProgress(m, merge(pad, phone)));
  // Merging again changes nothing.
  assert.ok(sameProgress(m, merge(m, pad)));
  assert.ok(sameProgress(m, merge(m, phone)));
});

test('best scores and bonus records keep the higher value', () => {
  const a = { ...base(), bonus: { best: 150, lines: 20, plays: 5, last: 90 }, pin: { best: 800, plays: 2, lvl: 3 } };
  const b = { ...base(), bonus: { best: 210, lines: 12, plays: 3, last: 210 }, pin: { best: 400, plays: 6, lvl: 2, allStars: true } };
  const m = merge(a, b);
  assert.equal(m.bonus.best, 210);
  assert.equal(m.bonus.lines, 20);
  assert.equal(m.bonus.last, 90, 'last score from the copy with more plays');
  assert.equal(m.pin.best, 800);
  assert.equal(m.pin.lvl, 3);
  assert.equal(m.pin.allStars, true);
  assert.equal(merge(base(), { ...base(), bonus: null }).bonus, null);
});

test('current level follows the most recent change; furthest level never goes down', () => {
  const a = { ...base(), lvl: { ...base().lvl, words: 3 }, lvd: { ...base().lvd, words: 8 }, lvu: { words: 2000 } };
  const b = { ...base(), lvl: { ...base().lvl, words: 8 }, lvd: { ...base().lvd, words: 8 }, lvu: { words: 1000 } };
  const m = merge(b, a);
  assert.equal(m.lvl.words, 3, 'player eased off to level 3 more recently');
  assert.equal(m.lvd.words, 8);
  // Without times (older versions), the higher level wins.
  const m2 = merge({ ...base(), lvl: { ...base().lvl, seq: 2 } }, { ...base(), lvl: { ...base().lvl, seq: 5 } });
  assert.equal(m2.lvl.seq, 5);
});

test('settings follow the most recent change, but text size and premium stay per device', () => {
  const phone = { ...base(), set: { size: 'xl', mt: true, rem: '9' }, setU: 1000, prem: true };
  const pad = { ...base(), set: { size: 'l', mt: false, rem: '19' }, setU: 2000, prem: false };
  const onPhone = merge(phone, pad);
  assert.equal(onPhone.set.rem, '19');
  assert.equal(onPhone.set.mt, false);
  assert.equal(onPhone.set.size, 'xl');
  assert.equal(onPhone.prem, true);
  const onPad = merge(pad, phone);
  assert.equal(onPad.set.rem, '19');
  assert.equal(onPad.set.size, 'l');
  assert.equal(onPad.prem, false);
});

test('a reset on one device wins over older progress on the other', () => {
  const old = { ...base(), hist: [h('2026-12-10', 'spot', 9, 50)], days: { '2026-12-10': ['spot'] }, games: 1, tro: { first: '2026-12-10' } };
  const reset = { ...base(), rs: 5000, games: 0 };
  const m = merge(old, reset);
  assert.equal(m.hist.length, 0);
  assert.deepEqual(m.tro, {});
  assert.equal(merge(reset, old), reset);
});

test('a dropped-off old game is not counted twice once history is full', () => {
  const full = Array.from({ length: 200 }, (_, i) => h('2026-12-01', 'spot', 5, 1000 - i));
  const before = { ...base(), hist: full, games: 260 };
  const after = { ...base(), hist: [h('2026-12-01', 'math', 7, 2000), ...full.slice(0, 199)], games: 261 };
  const m = merge(after, before);
  assert.equal(m.hist.length, 200);
  assert.equal(m.games, 261);
  assert.equal(merge(merge(m, before), before).games, 261);
});

test('older entries without a time stamp still merge without duplicates', () => {
  const a = [h('2026-12-02', 'spot', 6), h('2026-12-01', 'math', 5)];
  const b = [h('2026-12-02', 'words', 4), h('2026-12-01', 'math', 5)];
  assert.equal(mergeHist(a, b).length, 3);
  // The same game played twice with the same score on one device is kept twice.
  assert.equal(mergeHist([h('2026-12-01', 'spot', 5), h('2026-12-01', 'spot', 5)], [h('2026-12-01', 'spot', 5)]).length, 2);
});

test('flags and the one-time rating prompt carry across', () => {
  const m = merge({ ...base() }, { ...base(), early: true, back: true, rated: 1, bo: '2026-12-15' });
  assert.equal(m.early, true);
  assert.equal(m.back, true);
  assert.equal(m.rated, 1);
  assert.equal(merge({ ...base(), bo: '2026-12-16' }, { ...base(), bo: '2026-12-15' }).bo, '2026-12-16');
});

test('what goes to iCloud never includes premium or the tester unlock', () => {
  const c = forCloud({ ...base(), prem: true, tst: 1 });
  assert.equal('prem' in c, false);
  assert.equal('tst' in c, false);
});

test('unreadable iCloud data counts as none', () => {
  assert.equal(parse('not json'), null);
  assert.equal(parse('[1,2]'), null);
  assert.equal(parse(null), null);
});
