/** @type {import('next').NextConfig} */
const nextConfig = {
  // ヘッドレスChromium(サイトをコピーのJS描画)はバンドルせず、Vercelの関数に実体を同梱させる。
  serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core'],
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
