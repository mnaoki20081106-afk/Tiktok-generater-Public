import 'server-only';

export type { VisitorIdentity } from './identity';
export { collectVisitorIdentity, withFingerprint } from './identity';
export { isSiteOwnerVisitor } from './owner';
export {
  resolveDestinationUrl,
  resolveCreatorUrlByFingerprint,
  normalizePublicDestinationUrl,
} from './decide';
