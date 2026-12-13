import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types';

/** 検索エンジン等の主要クローラーのUser-Agent。PV/UUの集計対象から除外する */
const BOT_USER_AGENT_PATTERN =
  /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|uptime|headless|curl|wget|python-requests/i;

export function isLikelyBot(userAgent: string | null): boolean {
  if (!userAgent) return false;
  return BOT_USER_AGENT_PATTERN.test(userAgent);
}

/** ボット判定に一致したキーワード(調査ログ用)。一致しなければ null */
export function botMatch(userAgent: string | null): string | null {
  if (!userAgent) return null;
  return userAgent.match(BOT_USER_AGENT_PATTERN)?.[0].toLowerCase() ?? null;
}

/** 公開ページの閲覧を1件記録する。失敗しても閲覧者の体験には影響させない */
export async function recordPageView(
  admin: SupabaseClient<Database>,
  siteId: string,
  deviceId: string | null,
  userAgent: string | null
): Promise<void> {
  if (!deviceId || isLikelyBot(userAgent)) return;
  try {
    const { error } = await admin.from('page_views').insert({ site_id: siteId, device_id: deviceId });
    // 取りこぼし調査のため、握り潰していた失敗を Vercel のログに残す
    if (error) console.error('[analytics] page_views insert failed', error.message);
  } catch (e) {
    console.error('[analytics] page_views insert threw', e);
  }
}

/**
 * 取りこぼし調査用: PV記録のフィルタに掛ける「前」の生アクセスを page_hits に1件残す。
 * 何件来て何件がボット判定 / Cookie無しで捨てられたかを実データで確認するためのもの。
 */
export async function recordPageHit(
  admin: SupabaseClient<Database>,
  hit: { siteId: string; userAgent: string | null; hadCookie: boolean; deviceId: string | null; referer: string | null }
): Promise<void> {
  let refererHost: string | null = null;
  try { refererHost = hit.referer ? new URL(hit.referer).host : null; } catch { refererHost = null; }
  const match = botMatch(hit.userAgent);
  try {
    const { error } = await admin.from('page_hits').insert({
      site_id: hit.siteId,
      kind: 'view',
      user_agent: hit.userAgent ? hit.userAgent.slice(0, 500) : null,
      had_cookie: hit.hadCookie,
      has_device_id: !!hit.deviceId,
      bot_match: match,
      counted: !!hit.deviceId && !match,
      referer_host: refererHost,
    });
    if (error) console.error('[analytics] page_hits insert failed', error.message);
  } catch (e) {
    console.error('[analytics] page_hits insert threw', e);
  }
}

/** 公開ページで「リンク先へ進む」タップが起きたことを1件記録する */
export async function recordLinkTap(
  admin: SupabaseClient<Database>,
  siteId: string,
  deviceId: string | null
): Promise<boolean> {
  const { error } = await admin.from('link_taps').insert({ site_id: siteId, device_id: deviceId });
  if (error) console.error('[analytics] link_taps insert failed', error.message);
  return !error;
}

export interface DailyPoint {
  /** 日単位集計なら YYYY-MM-DD、時間単位集計なら YYYY-MM-DDTHH (どちらも日本時間) */
  date: string;
  pv: number;
  uu: number;
  /** リンク先へ進むタップの回数 */
  taps: number;
}

export interface AnalyticsSummary {
  pv: number;
  uu: number;
  /** リンク先へ進むタップの回数(計測開始前の期間は 0) */
  taps: number;
  /** 直前の同じ長さの期間に対する変化率(%)。直前期間の実績が0件の場合はnull(比較不可) */
  pvChangePercent: number | null;
  uuChangePercent: number | null;
  tapsChangePercent: number | null;
  /** 直前の同じ長さの期間の実数(比較の根拠をそのまま見せるため) */
  previous: { pv: number; uu: number; taps: number };
  daily: DailyPoint[];
}

