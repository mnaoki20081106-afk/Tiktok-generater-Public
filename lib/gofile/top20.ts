// Gofile TOP20(本家 gofil-maker の「伸び率ランキング上位20件」機能の輸入版)。
// 本家のランキングは他サイトの非公開APIなので取得できない。代わりに自サイト群の
// 利用状況から同等のランキングを算出する:
//   - score    … 直近の伸び(直近期間のアクセス数)。本家の「スコア」に相当
//   - usageCount … そのgofileコードを使っているサイト数
//   - isNew    … 初登場(そのコードが初めて使われたのが24時間以内)。本家の「初登場」
// をそれぞれ表す。rank は score 降順(同点は usageCount→初出の新しさ)で1..20。

export interface Top20SiteRow {
  siteId: string;
  code: string;
  title?: string | null;
  itemCount?: number | null;
  createdAt: string; // ISO
}

export interface Top20Entry {
  rank: number;
  code: string;
  title: string;
  score: number;
  itemCount: number;
  usageCount: number;
  isNew: boolean;
  firstSeen: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * サイト行と「サイトID→直近アクセス数」から TOP20 を算出する。
 * @param rows        file モードで gofileCode を持つサイト行
 * @param viewsBySite サイトID→直近期間のアクセス数(伸びの指標)
 * @param now         現在時刻(ms)。初登場(24時間以内)判定に使う
 */
export function rankGofileTop20(
  rows: Top20SiteRow[],
  viewsBySite: Record<string, number>,
  now: number = Date.now(),
): Top20Entry[] {
  const byCode = new Map<string, {
    code: string;
    title: string;
    itemCount: number;
    usageCount: number;
    score: number;
    firstSeenMs: number;
    lastUsedMs: number;
  }>();

  for (const r of rows) {
    const code = (r.code || '').trim();
    if (!code) continue;
    const createdMs = Date.parse(r.createdAt);
    const views = viewsBySite[r.siteId] || 0;
    const existing = byCode.get(code);
    if (!existing) {
      byCode.set(code, {
        code,
        title: (r.title || code).trim() || code,
        itemCount: r.itemCount ?? 0,
        usageCount: 1,
        score: views,
        firstSeenMs: Number.isFinite(createdMs) ? createdMs : now,
        lastUsedMs: Number.isFinite(createdMs) ? createdMs : now,
      });
    } else {
      existing.usageCount += 1;
      existing.score += views;
      if (Number.isFinite(createdMs)) {
        existing.firstSeenMs = Math.min(existing.firstSeenMs, createdMs);
        // タイトル/件数は最も新しく使われたものを採用
        if (createdMs >= existing.lastUsedMs) {
          existing.lastUsedMs = createdMs;
          existing.title = (r.title || code).trim() || code;
          existing.itemCount = r.itemCount ?? existing.itemCount;
        }
      }
    }
  }

  const ranked = Array.from(byCode.values())
    .sort((a, b) =>
      b.score - a.score ||
      b.usageCount - a.usageCount ||
      b.firstSeenMs - a.firstSeenMs,
    )
    .slice(0, 20);

  return ranked.map((e, i) => ({
    rank: i + 1,
    code: e.code,
    title: e.title,
    score: e.score,
    itemCount: e.itemCount,
    usageCount: e.usageCount,
    isNew: now - e.firstSeenMs <= DAY_MS,
    firstSeen: new Date(e.firstSeenMs).toISOString(),
  }));
}
