/**
 * 本家 TikTok (aid=1180, com.ss.iphone.ugc.Ame, Android com.ss.android.ugc.trill)
 * の招待リンクのワンクリック化。
 *
 * ## 2026-12-21 ONECLICK_REPORT.md に基づく再実装
 *
 * レポートで判明した事実:
 * - 招待トークン `share_page_data` は**短縮コードの 302 Location** に平文で入っている。
 *   LP HTML(`pro_scan_code`)を取得する必要が無い。
 * - 下流エンドポイント(`/t_only_redirect/`, `onelink.me/BAuo`)は LP 表示の証跡
 *   (ttwid, wid, 表示ログ, impression 先行登録)を一切要求しない。
 * - `wid` は LP 埋め込み JSON 発行だが**無しでも遷移とトークン運搬は成立**。
 * - 実際の CTA が叩く形は:
 *     `https://www.tiktokv.com/t_only_redirect/
 *       ?redirect_url=<scheme>
 *       &short_dl=<OneLink URL(af_dp は空)>
 *       &decode_once=1`
 *   クエリ名は `dl=` ではなく `short_dl=`。`af_dp` は空で、サーバーが
 *   `decode_once=1` のとき `redirect_url` から scheme を補完する。
 * - redirect_url の scheme は `snssdkonly1180://roma_redirect/?params_url=<痩せ LP>&spark_page=scan_code&share_page_data=<>&...`
 *   (Smart App Banner の `webview?url=scan_code` とは別経路。使うのは roma_redirect)。
 * - `/t_only_redirect/*` は www.tiktokv.com の AASA で **本家(com.ss.iphone.ugc.Ame) のみ** が claim
 *   するので、既インストールの本家が Universal Link で起動し Lite にフォールバックしない。
 *
 * ## 処理
 * 1. 短縮(`www.tiktok.com/d/2/<code>/`)なら 1 段 302 を追って pro_scan_code LP URL を得る。
 *    LP HTML は取得しない。
 * 2. LP URL の query から `share_page_data` / `inc_pid` / `gd_label` / `wid`(あれば)等を抜く。
 * 3. 痩せ版 LP URL を params_url として roma_redirect scheme を組む。
 * 4. OneLink(`snssdk1180.onelink.me/BAuo`)を `af_dp=`(空) + pid + c + wid + JP ストア固定で組む。
 * 5. `tiktokv.com/t_only_redirect/?redirect_url=<scheme>&short_dl=<OneLink>&decode_once=1` で包む。
 */

const LAUNCH_ORIGIN = 'https://www.tiktokv.com';
const LAUNCH_PATH = '/t_only_redirect/';
const ONELINK_HOST = 'snssdk1180.onelink.me';
const ONELINK_PATH = '/BAuo';
const MAIN_SCHEME_PROTOCOL = 'snssdkonly1180:';
const MAIN_SCHEME_BASE = 'snssdkonly1180://roma_redirect/';
const MAIN_AID = '1180';
const MAIN_IOS_APP_ID = '1235601864';
const MAIN_ANDROID_PACKAGE = 'com.ss.android.ugc.trill';
const IOS_STORE_JP = `https://apps.apple.com/jp/app/id${MAIN_IOS_APP_ID}`;
const ANDROID_STORE_JP = `https://play.google.com/store/apps/details?id=${MAIN_ANDROID_PACKAGE}`;
const CAMPAIGN = 'UG_Referral_JP';
const INVITE_LP_PATH = '/ug/incentive/share/pro_scan_code';
const SPARK_PAGE = 'scan_code';

const IOS_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FETCH_TIMEOUT_MS = 8000;

// -----------------------------------------------------------------------------
// 判定(呼び出し側のガード用)
// -----------------------------------------------------------------------------

function parseHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u;
  } catch {
    return null;
  }
}

/** 本家 TikTok 公式の短縮招待リンク(`https://www.tiktok.com/d/2/<code>/`) */
export function isTikTokMainInviteShortLink(raw: string): boolean {
  const u = parseHttpUrl(raw);
  return (
    !!u &&
    u.protocol === 'https:' &&
    /^(www\.)?tiktok\.com$/i.test(u.hostname) &&
    !u.username &&
    !u.password &&
    !u.port &&
    /^\/d\/2\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)
  );
}

/** 展開済み招待 LP で aid=1180 or share_app_id=1180 を持つもの */
export function isTikTokMainInviteLp(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    /(^|\.)tiktok\.com$/i.test(url.hostname) &&
    url.pathname === INVITE_LP_PATH &&
    (url.searchParams.get('aid') === MAIN_AID ||
      url.searchParams.get('share_app_id') === MAIN_AID) &&
    !!url.searchParams.get('share_page_data')
  );
}

// -----------------------------------------------------------------------------
// 302 で展開(HTML は取らない。Location の URL だけ)
// -----------------------------------------------------------------------------