type ViewRow = { device_id: string; viewed_at: string };
type TapRow = { tapped_at: string };
type Granularity = 'day' | 'hour';

/** 日別の区切りは日本時間の0時にする(UTCだと「1日」が朝9時始まりになり分かりにくい) */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function truncateToUnit(d: Date, granularity: Granularity): Date {
  const jst = new Date(d.getTime() + JST_OFFSET_MS);
  if (granularity === 'day') jst.setUTCHours(0, 0, 0, 0);
  else jst.setUTCMinutes(0, 0, 0);
  return new Date(jst.getTime() - JST_OFFSET_MS);
}

function advance(d: Date, granularity: Granularity, amount: number): Date {
  const copy = new Date(d);
  if (granularity === 'day') copy.setUTCDate(copy.getUTCDate() + amount);
  else copy.setUTCHours(copy.getUTCHours() + amount);
  return copy;
}

function bucketKey(iso: string, granularity: Granularity): string {
  const jstIso = new Date(new Date(iso).getTime() + JST_OFFSET_MS).toISOString();
  return granularity === 'day' ? jstIso.slice(0, 10) : jstIso.slice(0, 13);
}

function buildSeries(views: ViewRow[], taps: TapRow[], windowSize: number, now: Date, granularity: Granularity): DailyPoint[] {
  const counts = new Map<string, number>();
  const visitors = new Map<string, Set<string>>();
  const tapCounts = new Map<string, number>();
  for (const row of views) {
    const key = bucketKey(row.viewed_at, granularity);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const devices = visitors.get(key) ?? new Set<string>();
    devices.add(row.device_id);
    visitors.set(key, devices);
  }
  for (const row of taps) {
    const key = bucketKey(row.tapped_at, granularity);
    tapCounts.set(key, (tapCounts.get(key) ?? 0) + 1);
  }
  const series: DailyPoint[] = [];
  for (let i = windowSize - 1; i >= 0; i--) {
    const key = bucketKey(advance(now, granularity, -i).toISOString(), granularity);
    series.push({ date: key, pv: counts.get(key) ?? 0, uu: visitors.get(key)?.size ?? 0, taps: tapCounts.get(key) ?? 0 });
  }
  return series;
}

function changePercent(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function summarize(views: ViewRow[], taps: TapRow[], windowSize: number, granularity: Granularity): AnalyticsSummary {
  const now = new Date();
  const currentStartIso = truncateToUnit(advance(now, granularity, -(windowSize - 1)), granularity).toISOString();
  const isCurrent = (iso: string) => new Date(iso).toISOString() >= currentStartIso;

  const currentViews = views.filter((r) => isCurrent(r.viewed_at));
  const previousViews = views.filter((r) => !isCurrent(r.viewed_at));
  const currentTaps = taps.filter((r) => isCurrent(r.tapped_at));
  const previousTaps = taps.filter((r) => !isCurrent(r.tapped_at));

  const pv = currentViews.length;
  const uu = new Set(currentViews.map((r) => r.device_id)).size;
  const previous = {
    pv: previousViews.length,
    uu: new Set(previousViews.map((r) => r.device_id)).size,
    taps: previousTaps.length,
  };

  return {
    pv,
    uu,
    taps: currentTaps.length,
    pvChangePercent: changePercent(pv, previous.pv),
    uuChangePercent: changePercent(uu, previous.uu),
    tapsChangePercent: changePercent(currentTaps.length, previous.taps),
    previous,
    daily: buildSeries(currentViews, currentTaps, windowSize, now, granularity),
  };
}

function windowStartIso(windowSize: number, granularity: Granularity): string {
  const currentStart = truncateToUnit(advance(new Date(), granularity, -(windowSize - 1)), granularity);
  // 直前期間との比較のため、もう1期間分さかのぼった時点から取得する
  return advance(currentStart, granularity, -windowSize).toISOString();
}

/**
 * Supabase(PostgREST)は1回の取得を既定で1000行までに切り詰める。行数が増えても
 * 集計が黙って頭打ちにならないよう、1000行ずつ全件を読み切る。
 */
const PAGE_SIZE = 1000;
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) {
      console.error('[analytics] fetch failed', error.message);
      break;
    }
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

