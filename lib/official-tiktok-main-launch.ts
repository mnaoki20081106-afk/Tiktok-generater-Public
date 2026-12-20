/**
 * 本家 TikTok(aid=1180, com.ss.iphone.ugc.Ame, Android com.ss.android.ugc.trill)の
 * 招待リンク専用の URL ビルダ。
 *
 * ## TikTok Lite(aid=473824)との違い
 *
 * Lite 招待(`lib/official-lite-launch.ts`)は LP HTML に `universal-data` JSON と
 * SSR 済みの `<a href>` が入っていて、TikTok が組み立てた完成形 URL をそのまま
 * 使える。本家(aid=1180)の pro_scan_code LP はそれが無く、CTA は JS が
 * runtime で生成する。SSR された完成形は 1 つだけ:
 *
 *   <meta name="apple-itunes-app" content="app-id=1235601864,
 *     app-argument=snssdkonly1180://webview?url=scan_code?...&wid=<実際の wid>&..."/>
 *
 * この `app-argument` は、本家アプリを既にインストール済みの iPhone が LP を開いたとき
 * にページ上部の Smart App Banner が叩く scheme。TikTok サーバーが埋め込んでいるので
 * `wid`(リクエストごとに発行される 19 桁)と `share_page_data` が正しい値で入っている。
 * ワンクリック化の af_dp にはこれを**組み立て直さず**そのまま入れる。
 *
 * ## 返す URL の形
 *
 * pro_scan_code.dc6ed5f4.js の `Rg` 関数が吐くのと同じ中継形式:
 *
 *   https://www.tiktokv.com/t_only_redirect/
 *     ?redirect_url=<app-argument(そのまま)>
 *     &dl=<OneLink URL(af_dp に app-argument を 1 段エンコードで載せる)>
 *     &decode_once=1
 *
 * - `/t_only_redirect/*` は `www.tiktokv.com` の AASA で本家 TikTok
 *   (`com.ss.iphone.ugc.Ame`)**のみ** が claim。既インストール時は Universal Link が
 *   本家にだけ発火し、TikTok Lite(別アプリ)や Pro にはフォールバックしない。
 * - 未インストールは Safari が開き、サーバーが 302 で `dl=` の OneLink へ。
 *   `af_ios_url` / `af_android_url` を JP ストア固定にして AppsFlyer の geo
 *   ルーティング(US/MY にずれる)を無効化する。
 *
 * ## 招待者トラッキング
 *
 * `share_page_data`(spt2_... 271 文字)と `wid` は Smart App Banner の
 * app-argument から1バイトも変えずに運ぶ。OneLink 側の wid/pid/c/gd_label も
 * LP クエリからコピーする(wid は Smart App Banner と同じ値)。初回起動時に
 * AppsFlyer SDK がクリックと照合し、サーバーが share_page_data を検証して招待成立。
 */

const LAUNCH_ORIGIN = 'https://www.tiktokv.com';
const LAUNCH_PATH = '/t_only_redirect/';
const ONELINK_HOST = 'snssdk1180.onelink.me';
const ONELINK_PATH = '/BAuo';
const MAIN_SCHEME_PROTOCOL = 'snssdkonly1180:';
const MAIN_AID = '1180';
const MAIN_IOS_APP_ID = '1235601864';
const MAIN_ANDROID_PACKAGE = 'com.ss.android.ugc.trill';
const IOS_STORE_JP = `https://apps.apple.com/jp/app/id${MAIN_IOS_APP_ID}`;
const ANDROID_STORE_JP = `https://play.google.com/store/apps/details?id=${MAIN_ANDROID_PACKAGE}`;
const CAMPAIGN = 'UG_Referral_JP';
const INVITE_LP_PATH = '/ug/incentive/share/pro_scan_code';

const IOS_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const FETCH_TIMEOUT_MS = 8000;
const MAX_HTML_BYTES = 4 * 1024 * 1024; // LP は実測 131 KB〜1.4 MB

// -----------------------------------------------------------------------------
// 入力判定(呼び出し側のガード用)
// -----------------------------------------------------------------------------

/** 本家 TikTok 公式の短縮招待リンク(`https://www.tiktok.com/d/2/<code>/`)か。 */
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

