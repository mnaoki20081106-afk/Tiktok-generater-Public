import assert from 'node:assert/strict';
import { botMatch, getSiteAnalytics, getSiteAnalyticsHourly } from '../lib/analytics.ts';

// Supabase のクエリビルダを最小限まねる。range() ごとに最大1000行しか返さない(本番の既定と同じ)。
function fakeClient(tables: Record<string, Record<string, string>[]>) {
  const requests: string[] = [];
  return {
    requests,
    from(table: string) {
      const filters: ((r: Record<string, string>) => boolean)[] = [];
      const q = {
        select: () => q,
        gte: (col: string, v: string) => { filters.push((r) => r[col] >= v); return q; },
        eq: (col: string, v: string) => { filters.push((r) => r[col] === v); return q; },
        order: () => q,
        range: (from: number, to: number) => {
          requests.push(`${table}:${from}`);
          const rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
          const end = Math.min(to, from + 999);
          return Promise.resolve({ data: rows.slice(from, end + 1), error: null });
        },
      };
      return q;
    },
  };
}

const now = Date.now();
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
const H = 3600_000;

// 1) 1000行を超えても頭打ちにならない(2500件 → 2500件)
{
  const views = Array.from({ length: 2500 }, (_, i) => ({ site_id: 's1', device_id: `d${i % 700}`, viewed_at: iso(60_000) }));
  const c = fakeClient({ page_views: views, link_taps: [] });
  const r = await getSiteAnalyticsHourly(c as never, 's1', 24);
  assert.equal(r.pv, 2500, 'PV must not be capped at 1000 rows');
  assert.equal(r.uu, 700);
  assert.ok(c.requests.filter((x) => x.startsWith('page_views')).length >= 3, 'paged in 1000-row chunks');
}

// 2) 日別の区切りは日本時間の0時。JSTの今日0:30 に付いた記録は「今日」に入る
{
  const jstNow = new Date(now + 9 * H);
  const jstMidnightUtcMs = Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate()) - 9 * H;
  const todayKey = jstNow.toISOString().slice(0, 10);
  const halfPast = new Date(jstMidnightUtcMs + 30 * 60_000).toISOString();
  const rows = now - jstMidnightUtcMs > 31 * 60_000 ? [{ site_id: 's1', device_id: 'a', viewed_at: halfPast }] : [];
  const c = fakeClient({ page_views: rows, link_taps: [{ site_id: 's1', tapped_at: iso(1000) }, { site_id: 's2', tapped_at: iso(1000) }] });
  const r = await getSiteAnalytics(c as never, 's1', 7);
  const last = r.daily[r.daily.length - 1];
  assert.equal(last.date, todayKey, 'last bucket is today in JST');
  assert.equal(last.pv, rows.length, 'JST 00:30 belongs to today');
  assert.equal(r.taps, 1, 'taps are filtered by site');
  assert.equal(last.taps, 1);
  assert.equal(r.daily.length, 7);
}

// 3) 前期間との比較: 実数も返す
{
  const views = [
    ...Array.from({ length: 3 }, () => ({ site_id: 's1', device_id: 'x', viewed_at: iso(1 * H) })),
    ...Array.from({ length: 2 }, () => ({ site_id: 's1', device_id: 'y', viewed_at: iso(30 * H) })),
  ];
  const r = await getSiteAnalyticsHourly(fakeClient({ page_views: views, link_taps: [] }) as never, 's1', 24);
  assert.equal(r.pv, 3);
  assert.equal(r.previous.pv, 2);
  assert.equal(r.pvChangePercent, 50);
  assert.equal(r.tapsChangePercent, null, 'no previous taps → no percent');
}

// 4) 調査ログ用のボット一致キーワード
assert.equal(botMatch('Mozilla/5.0 (compatible; Googlebot/2.1)'), 'bot');
assert.equal(botMatch('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'), null);
assert.equal(botMatch(null), null);

console.log('✅ analytics aggregation checks passed');