function fetchViews(client: SupabaseClient<Database>, sinceIso: string, siteId?: string): Promise<ViewRow[]> {
  return fetchAll<ViewRow>((from, to) => {
    let q = client.from('page_views').select('device_id, viewed_at').gte('viewed_at', sinceIso);
    if (siteId) q = q.eq('site_id', siteId);
    return q.order('id', { ascending: true }).range(from, to);
  });
}

function fetchTaps(client: SupabaseClient<Database>, sinceIso: string, siteId?: string): Promise<TapRow[]> {
  return fetchAll<TapRow>((from, to) => {
    let q = client.from('link_taps').select('tapped_at').gte('tapped_at', sinceIso);
    if (siteId) q = q.eq('site_id', siteId);
    return q.order('id', { ascending: true }).range(from, to);
  });
}

async function siteSummary(client: SupabaseClient<Database>, siteId: string, windowSize: number, granularity: Granularity) {
  const since = windowStartIso(windowSize, granularity);
  const [views, taps] = await Promise.all([fetchViews(client, since, siteId), fetchTaps(client, since, siteId)]);
  return summarize(views, taps, windowSize, granularity);
}

/**
 * 指定したサイトのPV/UU/タップ数を日単位(日本時間)で集計する(過去days日と、その直前days日を比較)。
 * 呼び出し元(ページ所有者用は認証済みクライアント、管理者用はService Roleクライアント)で
 * アクセス制御を行うこと。
 */
export async function getSiteAnalytics(
  client: SupabaseClient<Database>,
  siteId: string,
  days: 7 | 30
): Promise<AnalyticsSummary> {
  return siteSummary(client, siteId, days, 'day');
}

/** 指定したサイトのPV/UU/タップ数を時間単位で集計する(既定は過去24時間) */
export async function getSiteAnalyticsHourly(
  client: SupabaseClient<Database>,
  siteId: string,
  hours: number = 24
): Promise<AnalyticsSummary> {
  return siteSummary(client, siteId, hours, 'hour');
}

async function globalAnalytics(
  admin: SupabaseClient<Database>,
  windowSize: number,
  granularity: Granularity
): Promise<AnalyticsSummary & { siteCount: number; userCount: number }> {
  const since = windowStartIso(windowSize, granularity);
  const [views, taps, { count: siteCount }, userRows] = await Promise.all([
    fetchViews(admin, since),
    fetchTaps(admin, since),
    admin.from('sites').select('id', { count: 'exact', head: true }),
    fetchAll<{ user_id: string }>((from, to) => admin.from('sites').select('user_id').order('id').range(from, to)),
  ]);

  const summary = summarize(views, taps, windowSize, granularity);
  const userCount = new Set(userRows.map((r) => r.user_id)).size;

  return { ...summary, siteCount: siteCount ?? 0, userCount };
}

/** 管理者向け: 全サイト合算のPV/UU/タップ数を日単位で集計する(Service Roleクライアント専用) */
export async function getGlobalAnalytics(
  admin: SupabaseClient<Database>,
  days: 7 | 30
): Promise<AnalyticsSummary & { siteCount: number; userCount: number }> {
  return globalAnalytics(admin, days, 'day');
}

/** 管理者向け: 全サイト合算のPV/UU/タップ数を時間単位で集計する(既定は過去24時間) */
export async function getGlobalAnalyticsHourly(
  admin: SupabaseClient<Database>,
  hours: number = 24
): Promise<AnalyticsSummary & { siteCount: number; userCount: number }> {
  return globalAnalytics(admin, hours, 'hour');
}
