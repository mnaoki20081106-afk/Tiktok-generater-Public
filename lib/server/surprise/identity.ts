import 'server-only';

import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { DEVICE_COOKIE } from '@/lib/device';
import { hashClientIp, hashClientHeaderFingerprint } from '@/lib/request-identity';

/**
 * 公開ページへのアクセス時に、サイト作成者本人かを判定するためのシグナル束。
 * 1 つでも多く取れた方が確度が上がるが、取れなかったものは null にしておき、
 * 判定側では null 同士での一致は認めない(偽陽性の原因になるため)。
 */
export interface VisitorIdentity {
  /** dvid Cookie(作成者識別用のランダム ID) */
  deviceId: string | null;
  /** FingerprintJS 由来のブラウザ指紋 */
  fingerprint: string | null;
  /** HMAC-SHA256 で保護された IP ハッシュ */
  ipHash: string | null;
  /** User-Agent + Accept-Language + sec-ch-ua を束ねた HMAC ハッシュ */
  uaHash: string | null;
  /** Google(Supabase OAuth) で現在ログインしているユーザー ID。無ければ null */
  userId: string | null;
}

/**
 * Request から自動で全シグナルを集める。fingerprint は<a>からの POST (api/visit)
 * 経由でしか取れないので、別途 withFingerprint で足す。
 */
export async function collectVisitorIdentity(request: Request): Promise<VisitorIdentity> {
  const cookieStore = await cookies();
  const deviceId = cookieStore.get(DEVICE_COOKIE)?.value ?? null;
  const ipHash = hashClientIp(request.headers);
  const uaHash = hashClientHeaderFingerprint(request.headers);

  let userId: string | null = null;
  const hasAuthCookie = cookieStore
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'));
  if (hasAuthCookie) {
    try {
      const auth = await createClient();
      const { data: { user } } = await auth.auth.getUser();
      userId = user?.id ?? null;
    } catch {
      // 認証基盤が一時障害でも他のシグナルで続行する。
    }
  }

  return { deviceId, fingerprint: null, ipHash, uaHash, userId };
}

export function withFingerprint(identity: VisitorIdentity, fingerprint: string | null): VisitorIdentity {
  return { ...identity, fingerprint: fingerprint || null };
}
