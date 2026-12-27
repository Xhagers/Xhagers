import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { localDatabase } from '../scripts/local-db.js';
import { adapter, cookieName } from '../server/http.js';
import { check, inspect, MAX_FILE } from '../server/validation.js';
import login from '../api/login.js';
import logout from '../api/logout.js';
import items from '../api/items.js';
import upload from '../api/upload.js';

let db, alice, bob, server, base;
const demoLink = {
  tipo: 'link',
  titulo: 'Documentación',
  url: 'https://example.org',
  tags: ['Lecturas', 'Personal'],
};
const routes = { '/items': items, '/login': login, '/logout': logout, '/upload': upload };
before(async () => {
  const local = await localDatabase();
  db = local.db;
  alice = await local.account();
  bob = await local.account();
  server = createServer((req, res) => {
    req[adapter] = (token) => ({
      ...(token === 'bob' ? bob : alice),
      async user() {
        check(['alice', 'bob'].includes(token), 'Sesión no válida', 401);
        return { id: token === 'bob' ? bob.id : alice.id, email: 'user@example.test' };
      },
      async login(email, password) {
        check(email === 'user@example.test' && password === 'test', 'Denegado', 401);
        return { access_token: 'alice', expires_in: 900 };
      },
      async logout() {},
    });
    return routes[req.url.split('?')[0]](req, res);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  server?.close();
  await db?.close();
});

function call(path, method = 'GET', data, token = 'alice', extra = {}) {
  const multipart = data instanceof FormData;
  return fetch(base + path, {
    method,
    headers: {
      'X-Boveda': '1',
      Cookie: cookieName + '=' + token,
      ...(!multipart && { 'Content-Type': 'application/json' }),
      ...extra,
    },
    body: multipart ? data : JSON.stringify(data),
  });
}
async function ok(...args) {
  const response = await call(...args);
  const json = await response.json();
  assert.equal(response.status, 200, JSON.stringify(json));
  return json;
}
function multipart(text, id) {
  const post = new FormData();
  post.set('file', new File([text], 'notas.txt', { type: 'application/octet-stream' }));
  post.set('metadata', JSON.stringify({ id, tipo: 'file', titulo: 'Notas' }));
  return post;
}

test('login, cierre y sesión solo en cookie segura', async () => {
  const response = await call('/login', 'POST', { email: 'user@example.test', password: 'test' }, '');
  assert.deepEqual(await response.json(), { ok: true });
  const cookie = response.headers.get('Set-Cookie');
  for (const flag of [
    '__Host-boveda=alice',
    'HttpOnly',
    'Secure',
    'SameSite=Strict',
    'Max-Age=900',
    'Path=/',
  ])
    assert.ok(cookie.includes(flag));
  const out = await call('/logout', 'POST');
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await call('/items', 'GET', undefined, '')).status, 401);
  assert.equal((await call('/items', 'GET', undefined, 'invalid')).status, 401);
  assert.equal((await call('/login', 'POST', { demo: true }, '')).status, 400);
});
test('rechaza escrituras de otro origen, sin encabezado y URLs activas', async () => {
  for (const h of [
    { Origin: 'https://example.com' },
    { 'X-Boveda': '' },
    { 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    assert.equal((await call('/items', 'POST', demoLink, 'alice', h)).status, 403);
  }
  for (const url of ['javascript:alert(1)', 'data:text/html,test', 'https://user:pass@example.org']) {
    assert.equal((await call('/items', 'POST', { ...demoLink, url })).status, 400);
  }
});
test('aislamiento RLS entre usuarios, incluidas etiquetas, actividad y objetos', async () => {
  const { id } = await ok('/items', 'POST', { ...demoLink, user_id: bob.id });
  const [tag] = await alice.run('select id from tags');
  const other = await ok('/items', 'POST', { ...demoLink, tags: [] }, 'bob');
  assert.equal((await bob.run('select * from tags')).length, 0);
  assert.equal((await bob.run('select * from item_tags')).length, 0);
  assert.equal((await bob.run('select * from activity where item_id=$1', [id])).length, 0);
  await assert.rejects(bob.run('insert into item_tags values($1,$2)', [other.id, tag.id]), { code: '42501' });
  assert.equal((await call('/items?id=' + id, 'GET', undefined, 'bob')).status, 404);
  assert.equal((await call('/items?id=' + id, 'PATCH', { is_deleted: true }, 'bob')).status, 404);
  const path = alice.id + '/' + crypto.randomUUID();
  await alice.upload(path, Buffer.from('archivo'));
  await assert.rejects(bob.upload(alice.id + '/' + crypto.randomUUID(), Buffer.from('x')), { code: '42501' });
  await assert.rejects(bob.download(path));
  await bob.remove([path]);
  assert.equal((await alice.download(path)).toString(), 'archivo');
  const page = await ok('/items?filter=link&tag=Lecturas&q=' + encodeURIComponent('Documentación'));
  assert.equal(page.items[0].id, id);
  assert.equal(page.items[0].tags.length, 2);
  assert.equal(page.items[0].user_id, undefined);
});
test('edición, filtros, favoritos, restauración y purga', async () => {
  const code = '  const text = "<script>";\n';
  const { id } = await ok('/items', 'POST', {
    tipo: 'code',
    titulo: 'Código',
    contenido_texto: code,
    lenguaje_codigo: 'javascript',
  });
  const url = '/items?id=' + id;
  assert.equal((await ok(url)).contenido_texto, code);
  assert.equal((await call(url, 'DELETE')).status, 409);
  await ok(url, 'PATCH', { favorito: true });
  assert.equal((await ok('/items?filter=favorites')).items[0].id, id);
  await ok(url, 'PATCH', { is_deleted: true });
  assert.equal((await ok('/items?filter=trash')).items[0].id, id);
  assert.equal((await ok('/items?filter=favorites')).items.length, 0);
  await ok(url, 'PATCH', { is_deleted: false });
  await ok(url, 'PATCH', { is_deleted: true });
  await ok(url, 'DELETE');
  assert.equal((await call(url)).status, 404);
});
test('archivo privado, reemplazo con limpieza y borrado definitivo', async () => {
  const post = await ok('/upload', 'POST', multipart('Versión 1'));
  const file = '/upload?id=' + post.id;
  const { archivo_path } = await alice.rpc('item', { p_id: post.id });
  assert.equal((await call(file, 'GET', undefined, 'bob')).status, 404);
  const first = await call(file + '&inline=1');
  assert.match(first.headers.get('Content-Disposition'), /^attachment/);
  assert.equal(await first.text(), 'Versión 1');
  const result = await ok('/upload', 'POST', multipart('Versión 2', post.id));
  assert.ok(result.cleaned);
  await assert.rejects(alice.download(archivo_path));
  assert.equal(await (await call(file)).text(), 'Versión 2');
  await ok('/items?id=' + post.id, 'PATCH', { is_deleted: true });
  const purged = await ok('/items?id=' + post.id, 'DELETE');
  assert.ok(purged.cleaned);
  assert.equal((await call(file)).status, 404);
});
test('tipo detectado por contenido, límites, extensiones falsas', async () => {
  const photo = await readFile('public/assets/lago.webp');
  assert.equal((await inspect(new File([photo], 'Foto.webp'))).archivo_mime, 'image/webp');
  await assert.rejects(inspect(new File([photo], 'Foto.pdf', { type: 'application/pdf' })), { status: 415 });
  await assert.rejects(inspect(new File(['<svg/>'], 'Foto.jpg', { type: 'image/jpeg' })), { status: 415 });
  await assert.rejects(inspect(new File([Buffer.alloc(MAX_FILE + 1)], 'Foto.png')), { status: 413 });
});
test('sin secretos ni persistencia de tokens en el cliente', async () => {
  for (const filename of await readdir('public')) {
    if (!/\.(html|js|css)$/.test(filename)) continue;
    const content = await readFile('public/' + filename, 'utf8');
    assert.doesNotMatch(
      content,
      /supabase|service_role|access_token|sessionStorage|localStorage|sb_publishable/i,
    );
  }
});

test('la cuota incluye la papelera hasta purgar el archivo', async () => {
  await db.exec('create or replace function public.vault_capacity() returns bigint language sql immutable as $$ select 5::bigint $$');
  const file = await ok('/upload','POST',multipart('12345'));
  assert.equal((await ok('/items')).capacity,5);
  await ok('/items?id='+file.id,'PATCH',{is_deleted:true});
  assert.equal((await call('/upload','POST',multipart('6'))).status,409);
  await ok('/items?id='+file.id,'DELETE');
  assert.ok((await ok('/upload','POST',multipart('6'))).id);
});

test('rechaza JSON que no es un objeto e informa los métodos permitidos', async () => {
  for (const data of [null, [], 'texto', 4]) {
    assert.equal((await call('/items', 'POST', data)).status, 400);
  }
  const response = await call('/items', 'PUT');
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'GET, POST, PATCH, DELETE');
});
