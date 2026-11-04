/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker 构建时打成自包含服务；本地与 CI 仍用 next start
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  // Next 16 的 dev 服务器默认只认 localhost，用 127.0.0.1 打开时
  // 静态 JS 会被当作跨源请求拦掉（400/403），页面只剩不可交互的 HTML。
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
};

export default nextConfig;