/** 展開済み招待 LP で aid=1180 or share_app_id=1180 を持つものか。 */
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
// LP HTML からの抽出
// -----------------------------------------------------------------------------

/** HTML 属性値を名前で取り出す(クオート有無両対応)。 */
function htmlAttribute(tag: string, name: string): string | null {
  const re = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const m of tag.matchAll(re)) {
    if (m[1].toLowerCase() === name) return m[2] ?? m[3] ?? m[4] ?? '';
  }
  return null;
}

/** &amp; などの HTML エンティティだけ復元、URL の percent-encode は保持する。 */
function decodeHtmlAttribute(value: string): string {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, (ent) => {
    const named: Record<string, string> = {
      '&amp;': '&',
      '&quot;': '"',
      '&apos;': "'",
      '&lt;': '<',
      '&gt;': '>',
    };
    if (named[ent.toLowerCase()]) return named[ent.toLowerCase()];
    const hex = ent[2].toLowerCase() === 'x';
    const code = Number.parseInt(ent.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ent;
  });
}

function parseHttpUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

export interface MainLaunchArtifacts {
  /** `app-argument` の値(snssdkonly1180:// から始まる)。本家アプリが呼ばれたときに受け取る scheme。 */
  appArgument: string;
  /** Smart App Banner の `app-id`(常に 1235601864 のはず)。 */
  iosAppId: string;
  /** Smart App Banner の app-argument に入っていた `wid`(サーバー発行、19 桁)。 */
  wid: string;
  /** app-argument の中の `share_page_data`(トラッキングの要)。 */
  sharePageData: string;
  /** その他 OneLink 側にも載せる必要がある招待パラメータ。 */
  incPid: string;
  gdLabel: string;
  mediaSource: string;
}

/**
 * LP HTML の `<meta name="apple-itunes-app">` から app-argument を抜き、必要な
 * 招待パラメータ(wid / share_page_data / inc_pid / gd_label / media_source)を取り出す。
 *
 * app-argument の形式(実測):
 *   snssdkonly1180://webview?url=scan_code?<N 個のクエリ>&target_handler=incentive_campaign&...
 *
 * `url=scan_code?...` の "?" は URL としては不正な生の `?` で、percent-encode すると
 * アプリ側がパースを変えて壊れる。そのため **1 バイトも変えず**にそのまま使う。
 * パラメータだけは URL パースで拾う必要があるので、`?` 以降を強引に切り出す。
 */
