/** @type {import('next').NextConfig} */
const nextConfig = {
  // ヘッドレスChromium(サイトをコピーのJS描画)はバンドルせず、Vercelの関数に実体を同梱させる。
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
  // @sparticuz/chromium の本体(bin/*.br)はコードからimportされないため、ファイルトレースで
  // 関数バンドルから漏れる。漏れると本番で起動に失敗し、静的取得(JS未実行)へ黙って
  // フォールバックしてしまう(Yahooのヘッダーが空になる原因だった)。明示的に同梱する。
  outputFileTracingIncludes: {
    '/api/site-clone': ['./node_modules/@sparticuz/chromium/bin/**'],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
    ],
  },
};

export default nextConfig;
