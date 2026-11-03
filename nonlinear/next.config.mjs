/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next 16 的 dev 服务器默认只认 localhost，用 127.0.0.1 打开时
  // 静态 JS 会被当作跨源请求拦掉（400/403），页面只剩不可交互的 HTML。
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
};

export default nextConfig;