export function extractMainLaunchArtifacts(html: string): MainLaunchArtifacts | null {
  const metaMatch = html.match(
    /<meta\b[^>]*name=["']apple-itunes-app["'][^>]*>/i,
  );
  if (!metaMatch) return null;
  const content = htmlAttribute(metaMatch[0], 'content');
  if (!content) return null;
  const decoded = decodeHtmlAttribute(content);

  // content="app-id=1235601864, app-argument=snssdkonly1180://..."
  const appIdMatch = decoded.match(/\bapp-id\s*=\s*(\d+)/i);
  const appArgMatch = decoded.match(/\bapp-argument\s*=\s*(.+)$/i);
  if (!appIdMatch || !appArgMatch) return null;
  const iosAppId = appIdMatch[1];
  const appArgument = appArgMatch[1].trim();
  if (iosAppId !== MAIN_IOS_APP_ID) return null;
  if (!appArgument.startsWith(MAIN_SCHEME_PROTOCOL + '//')) return null;

  // app-argument は `scheme://webview?url=scan_code?<inner>&<outer>` 形。URL パーサに
  // 食わせると `url=scan_code` までを値と見るので、`?` の位置で手動で分割して扱う。
  const qIdx = appArgument.indexOf('?');
  if (qIdx < 0) return null;
  // すべてのクエリ("url=" から目的の "incentive_redirect=1" まで)をフラットに読む。
  // `url=scan_code?a=b&c=d` 形式なので、`url=` の値部分の中にさらに & が並ぶ。
  // 1 層目の & を全部拾えば、目的のキーは必ず拾える(重複キーは最初の値を採用)。
  const flat = new Map<string, string>();
  for (const part of appArgument.slice(qIdx + 1).split('&')) {
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : '';
    let key = rawKey;
    let val = rawVal;
    try {
      key = decodeURIComponent(rawKey);
    } catch {
      /* keep raw */
    }
    try {
      val = decodeURIComponent(rawVal);
    } catch {
      /* keep raw */
    }
    if (!flat.has(key)) flat.set(key, val);
  }

  // url=scan_code?<inner>&... の "url=" 値には "scan_code?inner" が入り、そこから
  // `?` で inner を切り出せば更にパラメータが拾える。
  const urlVal = flat.get('url') || '';
  const inner = urlVal.includes('?') ? urlVal.slice(urlVal.indexOf('?') + 1) : '';
  for (const part of inner.split('&')) {
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : '';
    let key = rawKey;
    let val = rawVal;
    try {
      key = decodeURIComponent(rawKey);
    } catch {
      /* keep raw */
    }
    try {
      val = decodeURIComponent(rawVal);
    } catch {
      /* keep raw */
    }
    if (!flat.has(key)) flat.set(key, val);
  }

  const wid = flat.get('wid') || '';
  const sharePageData = flat.get('share_page_data') || '';
  const incPid = flat.get('inc_pid') || '';
  const gdLabel = flat.get('gd_label') || '';
  const mediaSource = flat.get('media_source') || incPid;

  if (!/^\d{10,25}$/.test(wid)) return null;
  if (!sharePageData || !sharePageData.startsWith('spt2_')) return null;
  if (!incPid) return null;

  return {
    appArgument,
    iosAppId,
    wid,
    sharePageData,
    incPid,
    gdLabel,
    mediaSource,
  };
}

// -----------------------------------------------------------------------------
// 最終 URL 組み立て
// -----------------------------------------------------------------------------

/** OneLink URL(`snssdk1180.onelink.me/BAuo`)を af_dp 込みで組み立てる。 */
function buildMainOneLink(artifacts: MainLaunchArtifacts): string {
  const u = new URL(`https://${ONELINK_HOST}${ONELINK_PATH}`);
  u.searchParams.set('domain_source', 'tiktok');
  u.searchParams.set('af_dp', artifacts.appArgument);
  u.searchParams.set('pid', artifacts.incPid);
  u.searchParams.set('wid', artifacts.wid);
  u.searchParams.set('c', CAMPAIGN);
  u.searchParams.set('is_retargeting', 'true');
  u.searchParams.set('af_web_dp', 'https://www.tiktok.com');
  u.searchParams.set('af_android_store_csl', 't');
  if (artifacts.gdLabel) u.searchParams.set('gd_label', artifacts.gdLabel);
  if (artifacts.mediaSource) u.searchParams.set('media_source', artifacts.mediaSource);
  // JP ストア固定(AppsFlyer の geo で US/MY にずれないように)
  u.searchParams.set('af_ios_url', IOS_STORE_JP);
  u.searchParams.set('af_android_url', ANDROID_STORE_JP);
  u.searchParams.set('af_force_deeplink', 'true');
  return u.toString();
}

/**
 * app-argument とパラメータから、最終的な `t_only_redirect/` 中継 URL を組み立てる。
 *
 * `redirect_url=<scheme>` と `dl=<OneLink>` の両方に Smart App Banner の
 * app-argument(scheme)を 1 バイトも変えずに載せる。share_page_data は scheme の
 * 中にすでに入っているので三層エンコードの問題は起きない。
 */
export function buildOfficialTikTokMainLaunchUrl(
  artifacts: MainLaunchArtifacts,
): string {
  const relay = new URL(LAUNCH_PATH, LAUNCH_ORIGIN);
  const oneLink = buildMainOneLink(artifacts);
  // URLSearchParams.set で scheme を入れると `:` `/` `?` `&` `=` が
  // percent-encode されて 1 段エンコードの形になる。これは Rg(pro_scan_code JS)の
  // 挙動と同じ。
  relay.searchParams.set('redirect_url', artifacts.appArgument);
  relay.searchParams.set('dl', oneLink);
  relay.searchParams.set('decode_once', '1');
  return relay.toString();
}

/** 保存済み URL の形式検証(再保存時にも使う)。 */
export function validateOfficialTikTokMainLaunchUrl(raw: string): boolean {
  const outer = parseHttpUrl(raw);
  if (
    !outer ||
    outer.protocol !== 'https:' ||
    outer.origin !== LAUNCH_ORIGIN ||
    outer.pathname !== LAUNCH_PATH ||
    outer.searchParams.get('decode_once') !== '1' ||
    outer.username ||
    outer.password ||
    outer.port
  )
    return false;

  const redirect = outer.searchParams.get('redirect_url') || '';
  const dl = outer.searchParams.get('dl') || '';
  if (!redirect.startsWith(MAIN_SCHEME_PROTOCOL + '//')) return false;
  const dlUrl = parseHttpUrl(dl);
  if (
    !dlUrl ||
    dlUrl.protocol !== 'https:' ||
    dlUrl.hostname !== ONELINK_HOST ||
    dlUrl.pathname !== ONELINK_PATH
  )
    return false;
  if (dlUrl.searchParams.get('c') !== CAMPAIGN) return false;
  if (dlUrl.searchParams.get('af_force_deeplink') !== 'true') return false;
  if (dlUrl.searchParams.get('af_ios_url') !== IOS_STORE_JP) return false;
  if (dlUrl.searchParams.get('af_android_url') !== ANDROID_STORE_JP) return false;
  if (!/^\d{10,25}$/.test(dlUrl.searchParams.get('wid') || '')) return false;
  return true;
}

// -----------------------------------------------------------------------------
// HTML → 最終 URL(サーバー側で呼ぶフルパイプライン)
// -----------------------------------------------------------------------------

async function fetchLpHtml(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'user-agent': IOS_USER_AGENT,
        accept: 'text/html,application/xhtml+xml',
      },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`招待LPが HTTP ${res.status} を返しました。`);
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > 0 && declared > MAX_HTML_BYTES) {
      throw new Error(`招待LPが大きすぎます(${declared} bytes)。`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_HTML_BYTES) throw new Error('招待LPが大きすぎます。');
    return new TextDecoder('utf-8').decode(buf);
  } finally {
    clearTimeout(timer);
  }
}

