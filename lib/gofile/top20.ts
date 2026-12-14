// Gofile TOP20 — 本家 gofil-maker の「Gofileリサーチ 伸び率ランキング上位20件」機能の輸入版。
//
// 本家のランキングは他サイトの非公開API(top20.php)なので取得できない。代わりに自サイト群
// (file モードで gofile を再現しているサイト)の利用状況から同等のランキングを算出する。
// 本家の各項目に対応させる:
//   score   … 伸び(直近期間のアクセス数合計)。本家の「スコア」
//   spread  … そのコードを使っている投稿者(オーナー)数。本家の「投稿者 ○人」
//   files   … ファイル数(itemCount)。本家の「ファイル ○件」
//   firstSeen … そのコードが初めて使われた時刻(= 最古の created_at)。「初登場(24h以内)」判定
//   checkedAt … 最後に取得/作成された時刻(= 最新の created_at)。本家の「中身の確認」
//
// 順位の上下(▲▼/IN)・最高順位・再登場は「過去の順位との比較」が要る。本家も
// 「この画面を開いて取得したときにだけ記録が進む」方式なので、比較はクライアント側で
// 画面を開いている間(60秒ごとの自動更新)の前回ペイロードと突き合わせて出す。
// このファイルはサーバー側で出せる確定値(順位・スコア・初登場など)だけを算出する純関数。

export interface Top20SiteRow {
  siteId: string;
  userId?: string | null;
  code: string;
  title?: string | null;
  itemCount?: number | null;
  createdAt: string; // ISO
}

export interface Top20Item {
  rank: number;
  code: string;
  url: string;
  title: string;
  score: number;
  spread: number; // 投稿者(オーナー)数
  files: number;
  isNew: boolean;
  firstSeen: number; // unix seconds
  checkedAt: number; // unix seconds
  status: string; // 'ok'
  stale: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MS = 7 * DAY_MS; // 「中身の確認」がこれより古いと確認が古い扱い

export function gofileUrlForCode(code: string): string {
  return `https://gofile.io/d/${encodeURIComponent(code)}`;
}

/**
 * サイト行と「サイトID→直近アクセス数」から TOP20 の確定値を算出する。
 * 返す時刻はすべて unix 秒(本家のレンダラが秒前提のため)。
 */
export function rankGofileTop20(
  rows: Top20SiteRow[],
  viewsBySite: Record<string, number>,
  now: number = Date.now(),
): Top20Item[] {
  const byCode = new Map<string, {
    code: string;
    title: string;
    files: number;
    owners: Set<string>;
    siteCount: number;
    score: number;
    firstSeenMs: number;
    lastSeenMs: number;
  }>();

  for (const r of rows) {
    const code = (r.code || '').trim();
    if (!code) continue;
    const createdMs = Date.parse(r.createdAt);
    const created = Number.isFinite(createdMs) ? createdMs : now;
    const views = viewsBySite[r.siteId] || 0;
    const owner = (r.userId || r.siteId) as string; // userId が無ければサイト単位で数える
    let agg = byCode.get(code);
    if (!agg) {
      agg = { code, title: (r.title || code).trim() || code, files: r.itemCount ?? 0, owners: new Set(), siteCount: 0, score: 0, firstSeenMs: created, lastSeenMs: created };
      byCode.set(code, agg);
    }
    agg.owners.add(owner);
    agg.siteCount += 1;
    agg.score += views;
    agg.firstSeenMs = Math.min(agg.firstSeenMs, created);
    if (created >= agg.lastSeenMs) {
      agg.lastSeenMs = created;
      agg.title = (r.title || code).trim() || code; // 最新利用分のタイトル/件数を採用
      agg.files = r.itemCount ?? agg.files;
    }
  }

  const ranked = Array.from(byCode.values())
    .sort((a, b) =>
      b.score - a.score ||
      b.owners.size - a.owners.size ||
      b.firstSeenMs - a.firstSeenMs,
    )
    .slice(0, 20);

  return ranked.map((e, i) => ({
    rank: i + 1,
    code: e.code,
    url: gofileUrlForCode(e.code),
    title: e.title,
    score: Math.round(e.score),
    spread: e.owners.size,
    files: e.files,
    isNew: now - e.firstSeenMs <= DAY_MS,
    firstSeen: Math.floor(e.firstSeenMs / 1000),
    checkedAt: Math.floor(e.lastSeenMs / 1000),
    status: 'ok',
    stale: now - e.lastSeenMs > STALE_MS,
  }));
}