async function follow302ToLp(shortUrl: string): Promise<URL> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(shortUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': IOS_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'ja-JP,ja;q=0.9',
      },
    });
  } finally {
    clearTimeout(timer);
  }
  if (res.status !== 301 && res.status !== 302 && res.status !== 303 && res.status !== 307 && res.status !== 308) {
    throw new Error(`招待短縮の 302 展開に失敗(status=${res.status})`);
  }
  const loc = res.headers.get('location');
  if (!loc) throw new Error('招待短縮に Location ヘッダが無い');
  let abs: URL;
  try {
    abs = new URL(loc, shortUrl);
  } catch {
    throw new Error('招待短縮の Location が URL として不正');
  }
  if (!isTikTokMainInviteLp(abs)) {
    throw new Error('展開先が本家 TikTok 招待 LP ではない');
  }
  return abs;
}

// -----------------------------------------------------------------------------
// 招待トークンの抽出
// -----------------------------------------------------------------------------

export interface MainInviteTokens {
  /** 招待トークン(spt2_... 271 文字前後)。必須 */
  sharePageData: string;
  /** `coin_referral_onelink_scan_code_support_mentor` 等。必須(通常固定だが LP の値を優先) */
  incPid: string;
  /** `click_wap_coin_scan_code_support_mentor` 等。必須 */
  gdLabel: string;
  /** LP URL(302 展開 or そのまま)。痩せ params_url を組むのに使う */
  lpUrl: URL;
  /** あれば使う(無しでもトラッキング成立。レポート検証済み) */
  wid?: string;
}

export function extractMainInviteTokens(lpUrl: URL): MainInviteTokens | null {
  const sharePageData = lpUrl.searchParams.get('share_page_data');
  const incPid = lpUrl.searchParams.get('inc_pid');
  const gdLabel = lpUrl.searchParams.get('gd_label');
  if (!sharePageData || !incPid || !gdLabel) return null;
  // トークン形式(spt2_ または類似の base64url 風)の最低限の衛生検査
  if (!/^[A-Za-z0-9_\-]{40,512}$/.test(sharePageData)) return null;
  const wid = lpUrl.searchParams.get('wid');
  const tokens: MainInviteTokens = { sharePageData, incPid, gdLabel, lpUrl };
  if (wid && /^\d{10,25}$/.test(wid)) tokens.wid = wid;
  return tokens;
}

// -----------------------------------------------------------------------------
// 痩せ版 LP URL(scheme の params_url 用)
// -----------------------------------------------------------------------------

/**
 * scheme の `params_url` に入れる痩せ LP URL を組む。
 * レポート 5.1 節: 実際の CTA は params_url に `enter_from` / `inc_target_url` /
 * `is_inc_roma` / `utm_campaign` / `utm_source` 程度まで絞ったものを入れている。
 * share_page_data はこちらには入れず、scheme のトップレベルパラメータとして出す。
 */
function buildThinParamsUrl(lpUrl: URL): string {
  const keep = new Set([
    'enter_from',
    'inc_target_url',
    'is_inc_roma',
    'utm_campaign',
    'utm_source',
    'aid',
    'share_app_id',
    'share_region',
    'region',
  ]);
  const thin = new URL(`https://${lpUrl.hostname}${lpUrl.pathname}`);
  for (const [k, v] of lpUrl.searchParams.entries()) {
    if (keep.has(k)) thin.searchParams.set(k, v);
  }
  if (!thin.searchParams.has('aid')) thin.searchParams.set('aid', MAIN_AID);
  return thin.toString();
}

// -----------------------------------------------------------------------------
// scheme / OneLink / 中継の組み立て
// -----------------------------------------------------------------------------

/**
 * `snssdkonly1180://roma_redirect/?params_url=<痩せ LP>&spark_page=scan_code
 *   &share_page_data=<>&inc_pid=<>&gd_label=<>&incentive_redirect=1[&wid=<>]`
 */
function buildMainScheme(tokens: MainInviteTokens): string {
  const q = new URLSearchParams();
  q.set('params_url', buildThinParamsUrl(tokens.lpUrl));
  q.set('spark_page', SPARK_PAGE);
  q.set('share_page_data', tokens.sharePageData);
  q.set('inc_pid', tokens.incPid);
  q.set('gd_label', tokens.gdLabel);
  q.set('incentive_redirect', '1');
  if (tokens.wid) q.set('wid', tokens.wid);
  return `${MAIN_SCHEME_BASE}?${q.toString()}`;
}

/**
 * `https://snssdk1180.onelink.me/BAuo?domain_source=tiktok&af_dp=&pid=<>&c=UG_Referral_JP
 *   &is_retargeting=true&media_source=<>&gd_label=<>&af_ios_url=<JP>&af_android_url=<trill>
 *   &af_android_store_csl=t&af_web_dp=https://www.tiktok.com[&wid=<>]`
 * af_dp は**空**。サーバーが `decode_once=1` 中継経由で redirect_url から補完する。
 */
