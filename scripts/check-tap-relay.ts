import assert from 'node:assert/strict';

/**
 * /t/[slug] サーバーリレーの検証スタブ。実行時にSupabaseを呼ばず、route内の
 * 「h= 検証」ロジックだけを純粋関数として模倣してテストする。
 *
 * ここで検証するのは次の仕様:
 *  - 既知の候補(site.tiktokUrl / owner default_redirect_url / prize_url)と完全一致したら h= を採用。
 *  - 一致しなくても、ホストが onelink.me / tiktokv.com / tiktok.com / apps.apple.com / play.google.com
 *    のいずれかなら採用(招待トラッキングを 1 バイトも触らず 302 で素通しするため)。
 *  - 上記いずれも満たさなければフォールバック(realUrl)へ 302。
 *  - h=未指定もフォールバックへ 302。
 */
const TRUSTED_TAP_DESTINATION_HOST = /^(?:(?:[a-z0-9-]+\.)?onelink\.me|(?:[a-z0-9-]+\.)?tiktokv\.com|(?:[a-z0-9-]+\.)?tiktok\.com|apps\.apple\.com|play\.google\.com)$/i;

function parseHttpsUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

function pickDestination(hRaw: string | null, candidates: Set<string>, fallback: string | null): string | null {
  if (hRaw) {
    if (candidates.has(hRaw)) return hRaw;
    const parsed = parseHttpsUrl(hRaw);
    if (parsed && TRUSTED_TAP_DESTINATION_HOST.test(parsed.hostname)) return parsed.toString();
  }
  return fallback;
}

const ONE_LINK = 'https://snssdk473824.onelink.me/4P4E?domain_source=tiktok&af_dp=snssdk473824%3A%2F%2Fwebview';
const ONE_LINK_EGGF = 'https://snssdk473824.onelink.me/EGgf?x=1';
const APP_STORE = 'https://apps.apple.com/jp/app/id6447160980';
const PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.ss.android.ugc.tiktok.lite';
const USER_REAL_URL = 'https://snssdk473824.onelink.me/4P4E?stored';
const FALLBACK = USER_REAL_URL;
const CANDIDATES = new Set<string>([USER_REAL_URL]);

// 既知の候補と完全一致 → そのまま
assert.equal(pickDestination(USER_REAL_URL, CANDIDATES, FALLBACK), USER_REAL_URL, '候補と完全一致なら h= を採用');

// 候補と不一致でも OneLink host なら採用(ワンクリック化再生成で URL が微妙に変わった時でも 302 し続ける)
assert.equal(pickDestination(ONE_LINK, CANDIDATES, FALLBACK), ONE_LINK, 'onelink.me は不一致でも採用する');
assert.equal(pickDestination(ONE_LINK_EGGF, CANDIDATES, FALLBACK), ONE_LINK_EGGF, 'onelink.me は path を問わず採用');

// 招待/ストアの信頼ホストは採用
assert.equal(pickDestination(APP_STORE, CANDIDATES, FALLBACK), APP_STORE, 'apps.apple.com は採用');
assert.equal(pickDestination(PLAY_STORE, CANDIDATES, FALLBACK), PLAY_STORE, 'play.google.com は採用');
assert.equal(pickDestination('https://www.tiktokv.com/lite_redirect/?x=1', CANDIDATES, FALLBACK), 'https://www.tiktokv.com/lite_redirect/?x=1', 'tiktokv.com(Universal Link host)は採用');
assert.equal(pickDestination('https://www.tiktok.com/@user', CANDIDATES, FALLBACK), 'https://www.tiktok.com/@user', 'tiktok.com は採用');

// open redirect は拒否してフォールバックへ
assert.equal(pickDestination('https://evil.example.com/steal', CANDIDATES, FALLBACK), FALLBACK, '任意サイトは拒否、realUrl にフォールバック');
assert.equal(pickDestination('javascript:alert(1)', CANDIDATES, FALLBACK), FALLBACK, 'javascript: は拒否');
assert.equal(pickDestination('data:text/html,<script>', CANDIDATES, FALLBACK), FALLBACK, 'data: は拒否');

// 偽装ホスト(サブドメイン詐称)は拒否
assert.equal(pickDestination('https://onelink.me.evil.com/4P4E', CANDIDATES, FALLBACK), FALLBACK, 'onelink.me.evil.com は拒否');
assert.equal(pickDestination('https://evil.com/onelink.me/4P4E', CANDIDATES, FALLBACK), FALLBACK, 'パスに onelink.me が入るだけのURLは拒否');

// h= 未指定は realUrl フォールバック
assert.equal(pickDestination(null, CANDIDATES, FALLBACK), FALLBACK, 'h= 未指定時は realUrl');
assert.equal(pickDestination('', CANDIDATES, FALLBACK), FALLBACK, 'h= 空文字は realUrl');

// fallback も無ければ null(呼び出し側で 404 を返す)
assert.equal(pickDestination(null, new Set(), null), null, 'どれも無ければ null');

console.log('✅ tap relay destination validation checks passed');