async function followOneRedirect(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      headers: { 'user-agent': IOS_USER_AGENT },
      signal: ctrl.signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('短縮リンクに Location ヘッダがありません。');
      return new URL(loc, url).toString();
    }
    // 既にリダイレクトされていた/follow で解決済みなら url をそのまま使う
    return url;
  } finally {
    clearTimeout(timer);
  }
}

export interface MainInviteResolution {
  landingUrl: string;
  launchUrl: string;
  artifacts: MainLaunchArtifacts;
}

/**
 * 短縮入口 or LP URL を受け取り、本家 TikTok 招待の最終 URL
 * (`tiktokv.com/t_only_redirect/?...`)まで解決する。サーバー側で呼ぶ。
 */
export async function resolveOfficialTikTokMainInviteUrl(
  raw: string,
): Promise<MainInviteResolution> {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('招待リンクが空です。');

  const input = parseHttpUrl(trimmed);
  if (!input) throw new Error('招待リンクが URL として不正です。');

  let landingUrl: string;
  if (isTikTokMainInviteShortLink(trimmed)) {
    landingUrl = await followOneRedirect(trimmed);
  } else if (isTikTokMainInviteLp(input)) {
    landingUrl = input.toString();
  } else {
    throw new Error('本家 TikTok の招待リンク(/d/2/... または aid=1180 の招待LP)ではありません。');
  }

  const lpUrl = parseHttpUrl(landingUrl);
  if (!lpUrl || !isTikTokMainInviteLp(lpUrl)) {
    throw new Error('展開先が本家 TikTok の招待LPではありません。');
  }

  const html = await fetchLpHtml(landingUrl);
  const artifacts = extractMainLaunchArtifacts(html);
  if (!artifacts) {
    throw new Error(
      '招待LPの Smart App Banner から本家 TikTok の app-argument / wid / share_page_data を取り出せませんでした。',
    );
  }

  // LP クエリと app-argument の share_page_data が同じ招待を指していることを確認する。
  if (lpUrl.searchParams.get('share_page_data') !== artifacts.sharePageData) {
    throw new Error('LP の share_page_data と Smart App Banner の share_page_data が一致しません。');
  }

  const launchUrl = buildOfficialTikTokMainLaunchUrl(artifacts);
  if (!validateOfficialTikTokMainLaunchUrl(launchUrl)) {
    throw new Error('組み立てた t_only_redirect URL が内部検証で不正と判定されました。');
  }

  return { landingUrl, launchUrl, artifacts };
}
