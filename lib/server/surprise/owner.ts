import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import type { Site } from '@/lib/types';
import type { VisitorIdentity } from './identity';

type Lookup = { data: Record<string, unknown> | null; error: { message: string } | null };

async function lookup(q: PromiseLike<Lookup>): Promise<Lookup> {
  try {
    return await q;
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
}

/**
 * 作成者本人かを「独立した複数シグナル」で判定する。1 つでも実一致があれば owner。
 *
 * ポリシー:
 *   - Supabase セッション(= Google ログイン Cookie)で `visitor.userId === site.user_id` が
 *     取れた時点で確定 owner。他のシグナルは見ない。
 *   - それ以外は、持っているシグナルを順に site_owner_signals / known_* と照合する。
 *     1 つでも一致したら owner。
 *   - 判定用 DB が一時障害でも、sites 上の creator_* との単純一致はローカルで答える。
 *   - シグナルを 1 つも持たないアクセス(cookie もログインも UA もない)は
 *     「本人かどうか判別不能」なので安全側に倒して owner 扱い(= 抽選スキップ)。
 *     作成者に抽選が当たることを絶対に避けたいという運用方針に合わせる。
 */
export async function isSiteOwnerVisitor(site: Site, v: VisitorIdentity): Promise<boolean> {
  // (1) Google ログイン Cookie の一致は決定的。
  if (v.userId && v.userId === site.user_id) return true;

  // (2) ローカルで答えられる即時一致(DB を待たない)。
  if (v.deviceId && site.creator_device_id && v.deviceId === site.creator_device_id) return true;
  if (v.fingerprint && site.creator_fingerprint && v.fingerprint === site.creator_fingerprint) return true;

  // (3) 全シグナル空 → 判定不能なので抽選しない方に寄せる。
  if (!v.deviceId && !v.fingerprint && !v.ipHash && !v.uaHash && !v.userId) return true;

  // (4) Service Role だけが触れる非公開表で照合。
  const admin = createAdminClient();

  const signalPromise = lookup(
    admin
      .from('site_owner_signals')
      .select('device_id, fingerprint, ip_hash, ua_hash')
      .eq('site_id', site.id)
      .maybeSingle()
  );

  // known_* は同一アカウントが過去に使った端末/指紋/IP/UA を集めた表。
  // それぞれ必要なキーがあれば並行に 1 本の存在確認 SQL を投げる。
  const checks: Promise<Lookup>[] = [signalPromise];
  if (v.deviceId) {
    checks.push(
      lookup(
        admin
          .from('known_devices')
          .select('device_id')
          .eq('user_id', site.user_id)
          .eq('device_id', v.deviceId)
          .maybeSingle()
      )
    );
  }
  if (v.fingerprint) {
    checks.push(
      lookup(
        admin
          .from('known_fingerprints')
          .select('fingerprint')
          .eq('user_id', site.user_id)
          .eq('fingerprint', v.fingerprint)
          .maybeSingle()
      )
    );
  }
  if (v.ipHash) {
    checks.push(
      lookup(
        admin
          .from('known_ip_hashes')
          .select('ip_hash')
          .eq('user_id', site.user_id)
          .eq('ip_hash', v.ipHash)
          .maybeSingle()
      )
    );
  }
  if (v.uaHash) {
    checks.push(
      lookup(
        admin
          .from('known_ua_hashes')
          .select('ua_hash')
          .eq('user_id', site.user_id)
          .eq('ua_hash', v.uaHash)
          .maybeSingle()
      )
    );
  }

  const [signal, ...rest] = await Promise.all(checks);

  if (signal.data) {
    const ownerSignal = signal.data;
    if (v.deviceId && ownerSignal.device_id === v.deviceId) return true;
    if (v.fingerprint && ownerSignal.fingerprint === v.fingerprint) return true;
    if (v.ipHash && ownerSignal.ip_hash === v.ipHash) return true;
    if (v.uaHash && ownerSignal.ua_hash === v.uaHash) return true;
  }

  // known_* のどれかで hit した場合も owner とする。
  return rest.some((r) => !!r.data);
}
