import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rankGofileTop20, type Top20SiteRow } from '@/lib/gofile/top20';

export const dynamic = 'force-dynamic';

const GROWTH_WINDOW_DAYS = 7;

/**
 * Gofile TOP20。認証済みエディター専用。
 * 自サイト群(全ユーザー)の file モード利用状況を集計し、直近の伸び順に上位20件を返す。
 * 返すのは公開共有の情報(コード/タイトル/件数)と集計値のみで、個人情報は含めない。
 * 時刻はすべて unix 秒(本家 gofil-maker のレンダラに合わせる)。
 * 順位の上下(▲▼/IN)・最高順位・再登場はクライアント側で前回取得分と比較して算出する。
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'ログインが必要です。' }, { status: 401 });

  const now = Date.now();
  const nowSec = Math.floor(now / 1000);

  // RLSを跨いで全体を集計するためサービスロールを使う(返すのは集計値のみ)。
  const admin = createAdminClient();

  const { data: sites, error } = await admin
    .from('sites')
    .select('id, user_id, content_data, created_at')
    .eq('content_data->>templateMode', 'file');
  if (error) {
    return NextResponse.json({ error: 'TOP20を表示できませんでした。', now: nowSec, fetchedAt: nowSec, items: [] }, { status: 500 });
  }

  const rows: Top20SiteRow[] = [];
  let trackingSinceMs = now;
  for (const s of sites ?? []) {
    const cd = (s.content_data ?? {}) as {
      templateSettings?: { file?: { gofileCode?: unknown; gofileTitle?: unknown; gofileItemCount?: unknown } };
    };
    const file = cd.templateSettings?.file;
    const code = typeof file?.gofileCode === 'string' ? file.gofileCode : '';
    if (!code.trim()) continue;
    const createdMs = Date.parse(s.created_at as string);
    if (Number.isFinite(createdMs)) trackingSinceMs = Math.min(trackingSinceMs, createdMs);
    rows.push({
      siteId: s.id as string,
      userId: (s.user_id as string | null) ?? null,
      code,
      title: typeof file?.gofileTitle === 'string' ? file.gofileTitle : null,
      itemCount: typeof file?.gofileItemCount === 'number' ? file.gofileItemCount : null,
      createdAt: s.created_at as string,
    });
  }

  // 直近期間のアクセス数を「伸び」のスコアとして使う。
  const viewsBySite: Record<string, number> = {};
  const siteIds = rows.map((r) => r.siteId);
  if (siteIds.length > 0) {
    const sinceIso = new Date(now - GROWTH_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const { data: views } = await admin
      .from('page_views')
      .select('site_id')
      .gte('viewed_at', sinceIso)
      .in('site_id', siteIds);
    for (const v of views ?? []) {
      const id = v.site_id as string;
      viewsBySite[id] = (viewsBySite[id] || 0) + 1;
    }
  }

  const items = rankGofileTop20(rows, viewsBySite, now);
  const newCount = items.filter((i) => i.isNew).length;
  // ランキングの元データ(サイト)が最後に増えた時刻 = 本家の「ランキング更新」の代わり。
  const apiUpdatedAt = items.length ? Math.max(...items.map((i) => i.checkedAt)) : null;

  return NextResponse.json({
    now: nowSec,
    fetchedAt: nowSec,
    apiUpdatedAt,
    trackingSince: items.length ? Math.floor(trackingSinceMs / 1000) : null,
    newCount,
    items,
  });
}
