import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { ApiError, check } from '../server/validation.js';

// Simula los esquemas de plataforma, pero ejecuta el SQL real con el rol authenticated.
export async function localDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create table storage.buckets(id text,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,bytes bytea,primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    grant usage on schema auth,storage to authenticated;
    grant select,insert,delete on storage.objects to authenticated;
  `);
  await db.exec(await readFile('supabase/schema.sql', 'utf8'));

  async function account() {
    const id = crypto.randomUUID();
    await db.query('insert into auth.users values($1)', [id]);
    const run = (sql, params = []) =>
      db.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
        return (await tx.query(sql, params)).rows;
      });
    return {
      id,
      run,
      async rpc(name, params) {
        const keys = Object.keys(params);
        const sql =
          'select public.vault_' +
          name +
          '(' +
          keys.map((key, i) => key + ' => $' + (i + 1)).join(',') +
          ') as value';
        try {
          const rows = await run(sql, Object.values(params));
          return rows[0].value;
        } catch (error) {
          if (error.code === 'P0001') throw new ApiError(409, 'No queda suficiente espacio.');
          if (error.code === '22023') throw new ApiError(409, 'Revisa el tipo y el estado del recurso.');
          throw error;
        }
      },
      upload: (name, bytes) => run("insert into storage.objects values('boveda',$1,$2)", [name, bytes]),
      remove: (paths) => run('delete from storage.objects where name=any($1)', [paths]),
      async download(name) {
        const [row] = await run('select bytes from storage.objects where name=$1', [name]);
        check(row, 'Archivo no disponible.', 404);
        return Buffer.from(row.bytes);
      },
    };
  }
  return { db, account };
}
