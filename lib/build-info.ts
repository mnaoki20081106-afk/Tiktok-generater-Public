// Build-time identifiers. Vercel sets VERCEL_GIT_COMMIT_SHA at build; locally
// both fall back to dev markers. Short SHA + timestamp so the dashboard can
// tell at a glance whether the latest push is actually live yet.
const SHA_RAW = process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_SHA || 'dev';
export const BUILD_SHA = SHA_RAW.slice(0, 7);
export const BUILD_TIME = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
