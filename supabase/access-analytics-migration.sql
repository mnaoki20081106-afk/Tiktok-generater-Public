-- アクセス解析の改善 (2026-12)
-- 既存テーブルには一切手を入れない、追加のみのマイグレーション。

-- 1) link_taps: 公開ページで「実際にリンク先へ進むタップ」が起きた回数。
--    page_views(ページが開かれた回数)とは別に数える。
create table if not exists public.link_taps (
  id bigint generated always as identity primary key,
  site_id uuid not null references public.sites (id) on delete cascade,
  device_id text,
  tapped_at timestamptz not null default now()
);
create index if not exists link_taps_site_id_tapped_at_idx on public.link_taps (site_id, tapped_at);
alter table public.link_taps enable row level security;
drop policy if exists "owners can view their own site link taps" on public.link_taps;
create policy "owners can view their own site link taps"
  on public.link_taps for select
  using (exists (
    select 1 from public.sites
    where sites.id = link_taps.site_id and sites.user_id = auth.uid()
  ));

-- 2) page_hits: 取りこぼし調査用の生アクセスログ(フィルタ前の全リクエスト)。
--    PV記録の前に何件来て、何件がボット判定/Cookie無しで捨てられたかを数字で確認するため。
--    検証が終わったら drop table public.page_hits; で削除してよい。
--    ブラウザからは読めない(ポリシー無し = service_role のみ)。
create table if not exists public.page_hits (
  id bigint generated always as identity primary key,
  site_id uuid not null references public.sites (id) on delete cascade,
  hit_at timestamptz not null default now(),
  kind text not null,               -- 'view' | 'crawler_302'
  user_agent text,
  had_cookie boolean not null,      -- リクエスト時点で dvid Cookie を既に持っていたか
  has_device_id boolean not null,   -- ルートハンドラで deviceId が取れたか
  bot_match text,                   -- isLikelyBot に一致したキーワード(一致なしは null)
  counted boolean not null,         -- page_views に記録対象だったか
  referer_host text
);
create index if not exists page_hits_hit_at_idx on public.page_hits (hit_at);
alter table public.page_hits enable row level security;
