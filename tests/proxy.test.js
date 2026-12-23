import test from 'node:test';
import assert from 'node:assert/strict';
import { supabase } from '../server/supabase.js';

test('el proxy usa el JWT de usuario para RLS y no reenvía secretos al descargar', async (t) => {
  const base = 'https://storage.example.test';
  process.env.SUPABASE_URL = base;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
  const path = crypto.randomUUID() + '/' + crypto.randomUUID();
  const signed = '/object/sign/boveda/' + path + '?token=temporal';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push(url);
    if (url.endsWith(signed)) {
      assert.equal(opts.headers, undefined);
      return new Response('archivo');
    }
    assert.equal(opts.headers.apikey, 'test-only');
    assert.equal(opts.headers.Authorization, 'Bearer user-session');
    if (url.endsWith('/sign/boveda/' + path)) {
      assert.deepEqual(JSON.parse(opts.body), { expiresIn: 60 });
      return Response.json({ signedURL: signed });
    }
    return Response.json({ items: [] });
  });
  const db = supabase('user-session');
  await db.user();
  await db.rpc('list', {});
  await db.upload(path, Buffer.from('archivo'), 'text/plain');
  assert.equal((await db.download(path)).toString(), 'archivo');
  await db.remove([path]);
  assert.deepEqual(
    calls.map((s) => s.slice(base.length)),
    [
      '/auth/v1/user',
      '/rest/v1/rpc/vault_list',
      '/storage/v1/object/boveda/' + path,
      '/storage/v1/object/sign/boveda/' + path,
      '/storage/v1' + signed,
      '/storage/v1/object/boveda',
    ],
  );
});
