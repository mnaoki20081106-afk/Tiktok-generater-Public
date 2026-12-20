import { NextResponse } from 'next/server';
import { followRedirects, isInviteLpUrl, isTikTokLiteInviteShortLink, parseHttpUrl, resolveOfficialLiteInviteUrl } from '@/lib/link-generator';
import {
  isTikTokMainInviteLp,
  isTikTokMainInviteShortLink,
  resolveOfficialTikTokMainInviteUrl,
} from '@/lib/official-tiktok-main-launch';

export const dynamic = 'force-dynamic';

interface ExpandBody {
  url?: unknown;
  /** Lite 招待: LP 内の公式 lite_redirect URL も抽出して返す */
  includeLaunchUrl?: unknown;
  /** 本家 TikTok 招待(aid=1180): LP の Smart App Banner を元に t_only_redirect URL を組み立てて返す */
  includeMainLaunchUrl?: unknown;
}

/**
 * 短縮リンクを展開して着地URLを返す。公式Lite招待リンクから明示的に要求された場合は、
 * 招待LP内にあるTikTok公式のアプリ/ストア分岐URLも抽出して返す。
 *
 * 公式の招待リンク(`https://lite.tiktok.com/t/XXXX/`)はただのリダイレクトで
 * 招待LPへ着地するので、Puppeteer を使わずここで展開できる。
 * ブラウザからはクロスオリジンのリダイレクトを追えないため、この経路を挟む。
 *
 * 取りに行くドメインは `followRedirects()` 側で TikTok / AppsFlyer に限定してある。
 * 本文は返さず、URLだけを返す。
 *
 * 本家 TikTok 招待(`https://www.tiktok.com/d/2/<code>/`)は includeMainLaunchUrl=true で
 * 別フローに入り、`lib/official-tiktok-main-launch.ts` が Smart App Banner を抜いて
 * `tiktokv.com/t_only_redirect/?...` を組み立てて返す。Lite 側とはコード共有しない。
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as ExpandBody | null;
  const url = typeof body?.url === 'string' ? body.url : null;

  if (!url) {
    return NextResponse.json({ url: null, error: 'url が指定されていません。' }, { status: 400 });
  }

  try {
    const parsed = parseHttpUrl(url);

    // 本家 TikTok (aid=1180) 招待: 完全に Lite と別経路
    if (
      body?.includeMainLaunchUrl === true &&
      (isTikTokMainInviteShortLink(url) || (!!parsed && isTikTokMainInviteLp(parsed)))
    ) {
      const resolved = await resolveOfficialTikTokMainInviteUrl(url);
      return NextResponse.json({
        url: resolved.landingUrl,
        launchUrl: resolved.launchUrl,
        variant: 'tiktok_main',
        wid: resolved.artifacts.wid,
      });
    }

    // Lite 招待
    if (
      body?.includeLaunchUrl === true &&
      (isTikTokLiteInviteShortLink(url) || (!!parsed && isInviteLpUrl(parsed)))
    ) {
      const resolved = await resolveOfficialLiteInviteUrl(url);
      return NextResponse.json({
        url: resolved.landingUrl,
        launchUrl: resolved.launchUrl,
        iosStoreUrl: resolved.iosStoreUrl,
        iosAppArgument: resolved.iosAppArgument,
      });
    }
    return NextResponse.json({ url: await followRedirects(url) });
  } catch (e) {
    // 呼び出し側で失敗を判別する。短縮招待URLは招待導線を失わないため元URLへ
    // フォールバックできるが、すでに展開済みの招待LPは元の短縮URLを復元できない。
    return NextResponse.json({ url: null, error: e instanceof Error ? e.message : String(e) });
  }
}
