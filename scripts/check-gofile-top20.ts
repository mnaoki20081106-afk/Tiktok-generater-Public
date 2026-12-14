// rankGofileTop20 のユニットテスト。本家 gofil-maker の確定値(順位/スコア/投稿者/
// ファイル/初登場)に対応する算出をテストする。順位の上下・最高順位・再登場は
// クライアント側(dashboard-form)で前回取得分と比較して出すのでここでは対象外。
import { rankGofileTop20, gofileUrlForCode, type Top20SiteRow } from '../lib/gofile/top20.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
}

const NOW = Date.parse('2026-12-14T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

// --- score 降順 / 投稿者(distinct owner)集計 / 最新タイトル・件数の採用 ---
{
  const rows: Top20SiteRow[] = [
    { siteId: 's1', userId: 'u1', code: 'AAA', title: 'Alpha', itemCount: 3, createdAt: new Date(NOW - 10 * DAY).toISOString() },
    { siteId: 's2', userId: 'u2', code: 'AAA', title: 'Alpha2', itemCount: 5, createdAt: new Date(NOW - 2 * DAY).toISOString() },
    { siteId: 's3', userId: 'u3', code: 'BBB', title: 'Beta', itemCount: 1, createdAt: new Date(NOW - 5 * DAY).toISOString() },
  ];
  const views = { s1: 10, s2: 20, s3: 100 };
  const out = rankGofileTop20(rows, views, NOW);
  assert(out.length === 2, 'two distinct codes');
  assert(out[0].code === 'BBB' && out[0].rank === 1, 'BBB ranks first by score (100 > 30)');
  assert(out[1].code === 'AAA' && out[1].rank === 2, 'AAA ranks second');
  assert(out[1].score === 30, 'AAA score summed = 30');
  assert(out[1].spread === 2, 'AAA 投稿者 = 2 distinct owners');
  assert(out[1].files === 5, 'AAA uses newest file count');
  assert(out[1].title === 'Alpha2', 'AAA uses newest title');
  assert(out[1].url === gofileUrlForCode('AAA') && out[1].url.startsWith('https://gofile.io/d/'), 'url is the gofile.io share URL');
  assert(out[1].firstSeen === Math.floor((NOW - 10 * DAY) / 1000), 'firstSeen = oldest created_at (unix seconds)');
  assert(out[1].checkedAt === Math.floor((NOW - 2 * DAY) / 1000), 'checkedAt = newest created_at (unix seconds)');
  assert(out[1].isNew === false, 'AAA not 初登場 (first seen 10d ago)');
  assert(out[1].status === 'ok', 'status ok');
  assert(out[1].stale === false, '中身の確認 2日前 → not stale (within 7d)');
}

// --- 中身の確認が7日より古いと stale ---
{
  const rows: Top20SiteRow[] = [{ siteId: 's', userId: 'u', code: 'OLDC', createdAt: new Date(NOW - 10 * DAY).toISOString() }];
  const out = rankGofileTop20(rows, { s: 1 }, NOW);
  assert(out[0].stale === true, '中身の確認 10日前 → stale');
}

// --- 同一オーナーが同じコードを複数サイトで使っても投稿者は1人 ---
{
  const rows: Top20SiteRow[] = [
    { siteId: 'a', userId: 'same', code: 'DUP', createdAt: new Date(NOW - 1 * DAY).toISOString() },
    { siteId: 'b', userId: 'same', code: 'DUP', createdAt: new Date(NOW - 1 * DAY).toISOString() },
  ];
  const out = rankGofileTop20(rows, { a: 3, b: 4 }, NOW);
  assert(out[0].spread === 1, 'same owner counted once');
  assert(out[0].score === 7, 'score still sums all sites');
}

// --- 初登場(24h以内) ---
{
  const rows: Top20SiteRow[] = [
    { siteId: 'n1', userId: 'u1', code: 'NEW', createdAt: new Date(NOW - 3 * 60 * 60 * 1000).toISOString() },
    { siteId: 'o1', userId: 'u2', code: 'OLD', createdAt: new Date(NOW - 3 * DAY).toISOString() },
  ];
  const out = rankGofileTop20(rows, { n1: 5, o1: 5 }, NOW);
  assert(out.find(e => e.code === 'NEW')!.isNew === true, 'NEW is 初登場 (within 24h)');
  assert(out.find(e => e.code === 'OLD')!.isNew === false, 'OLD is not 初登場');
}

// --- 空コード除外 / 上限20件 / タイトル空はコードにフォールバック / userId欠落はサイト単位 ---
{
  const rows: Top20SiteRow[] = [{ siteId: 'x', code: '  ', createdAt: new Date(NOW).toISOString() }];
  for (let i = 0; i < 25; i++) {
    rows.push({ siteId: 'c' + i, code: 'C' + i, createdAt: new Date(NOW - i * DAY).toISOString() });
  }
  const views: Record<string, number> = {};
  for (let i = 0; i < 25; i++) views['c' + i] = 25 - i; // C0 highest
  const out = rankGofileTop20(rows, views, NOW);
  assert(out.length === 20, 'capped at 20');
  assert(out.every(e => e.code.trim() !== ''), 'blank code excluded');
  assert(out[0].code === 'C0', 'highest views first');
  assert(out[0].title === 'C0', 'empty title falls back to code');
  assert(out[0].spread === 1, 'missing userId counted per-site (1)');
}

// --- 空入力 ---
{
  assert(rankGofileTop20([], {}, NOW).length === 0, 'empty input → empty output');
}

console.log('check-gofile-top20: OK');
