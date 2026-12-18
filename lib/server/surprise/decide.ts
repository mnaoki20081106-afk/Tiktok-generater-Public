import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import type { Site } from '@/lib/types';
import {
  generateDestinationUrl,
  isInviteLpUrl,
  isOfficialTikTokLiteLaunchUrl,
  isTikTokLiteInviteShortLink,
  parseHttpUrl,
} from '@/lib/link-generator';
import type { VisitorIdentity } from './identity';
import { isSiteOwnerVisitor } from './owner';

/**
 * 公開ページへ渡す直前の最終ガード。招待の短縮 URL / LP が残っていれば、
 * 公開時にもう一度 OneLink 展開を試み、失敗したら元 URL を保険として返す。
 */
export async function normalizePublicDestinationUrl(raw: string): Promise<string> {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return '#';

  if (isTikTokLiteInviteShortLink(raw) || isInviteLpUrl(parsed) || isOfficialTikTokLiteLaunchUrl(raw)) {
    try {
      const built = await generateDestinationUrl(raw);
      if (parseHttpUrl(built.url)) return built.url;
    } catch {
      // 一時的に解決できなくても招待 URL 自体は捨てない。
    }
    return raw.trim();
  }

  return parsed.toString();
}

async function getOwnerDefaultRedirectUrl(ownerId: string): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.getUserById(ownerId);
    if (error || !data?.user) return null;
    const raw = data.user.user_metadata?.default_redirect_url;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function hasRealTiktokUrl(site: Site): boolean {
  const raw = site.content_data?.tiktokUrl;
  if (typeof raw !== 'string') return false;
  const t = raw.trim();
  return !!t && t !== '#';
}

async function resolveRealUrl(site: Site): Promise<string> {
  const siteUrl = hasRealTiktokUrl(site) ? (site.content_data!.tiktokUrl as string) : '';
  if (siteUrl) return siteUrl;
  return (await getOwnerDefaultRedirectUrl(site.user_id)) || '#';
}

/**
 * 公開ページの遷移先を決める。作成者本人なら必ず素のリンクへ、
 * そうでなければ surprise_config に沿って抽選する。
 * 抽選処理そのものはこのサーバー専用ファイルから外に出さない。
 */
export async function resolveDestinationUrl(site: Site, identity: VisitorIdentity): Promise<string> {
  const realUrl = await resolveRealUrl(site);

  // 本人は何があっても抽選に乗せない。
  if (await isSiteOwnerVisitor(site, identity)) return await normalizePublicDestinationUrl(realUrl);

  const admin = createAdminClient();
  const { data: config, error: configError } = await admin
    .from('surprise_config')
    .select('*')
    .eq('id', 1)
    .maybeSingle();
  if (configError || !config || !config.enabled) return await normalizePublicDestinationUrl(realUrl);

  const prizeUrl = config.prize_url_optimized || config.prize_url;
  if (!prizeUrl) return await normalizePublicDestinationUrl(realUrl);

  const probability = Math.min(100, Math.max(0, Number(config.probability) || 0));
  const roll = Math.random() * 100;
  return await normalizePublicDestinationUrl(roll < probability ? prizeUrl : realUrl);
}

/**
 * dvid Cookie が無く、fingerprint のみ後追いで来た場合の補助判定。
 * 本人と確認できたときだけ素の URL を返す。抽選には絶対に触らない。
 */
export async function resolveCreatorUrlByFingerprint(
  site: Site,
  identity: VisitorIdentity
): Promise<string | null> {
  const realUrl = await resolveRealUrl(site);
  return (await isSiteOwnerVisitor(site, identity))
    ? await normalizePublicDestinationUrl(realUrl)
    : null;
}
