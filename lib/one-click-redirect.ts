/**
 * TikTok Lite 招待リンクの「ワンクリック化」専用の URL ビルダ。
 *
 * 目的: lite.tiktok.com/t/<code> を 1 ホップだけ展開して招待LPのクエリから
 * share_page_data 等を取り出し、LP を経由せず直接ストアまで行ける
 * AppsFlyer OneLink URL を組み立てる(report.md §4 追記の実測で通った組成)。
 *
 * LP の HTML は読まない(SSR量がリクエストごとに揺れて不安定 / lite_redirect 経由だと
 * af_dp の再エンコードが壊れやすい)。短縮→LPの 302 の Location だけを使う。
 *
 * 期待する招待の種類: aid=473824 (TikTok Lite/Pro) の共有短縮 /t/<code>。
 * 他 (snssdk1233 本家、別 gameplay) は現時点では非対応。
 */

const SHORT_HOST_RE = /^https:\/\/lite\.tiktok\.com\/t\/[A-Za-z0-9_-]+\/?$/i;
const LP_URL_PREFIX = 'https://www.tiktok.com/ug/incentive/share/pro_scan_code';

// AppsFlyer OneLink: TikTok Lite/Pro (aid 473824) 用の決め打ち。
// report.md §2 と §4 で実測。本家 TikTok (aid 1233) 用の snssdk1233.onelink.me/bIdt とは別。
const ONELINK_URL = 'https://snssdk473824.onelink.me/EGgf';
const SCHEME_BASE = 'snssdk473824://webview';
const INAPP_LANDING = 'https://inapp.tiktokv.com/falcon/incentive_campaign/gold_coin.html';

// 1 ホップだけ 302 を追いかけるのに使う UA。lite.tiktok.com はクローキングを
// していないので何でも同じ 302 を返すが、ごく一般的なモバイル UA にしておく。
const IOS_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FETCH_TIMEOUT_MS = 5000;

export function isTikTokLiteShortInvite(raw: string): boolean {
  return SHORT_HOST_RE.test(raw.trim());
}

export function isTikTokLiteInviteLp(raw: string): boolean {
  return raw.trim().startsWith(LP_URL_PREFIX);
}

async function fetchLocation(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      headers: { 'user-agent': IOS_UA, accept: 'text/html,application/xhtml+xml' },
      signal: ctrl.signal,
    });
    if (res.status < 300 || res.status >= 400) {
      throw new Error(`短縮リンクが 302 を返しませんでした (HTTP ${res.status})。`);
    }
    const loc = res.headers.get('location');
    if (!loc) throw new Error('短縮リンクに Location ヘッダがありません。');
    return loc;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * LP の URL 文字列から、ワンクリック OneLink の組み立てに必要なパラメータを
 * 生のクエリ文字列として取り出す。share_page_data は `+` と `%2F` を含む Base64
 * なので、`URLSearchParams.get()` でデコードされた値を使い、後続の build で
 * もう一度エンコードして戻す(URL ごとに 1 段ずつの正しいエンコードに揃える)。
 */
function extractLpParams(lpUrl: string): {
  sharePageData: string;
  incPid: string;
  gdLabel: string;
  mediaSource: string;
  enterFrom: string;
  gameplay: string;
  shareAppId: string;
  shareTime: string;
  shareRegion: string;
  d: string;
} {
  const u = new URL(lpUrl);
  if (!u.toString().startsWith(LP_URL_PREFIX)) {
    throw new Error('展開先が TikTok の招待LPではありませんでした。');
  }
  const sharePageData = u.searchParams.get('share_page_data');
  if (!sharePageData) {
    throw new Error('招待LPのクエリに share_page_data が見つかりませんでした。');
  }
  const incPid =
    u.searchParams.get('inc_pid') || 'coin_referral_onelink_scan_code_support_mentor';
  return {
    sharePageData,
    incPid,
    gdLabel: u.searchParams.get('gd_label') || '',
    mediaSource: u.searchParams.get('media_source') || incPid,
    enterFrom: u.searchParams.get('enter_from') || 'scan_code',
    gameplay: u.searchParams.get('gameplay') || 'scan_code_support',
    shareAppId: u.searchParams.get('share_app_id') || u.searchParams.get('aid') || '473824',
    shareTime: u.searchParams.get('share_time') || '',
    shareRegion: u.searchParams.get('share_region') || '',
    d: u.searchParams.get('_d') || '',
  };
}

