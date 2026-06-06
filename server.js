import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// پورت ۳۰۰۰ برای لینوکس امن و استاندارد است
const PORT = process.env.PORT || 3000;

// پروکسی برای پیامک (حل مشکل CORS در لینوکس)
app.use('/sms-proxy', createProxyMiddleware({
  target: 'https://bulk.hypersmsc.ir',
  changeOrigin: true,
  pathRewrite: {
    '^/sms-proxy': '',
  },
  secure: false
}));

// سرو کردن پوشه بیلد شده
app.use(express.static(path.join(__dirname, 'dist')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// اجرا روی 0.0.0.0 برای دسترسی از بیرون VPS
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 Dashboard is LIVE on port ${PORT}`);
  console.log(`🌍 Access via: http://your-vps-ip:${PORT}\n`);
});