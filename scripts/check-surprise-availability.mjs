import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// 新しい lib/server/surprise/ はモジュール 3 つに分かれている。
// 本物の import は server-only / next/headers / @/lib/supabase/* を引き込むので、
// ここでは各ファイルを transpile し、共通の require を使って読み込んで検証する。
function compile(relPath) {
  const source = readFileSync(new URL(relPath, import.meta.url), 'utf8');
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

const identitySrc = compile('../lib/server/surprise/identity.ts');
const ownerSrc = compile('../lib/server/surprise/owner.ts');
const decideSrc = compile('../lib/server/surprise/decide.ts');

const rawInvite = 'https://lite.tiktok.com/t/ZS9AsxUWdSgEF-9javb/';
const expandedInvite = 'https://www.tiktok.com/ug/incentive/share/pro_scan_code?u_code=TEST&share_page_data=DATA';
const officialLaunch = 'https://app-va.tiktokv.com/lite_redirect/?redirect_url=snssdk473824%3A%2F%2Froma_redirect&short_dl=https%3A%2F%2Fsnssdk473824.onelink.me%2F4P4E&decode_once=1';
const optimizedInvite = 'https://snssdk473824.onelink.me/4P4E?pid=coin_referral&wid=123&af_adset=CODE&af_dp=snssdk473824%3A%2F%2Froma_redirect&af_force_deeplink=true&af_ios_url=https%3A%2F%2Fapps.apple.com%2Fapp%2Fid6447160980';

const site = {
  id: 'site-1',
  user_id: 'owner-1',
  creator_device_id: 'creator-device',
  creator_fingerprint: 'creator-fingerprint',
  content_data: { tiktokUrl: 'https://example.com/real' },
};

function query(result) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => result,
  };
  return builder;
}

function linkGeneratorMock() {
  return {
    parseHttpUrl(raw) {
      try { return new URL(raw); } catch { return null; }
    },
    isTikTokLiteInviteShortLink(raw) {
      try {
        const u = new URL(raw);
        return u.protocol === 'https:' && u.hostname === 'lite.tiktok.com'
          && /^\/t\/[A-Za-z0-9_-]+\/?$/.test(u.pathname);
      } catch {
        return false;
      }
    },
    isInviteLpUrl(url) {
      return !!url && /(^|\.)tiktok\.com$/i.test(url.hostname)
        && /^\/ug\//i.test(url.pathname) && url.searchParams.has('u_code');
    },
    isOfficialTikTokLiteLaunchUrl(raw) {
      return raw === officialLaunch;
    },
    async generateDestinationUrl(raw) {
      if (raw === rawInvite || raw === expandedInvite || raw === officialLaunch) {
        return { url: optimizedInvite, mode: 'onelink', removed: [], liteForced: false };
      }
      return { url: raw, mode: 'original', removed: [], liteForced: false };
    },
  };
}

function load({ ownerSignalResult, configResult, knownHit = false }) {
  const admin = {
    from(table) {
      if (table === 'surprise_config') return query(configResult);
      if (table === 'site_owner_signals') return query(ownerSignalResult);
      if (table === 'known_devices' || table === 'known_fingerprints' || table === 'known_ip_hashes' || table === 'known_ua_hashes') {
        return query({ data: knownHit ? { [table]: 'match' } : null, error: null });
      }
      return query({ data: null, error: null });
    },
    auth: {
      admin: {
        async getUserById() {
          return { data: null, error: { message: 'no owner metadata' } };
        },
      },
    },
  };

  const modules = new Map();
  function run(key, source) {
    if (modules.has(key)) return modules.get(key).exports;
    const loaded = { exports: {} };
    modules.set(key, loaded);
    const mockRequire = name => {
      if (name === 'server-only') return {};
      if (name === '@/lib/supabase/admin') return { createAdminClient: () => admin };
      if (name === '@/lib/link-generator') return linkGeneratorMock();
      if (name === './identity') return run('identity', identitySrc);
      if (name === './owner') return run('owner', ownerSrc);
      throw new Error(`Unexpected import: ${name}`);
    };
    vm.runInNewContext(source, { exports: loaded.exports, require: mockRequire, Math });
    return loaded.exports;
  }
  return run('decide', decideSrc);
}