function buildMainOneLink(tokens: MainInviteTokens): string {
  const u = new URL(`https://${ONELINK_HOST}${ONELINK_PATH}`);
  u.searchParams.set('domain_source', 'tiktok');
  u.searchParams.set('af_dp', ''); // 空: /t_only_redirect/ 中継がサーバーで補完
  u.searchParams.set('pid', tokens.incPid);
  u.searchParams.set('c', CAMPAIGN);
  u.searchParams.set('is_retargeting', 'true');
  u.searchParams.set('media_source', tokens.incPid);
  u.searchParams.set('gd_label', tokens.gdLabel);
  u.searchParams.set('af_ios_url', IOS_STORE_JP);
  u.searchParams.set('af_android_url', ANDROID_STORE_JP);
  u.searchParams.set('af_android_store_csl', 't');
  u.searchParams.set('af_web_dp', 'https://www.tiktok.com');
  if (tokens.wid) u.searchParams.set('wid', tokens.wid);
  return u.toString();
}

/**
 * `https://www.tiktokv.com/t_only_redirect/?redirect_url=<scheme>&short_dl=<OneLink>&decode_once=1`
 */
export function buildOfficialTikTokMainLaunchUrl(tokens: MainInviteTokens): string {
  const scheme = buildMainScheme(tokens);
  const oneLink = buildMainOneLink(tokens);
  const u = new URL(`${LAUNCH_ORIGIN}${LAUNCH_PATH}`);
  u.searchParams.set('redirect_url', scheme);
  u.searchParams.set('short_dl', oneLink);
  u.searchParams.set('decode_once', '1');
  return u.toString();
}

// -----------------------------------------------------------------------------
// 検証(組み立てた URL が仕様どおりか)
// -----------------------------------------------------------------------------

export function validateOfficialTikTokMainLaunchUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.origin !== LAUNCH_ORIGIN) return false;
  if (u.pathname !== LAUNCH_PATH) return false;
  if (u.searchParams.get('decode_once') !== '1') return false;

  const redirectUrl = u.searchParams.get('redirect_url');
  if (!redirectUrl || !redirectUrl.startsWith(MAIN_SCHEME_BASE)) return false;
  // scheme は roma_redirect 形で、share_page_data と spark_page を持つ
  try {
    const schemeQ = new URL(redirectUrl.replace(MAIN_SCHEME_PROTOCOL, 'https:'));
    if (schemeQ.searchParams.get('spark_page') !== SPARK_PAGE) return false;
    const spd = schemeQ.searchParams.get('share_page_data');
    if (!spd || !/^[A-Za-z0-9_\-]{40,512}$/.test(spd)) return false;
    if (!schemeQ.searchParams.get('inc_pid')) return false;
  } catch {
    return false;
  }

  const shortDl = u.searchParams.get('short_dl');
  if (!shortDl) return false;
  let dlUrl: URL;
  try {
    dlUrl = new URL(shortDl);
  } catch {
    return false;
  }
  if (dlUrl.protocol !== 'https:') return false;
  if (dlUrl.hostname !== ONELINK_HOST) return false;
  if (dlUrl.pathname !== ONELINK_PATH) return false;
  // af_dp は空
  if ((dlUrl.searchParams.get('af_dp') ?? '') !== '') return false;
  if (dlUrl.searchParams.get('c') !== CAMPAIGN) return false;
  if (dlUrl.searchParams.get('af_ios_url') !== IOS_STORE_JP) return false;
  if (dlUrl.searchParams.get('af_android_url') !== ANDROID_STORE_JP) return false;
  if (!dlUrl.searchParams.get('pid')) return false;

  return true;
}

// -----------------------------------------------------------------------------
// リゾルバ(短縮 or LP の文字列 → launchUrl)
// -----------------------------------------------------------------------------

export interface MainInviteResolution {
  /** 302 展開後の pro_scan_code LP URL */
  landingUrl: string;
  /** 組み立てた中継 URL(本家 Universal Link 発火対象) */
  launchUrl: string;
  /** 抽出したトークン一式 */
  tokens: MainInviteTokens;
}

export async function resolveOfficialTikTokMainInviteUrl(
  raw: string,
): Promise<MainInviteResolution> {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('招待リンクが空です。');

  let lpUrl: URL;
  if (isTikTokMainInviteShortLink(trimmed)) {
    lpUrl = await follow302ToLp(trimmed);
  } else {
    const parsed = parseHttpUrl(trimmed);
    if (!parsed || !isTikTokMainInviteLp(parsed)) {
      throw new Error('本家 TikTok 招待リンク(短縮 or LP)ではありません。');
    }
    lpUrl = parsed;
  }

  const tokens = extractMainInviteTokens(lpUrl);
  if (!tokens) {
    throw new Error('招待 LP URL から share_page_data / inc_pid / gd_label を抽出できませんでした。');
  }

  const launchUrl = buildOfficialTikTokMainLaunchUrl(tokens);
  if (!validateOfficialTikTokMainLaunchUrl(launchUrl)) {
    throw new Error('組み立てた t_only_redirect URL が内部検証で不正と判定されました。');
  }

  return { landingUrl: lpUrl.toString(), launchUrl, tokens };
}
