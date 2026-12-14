// rankGofileTop20 のユニットテスト。
import { rankGofileTop20, type Top20SiteRow } from '../lib/gofile/top20.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
}

const NOW = Date.parse('2026-12-14T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

// --- score 降順 / usageCount / firstSeen のタイブレーク ---
{
  const rows: Top20SiteRow[] = [
    { siteId: 's1', code: 'AAA', title: 'Alpha', itemCount: 3, createdAt: new Date(NOW - 10 * DAY).toISOString() },
    { siteId: 's2', code: 'AAA', title: 'Alpha2', itemCount: 5, createdAt: new Date(NOW - 2 * DAY).toISOString() },
    { siteId: 's3', code: 'BBB', title: 'Beta', itemCount: 1, createdAt: new Date(NOW - 5 * DAY).toISOString() },
  ];
  const views = { s1: 10, s2: 20, s3: 100 };
  const out = rankGofileTop20(rows, views, NOW);
  assert(out.length === 2, 'two distinct codes');
  // BBB score=100 > AAA score=30
  assert(out[0].code === 'BBB' && out[0].rank === 1, 'BBB ranks first by score');
  assert(out[1].code === 'AAA' && out[1].rank === 2, 'AAA ranks second');
  // AAA aggregates: score 30, usageCount 2, newest title/itemCount
  assert(out[1].score === 30, 'AAA score summed = 30');
  assert(out[1].usageCount === 2, 'AAA usageCount = 2');
  assert(out[1].title === 'Alpha2', 'AAA uses newest title');
  assert(out[1].itemCount === 5, 'AAA uses newest itemCount');
  // firstSeen = oldest (10 days ago) → not new
  assert(out[1].isNew === false, 'AAA not new (first seen 10d ago)');
  assert(out[0].isNew === false, 'BBB not new (5d ago)');
}

// --- 初登場(24h以内) ---
{
  const rows: Top20SiteRow[] = [
    { siteId: 'n1', code: 'NEW', title: 'Fresh', itemCount: 2, createdAt: new Date(NOW - 3 * 60 * 60 * 1000).toISOString() },
    { siteId: 'o1', code: 'OLD', title: 'Stale', itemCount: 2, createdAt: new Date(NOW - 3 * DAY).toISOString() },
  ];
  const out = rankGofileTop20(rows, { n1: 5, o1: 5 }, NOW);
  const fresh = out.find((e) => e.code === 'NEW')!;
  const stale = out.find((e) => e.code === 'OLD')!;
  assert(fresh.isNew === true, 'NEW is 初登場 (within 24h)');
  assert(stale.isNew === false, 'OLD is not 初登場');
}

// --- 空コード除外 / 上限20件 / タイトル空はコードにフォールバック ---
{
  const rows: Top20SiteRow[] = [{ siteId: 'x', code: '  ', createdAt: new Date(NOW).toISOString() }];
  for (let i = 0; i < 25; i++) {
    rows.push({ siteId: 'c' + i, code: 'C' + i, createdAt: new Date(NOW - i * DAY).toISOString() });
  }
  const views: Record<string, number> = {};
  for (let i = 0; i < 25; i++) views['c' + i] = 25 - i; // C0 highest
  const out = rankGofileTop20(rows, views, NOW);
  assert(out.length === 20, 'capped at 20');
  assert(out.every((e) => e.code.trim() !== ''), 'blank code excluded');
  assert(out[0].code === 'C0', 'highest views first');
  assert(out[0].title === 'C0', 'empty title falls back to code');
}

// --- 空入力 ---
{
  const out = rankGofileTop20([], {}, NOW);
  assert(out.length === 0, 'empty input → empty output');
}

console.log('check-gofile-top20: OK');
