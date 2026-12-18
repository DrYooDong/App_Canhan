import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Chỉ công khai đúng các tài nguyên tĩnh của ứng dụng web (TUYỆT ĐỐI không mở thư mục gốc chứa file .xlsx, docs, tests, server.js)
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));

const publicRootFiles = new Set(['/index.html', '/index.css', '/manifest.json', '/service-worker.js']);
app.get(['/', '/index.html', '/index.css', '/manifest.json', '/service-worker.js'], (req, res) => {
  const target = req.path === '/' ? '/index.html' : req.path;
  if (!publicRootFiles.has(target)) {
    return res.status(404).send('Not found');
  }
  res.sendFile(path.join(__dirname, target.slice(1)));
});

// Chặn truy cập tệp nhạy cảm hoặc tài nguyên không tồn tại
app.get('*', (req, res) => {
  if (path.extname(req.path)) {
    return res.status(404).send('Not found');
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
});

