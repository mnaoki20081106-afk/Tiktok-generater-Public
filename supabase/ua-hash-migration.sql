-- サプライズ抽選で作成者本人を確定させるための追加シグナル:
-- User-Agent + Accept-Language + sec-ch-ua(端末/ブラウザ構成)を HMAC-SHA256 で
-- まとめた 1 本の指紋ハッシュ。Cookie を消して IP を変えても、ブラウザ/OS構成が
-- 同じなら残る。既存の device_id / fingerprint / ip_hash と並ぶ独立シグナル。
--
-- 既存の site_owner_signals / known_* とポリシーは据え置き、列・表を増やすだけ。
-- IP ハッシュと同じく、生の UA は保存しない(IP_HASH_SECRET を鍵にした HMAC だけ)。

alter table public.site_owner_signals
  add column if not exists ua_hash text;

create table if not exists public.known_ua_hashes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  ua_hash text not null,
  created_at timestamptz not null default now(),
  unique (user_id, ua_hash)
);

create index if not exists known_ua_hashes_user_id_idx on public.known_ua_hashes (user_id);
create index if not exists known_ua_hashes_ua_hash_idx on public.known_ua_hashes (ua_hash);

alter table public.known_ua_hashes enable row level security;

-- 本人が自分の UA ハッシュを登録・閲覧できる。
-- 他人のサイトに対する照合は Service Role キーからのみ可能(ポリシーを追加しない)。
drop policy if exists "users can register their own ua hashes" on public.known_ua_hashes;
create policy "users can register their own ua hashes"
  on public.known_ua_hashes for insert
  with check (auth.uid() = user_id);

drop policy if exists "users can view their own ua hashes" on public.known_ua_hashes;
create policy "users can view their own ua hashes"
  on public.known_ua_hashes for select
  using (auth.uid() = user_id);
