import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { adapter } from '../server/http.js';
import login from '../api/login.js';
import logout from '../api/logout.js';
import items from '../api/items.js';
import upload from '../api/upload.js';

const routes = { '/api/login': login, '/api/logout': logout, '/api/items': items, '/api/upload': upload };
const types = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
};
const { headers } = JSON.parse(await readFile('vercel.json', 'utf8'));
const useDemo =
  process.argv.includes('--demo') || (!process.env.SUPABASE_URL && !process.env.SUPABASE_SERVICE_ROLE_KEY);
const mock = useDemo && !process.argv.includes('--live') ? await (await import('./demo.js')).demo() : null;
const port = Number(process.env.PORT || 3000);
createServer(async (req, res) => {
  for (const { key, value } of headers[0].headers) res.setHeader(key, value);
  const path = new URL(req.url, 'http://localhost').pathname;
  if (Object.hasOwn(routes, path)) {
    if (mock) req[adapter] = mock.connect;
    return routes[path](req, res);
  }
  const filename = path === '/' ? '/index.html' : path;
  try {
    if (!/^\/(vendor\/|assets\/)?[a-zA-Z0-9_.-]+$/.test(filename) || !types[extname(filename)]) throw Error();
    let data = await readFile('public' + filename);
    if (mock && filename === '/index.html') {
      if (!req.headers.cookie?.includes('demo_started=')) {
        mock.start(res);
        res.appendHeader('Set-Cookie', 'demo_started=1; Path=/; HttpOnly; SameSite=Strict');
      }
      data = data.toString().replace('lang="es"', 'lang="es" data-demo');
    }
    res.setHeader('Content-Type', types[extname(filename)]);
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () =>
  console.log('Bóveda en http://127.0.0.1:' + port + (mock ? ' · Demo local en memoria' : ' · Supabase')),
);
