'use server';

import { randomUUID } from 'crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { DEVICE_COOKIE } from '@/lib/device';
import { hashClientHeaderFingerprint, hashClientIp } from '@/lib/request-identity';
import {
  buildOneClickInviteOneLink,
  isTikTokInviteLink,
} from '@/lib/one-click-redirect';
import {
  isTikTokMainInviteLp,
  isTikTokMainInviteShortLink,
  resolveOfficialTikTokMainInviteUrl,
} from '@/lib/official-tiktok-main-launch';

function randomSlug() {
  return `site-${randomUUID().slice(0, 8)}`;
}

/**
 * ログイン中のユーザーに紐づく新しいサイトを作成し、その編集ページへ移動する。
 * fingerprint は作成ボタンをクリックした端末のブラウザフィンガープリント(任意)。
 * dvid Cookie削除時に作成者本人を判定するための補助シグナルとして保存する。
 */
export async function createSite(fingerprint?: string | null) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  let slug = randomSlug();
  for (let i = 0; i < 5; i++) {
    const { data: existing } = await supabase.from('sites').select('id').eq('slug', slug).maybeSingle();
    if (!existing) break;
    slug = randomSlug();
  }

  const cookieStore = await cookies();
  const creatorDeviceId = cookieStore.get(DEVICE_COOKIE)?.value ?? null;
  const creatorHeaders = await headers();
  const creatorIpHash = hashClientIp(creatorHeaders);
  const creatorUaHash = hashClientHeaderFingerprint(creatorHeaders);

  const { data, error } = await supabase
    .from('sites')
    .insert({
      user_id: user.id,
      slug,
      title: '',
      description: '',
      content_data: {},
      creator_device_id: creatorDeviceId,
      creator_fingerprint: fingerprint || null,
    })
    .select('id')
    .single();

  if (error || !data) {
    throw new Error('サイトの作成に失敗しました: ' + (error?.message ?? '不明なエラー'));
  }

  // サイト所有者が直接変更できるsites行とは別に、Service Role専用表へ作成時点の
  // 本人確認シグナルを保存する。非公開表が一時的に利用できなくても、sites上の従来の
  // device/fingerprint判定は残るため、サイト作成そのものは取り消さない。
  const admin = createAdminClient();
  await admin.from('site_owner_signals').insert({
    site_id: data.id,
    user_id: user.id,
    device_id: creatorDeviceId,
    fingerprint: fingerprint || null,
    ip_hash: creatorIpHash,
    ua_hash: creatorUaHash,
  });

  revalidatePath('/dashboard');
  redirect(`/dashboard/${data.id}`);
}

/**
 * ログイン中ユーザーの「標準リダイレクト先」を保存する。
 * 新規サイト作成時のリダイレクト先URL初期値、および既存サイトで
 * tiktokUrl が空の時の実行時フォールバックとして使う。
 *
 * ワンクリック化: oneClick=true かつ URL が TikTok Lite の公式短縮招待リンク/招待LP
 * の場合、サーバー側でLP→公式 lite_redirect→AppsFlyer OneLink まで圧縮し、
 * ストアに直行する OneLink URL を「実際に配信するURL(default_redirect_url)」として
 * 保存する。表示用の生URL(default_redirect_url_raw)とフラグも同時に残すので、
 * チェックを外して再保存すれば元の短縮URLに戻せる。
 * 空文字なら設定を解除する。
 */
export async function setDefaultRedirectUrl(url: string, oneClick: boolean = false) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const trimmed = (url || '').trim();

  if (!trimmed) {
    const { error } = await supabase.auth.updateUser({
      data: {
        default_redirect_url: null,
        default_redirect_url_raw: null,
        default_redirect_one_click: null,
      },
    });
    if (error) throw new Error('標準リダイレクト先の保存に失敗しました: ' + error.message);
    revalidatePath('/dashboard');
    return { url: '', compressed: false };
  }

  let finalUrl = trimmed;
  let compressed = false;

  if (oneClick) {
    if (!isTikTokInviteLink(trimmed)) {
      throw new Error(
        'ワンクリック化は TikTok 公式の招待リンク(lite.tiktok.com/t/... / www.tiktok.com/d/2/... / 招待LP)でのみ有効です。',
      );
    }
    try {
      // 本家 TikTok (aid=1180) は Lite とは完全に別の中継形式が必要なので
      // `lib/official-tiktok-main-launch.ts` の新リゾルバを使う。
      // (buildOneClickInviteOneLink 旧実装は Lite 向け形式で本家 scheme を包むため使わない)
      const parsed = (() => { try { return new URL(trimmed); } catch { return null; } })();
      if (isTikTokMainInviteShortLink(trimmed) || (parsed && isTikTokMainInviteLp(parsed))) {
        const resolved = await resolveOfficialTikTokMainInviteUrl(trimmed);
        finalUrl = resolved.launchUrl;
      } else {
        finalUrl = await buildOneClickInviteOneLink(trimmed);
      }
      compressed = true;
    } catch (e) {
      throw new Error('ワンクリック化に失敗しました: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  const { error } = await supabase.auth.updateUser({
    data: {
      default_redirect_url: finalUrl,
      default_redirect_url_raw: trimmed,
      default_redirect_one_click: oneClick,
    },
  });
  if (error) {
    throw new Error('標準リダイレクト先の保存に失敗しました: ' + error.message);
  }

  revalidatePath('/dashboard');
  return { url: finalUrl, compressed };
}

/** ログイン中ユーザーの端末フィンガープリントを known_fingerprints に記録する */
export async function recordFingerprint(fingerprint: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !fingerprint) return;

  await supabase
    .from('known_fingerprints')
    .upsert({ user_id: user.id, fingerprint }, { onConflict: 'user_id,fingerprint', ignoreDuplicates: true });
}

/** 自分のサイトを削除する(RLSにより他人のサイトは削除できない) */
export async function deleteSite(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { error } = await supabase.from('sites').delete().eq('id', id).eq('user_id', user.id);
  if (error) {
    throw new Error('サイトの削除に失敗しました: ' + error.message);
  }

  revalidatePath('/dashboard');
}
