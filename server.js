// Runs the app on your own computer: npm start, then open http://localhost:3000
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { read } = require('./lib/gemini');
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

const ROOT = path.join(__dirname, 'public'), MAX = 20e6;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript' };

const server = http.createServer(async (req, res) => {
  const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/read') {
    // JSON only: a page on another site cannot send that here without the browser asking first, and we never agree.
    if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] || '')) return json(405, { code: 'failed' });
    const chunks = []; let size = 0;
    try { for await (const c of req) { if ((size += c.length) > MAX) return json(413, { code: 'too_large' }); chunks.push(c); } } catch { return; }
    let body; try { body = JSON.parse(Buffer.concat(chunks)); } catch { return json(400, { code: 'failed' }); }
    const r = await read({ body, password: req.headers['x-app-password'], hosted: false });
    return json(r.status, r.body);
  }
  let file; try { file = path.join(ROOT, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)); } catch { file = ''; }
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  });
});

const port = process.env.PORT || 3000;
// Only this computer can reach it.
server.listen(port, '127.0.0.1', () => {
  console.log(`Lab report maker: http://localhost:${port}`);
  if (!process.env.GEMINI_API_KEY) console.log('GEMINI_API_KEY is not set yet. Copy .env.example to .env and put your key in it.');
});