const enabled = { data: { enabled: true, probability: 100, prize_url_optimized: 'https://example.com/prize' }, error: null };
const identityFailure = { data: null, error: { message: 'temporary identity lookup failure' } };
const failOpen = load({ ownerSignalResult: identityFailure, configResult: enabled });
assert.equal(
  await failOpen.resolveDestinationUrl(site, { deviceId: 'ordinary-visitor', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  'https://example.com/prize',
  'identity lookup failure must not disable the draw for ordinary visitors'
);
assert.equal(
  await failOpen.resolveDestinationUrl(site, { deviceId: 'creator-device', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  'https://example.com/real',
  'the existing creator cookie still excludes the owner during an identity DB failure'
);

const configFailure = load({ ownerSignalResult: { data: null, error: null }, configResult: { data: null, error: { message: 'config unavailable' } } });
assert.equal(
  await configFailure.resolveDestinationUrl(site, { deviceId: 'ordinary-visitor', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  'https://example.com/real',
  'without draw configuration there is no safe prize URL to return'
);

const rawConfig = load({
  ownerSignalResult: identityFailure,
  configResult: { data: { enabled: true, probability: 100, prize_url: rawInvite, prize_url_optimized: null }, error: null },
});
assert.equal(
  await rawConfig.resolveDestinationUrl(site, { deviceId: 'ordinary-visitor', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  optimizedInvite,
  'A raw short invite is retried at public navigation and upgraded to the LP-free official OneLink'
);

const expandedSite = { ...site, content_data: { tiktokUrl: expandedInvite } };
assert.equal(
  await rawConfig.resolveDestinationUrl(expandedSite, { deviceId: 'creator-device', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  optimizedInvite,
  'An expanded official invite LP is upgraded to the same LP-free official OneLink'
);

const legacyLaunchSite = { ...site, content_data: { tiktokUrl: officialLaunch } };
assert.equal(
  await rawConfig.resolveDestinationUrl(legacyLaunchSite, { deviceId: 'creator-device', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  optimizedInvite,
  'A legacy saved lite_redirect is migrated forward to the official attributed OneLink'
);

assert.equal(
  await rawConfig.resolveDestinationUrl(site, { deviceId: 'creator-device', fingerprint: null, ipHash: null, uaHash: null, userId: null }),
  site.content_data.tiktokUrl,
  'Creator exclusion remains active for an ordinary non-TikTok destination'
);

// === 新規: UAハッシュによる本人判定 ===
const uaHit = load({
  ownerSignalResult: { data: null, error: null },
  configResult: enabled,
  knownHit: true,
});
assert.equal(
  await uaHit.resolveDestinationUrl(site, { deviceId: null, fingerprint: null, ipHash: null, uaHash: 'ua1:match', userId: null }),
  'https://example.com/real',
  'known_ua_hashes での一致は作成者と見なされ抽選に乗らない'
);

// === 新規: ログイン session cookie による決定的な本人判定 ===
const loggedIn = load({
  ownerSignalResult: { data: null, error: null },
  configResult: enabled,
});
assert.equal(
  await loggedIn.resolveDestinationUrl(site, { deviceId: null, fingerprint: null, ipHash: null, uaHash: null, userId: 'owner-1' }),
  'https://example.com/real',
  'Supabase ユーザーID が site.user_id に一致したら即 owner で抽選に乗らない'
);

// === 新規: site_owner_signals.ua_hash との照合 ===
const signalUa = load({
  ownerSignalResult: { data: { device_id: null, fingerprint: null, ip_hash: null, ua_hash: 'ua1:stored' }, error: null },
  configResult: enabled,
});
assert.equal(
  await signalUa.resolveDestinationUrl(site, { deviceId: null, fingerprint: null, ipHash: null, uaHash: 'ua1:stored', userId: null }),
  'https://example.com/real',
  'site_owner_signals.ua_hash との一致でも作成者扱いになる'
);

console.log('Public destination safety: TikTok invite URLs are upgraded to the official attributed OneLink when possible');
console.log('Owner exclusion: deviceId/fingerprint/ipHash/uaHash/userId all keep the creator off the draw');