/**
 * inapp 用の gold_coin.html URL を組み立てる(LP の中で JS が CTA に仕込むのと
 * 同じ形。share_page_data をこの URL のクエリに戻す)。
 */
function buildInappLandingUrl(p: ReturnType<typeof extractLpParams>): string {
  const u = new URL(INAPP_LANDING);
  u.searchParams.set('share_page_data', p.sharePageData);
  u.searchParams.set('inc_pid', p.incPid);
  u.searchParams.set('enter_from', p.enterFrom);
  u.searchParams.set('gameplay', p.gameplay);
  if (p.gdLabel) u.searchParams.set('gd_label', p.gdLabel);
  if (p.mediaSource) u.searchParams.set('media_source', p.mediaSource);
  if (p.shareAppId) u.searchParams.set('share_app_id', p.shareAppId);
  if (p.shareTime) u.searchParams.set('share_time', p.shareTime);
  if (p.shareRegion) u.searchParams.set('share_region', p.shareRegion);
  if (p.d) u.searchParams.set('_d', p.d);
  return u.toString();
}

/** app scheme (snssdk473824://webview?url=<inapp>) */
function buildAppScheme(inappUrl: string): string {
  const params = new URLSearchParams({ url: inappUrl });
  return `${SCHEME_BASE}?${params.toString()}`;
}

/**
 * AppsFlyer OneLink URL を組み立てる。af_dp に app scheme、その scheme の中に
 * gold_coin.html URL、さらにその中に share_page_data が入る 3 層構成。
 * URLSearchParams.set は値を 1 段ずつ正しく encode するので、層ごとに
 * +/%2F の二重エンコードは発生しない。
 */
function buildOneLink(scheme: string, p: ReturnType<typeof extractLpParams>): string {
  const u = new URL(ONELINK_URL);
  u.searchParams.set('domain_source', 'tiktok');
  u.searchParams.set('af_dp', scheme);
  u.searchParams.set('pid', p.incPid);
  // 共有時のリージョン(JP 等)をキャンペーン名に反映。LP 側 c=UG_Referral_JP と同形。
  u.searchParams.set('c', `UG_Referral_${(p.shareRegion || 'JP').toUpperCase()}`);
  if (p.gdLabel) u.searchParams.set('gd_label', p.gdLabel);
  if (p.mediaSource) u.searchParams.set('media_source', p.mediaSource);
  u.searchParams.set('is_retargeting', 'true');
  u.searchParams.set('af_web_dp', 'https://www.tiktok.com');
  // Android 側の Play Install Referrer に c/pid/af_tranid を載せる既定フラグ。
  u.searchParams.set('af_android_store_csl', 't');
  return u.toString();
}

/**
 * 入力は TikTok Lite の公式短縮招待リンク(lite.tiktok.com/t/<code>)、または
 * 既に展開済みの招待LP URL(www.tiktok.com/ug/incentive/share/pro_scan_code?...)。
 * ワンクリックで AppStore/Play へ落ちる OneLink URL を返す。
 */
export async function buildOneClickInviteOneLink(raw: string): Promise<string> {
  const input = (raw || '').trim();
  if (!input) throw new Error('招待リンクが空です。');

  let lpUrl: string;
  if (isTikTokLiteShortInvite(input)) {
    lpUrl = await fetchLocation(input);
    if (!lpUrl.startsWith(LP_URL_PREFIX)) {
      throw new Error('短縮リンクの展開先が TikTok の招待LPではありませんでした。');
    }
  } else if (isTikTokLiteInviteLp(input)) {
    lpUrl = input;
  } else {
    throw new Error('TikTok Lite の公式短縮招待リンク(lite.tiktok.com/t/...)または招待LPのURLを入力してください。');
  }

  const params = extractLpParams(lpUrl);
  const inapp = buildInappLandingUrl(params);
  const scheme = buildAppScheme(inapp);
  return buildOneLink(scheme, params);
}
