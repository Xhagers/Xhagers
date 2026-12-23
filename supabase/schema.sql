-- Ejecutar una vez en un proyecto Supabase nuevo.
begin;
create table public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  tipo text not null check (tipo in ('file','code','link')),
  titulo text not null check (length(trim(titulo)) between 1 and 120),
  descripcion text not null default '' check (length(descripcion) <= 1000),
  contenido_texto text check (length(contenido_texto) <= 100000),
  url text check (length(url) <= 2048 and url ~ '^https?://'),
  archivo_path text unique,
  archivo_nombre text,
  archivo_mime text,
  archivo_bytes integer check (archivo_bytes between 1 and 4194304),
  lenguaje_codigo text,
  favorito boolean not null default false,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((tipo='file') = (archivo_path is not null) and
         (tipo='file') = (archivo_bytes is not null) and
         (tipo='file') = (archivo_nombre is not null) and
         (tipo='file') = (archivo_mime is not null) and
         (tipo='link') = (url is not null) and
         (tipo='code') = (contenido_texto is not null) and
         (tipo='code') = (lenguaje_codigo is not null)),
  check (archivo_path is null or
    (split_part(archivo_path,'/',1) = user_id::text and archivo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$'))
);

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nombre text not null check (length(trim(nombre)) between 1 and 32),
  color smallint not null check (color between 0 and 5),
  unique(user_id,nombre)
);
create table public.item_tags (
  item_id uuid references public.items on delete cascade,
  tag_id uuid references public.tags on delete cascade,
  primary key (item_id, tag_id)
);
create table public.activity (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  item_id uuid not null references public.items on delete cascade,
  accion text not null,
  fecha timestamptz not null default now()
);
-- Cola transaccional para borrar objetos sustituidos o purgados.
create table public.pending_deletes (
  path text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  check (split_part(path,'/',1)=user_id::text and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}$')
);

create index items_recent on public.items(user_id,updated_at desc,id);
create index items_filter on public.items(user_id,is_deleted,tipo);
create index items_search on public.items using gin (to_tsvector('simple', titulo || ' ' || descripcion));
create index item_tags_reverse on public.item_tags(tag_id,item_id);
create index activity_recent on public.activity(user_id,fecha desc);
create index activity_item on public.activity(item_id);
create index pending_user on public.pending_deletes(user_id);

alter table public.items enable row level security;
alter table public.tags enable row level security;
alter table public.item_tags enable row level security;
alter table public.activity enable row level security;
alter table public.pending_deletes enable row level security;

create policy items_owner on public.items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy tags_owner on public.tags for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy item_tags_owner on public.item_tags for all to authenticated
  using (exists (select from public.items where id=item_id and user_id=auth.uid())
     and exists (select from public.tags where id=tag_id and user_id=auth.uid()))
  with check (exists (select from public.items where id=item_id and user_id=auth.uid())
     and exists (select from public.tags where id=tag_id and user_id=auth.uid()));
create policy activity_owner on public.activity for all to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid() and exists
    (select from public.items where id=item_id and user_id=auth.uid()));
create policy pending_owner on public.pending_deletes for all to authenticated
  using (user_id=auth.uid()) with check (user_id=auth.uid());

revoke all on public.items,public.tags,public.item_tags,public.activity,public.pending_deletes from anon,authenticated;
grant select,insert,update,delete on public.items,public.tags,public.item_tags to authenticated;
grant select,insert on public.activity to authenticated;
grant select,insert,delete on public.pending_deletes to authenticated;

-- Todas las funciones usan el JWT del usuario, sin SECURITY DEFINER.
create function public.vault_capacity() returns bigint language sql immutable security invoker
  set search_path = public, pg_temp as $$ select 1073741824::bigint $$;

create function public.vault_list(p_offset integer, p_filter text, p_query text, p_tag text)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with page as (
    select i.id, i.titulo,i.tipo,i.descripcion,i.url,i.archivo_nombre,i.archivo_mime,i.archivo_bytes,
           i.lenguaje_codigo,i.favorito,i.is_deleted,i.created_at,i.updated_at,
           coalesce((select jsonb_agg(jsonb_build_object('nombre',t.nombre,'color',t.color) order by t.nombre)
              from item_tags j join tags t on t.id=j.tag_id where j.item_id=i.id),'[]') as tags
    from items i where i.user_id=auth.uid()
      and (p_filter='all' or (p_filter='trash' and i.is_deleted) or
          (not i.is_deleted and (p_filter=i.tipo or (p_filter='favorites' and i.favorito))))
      and (p_query='' or to_tsvector('simple',titulo || ' ' || descripcion) @@ plainto_tsquery('simple',p_query))
      and (p_tag='' or exists (select from item_tags j join tags t on t.id=j.tag_id
                                where j.item_id=i.id and t.nombre=p_tag))
    order by i.updated_at desc,i.id limit 100 offset p_offset
  )
  select jsonb_build_object(
    'capacity',vault_capacity(),
    'items',coalesce((select jsonb_agg(page order by updated_at desc,id) from page),'[]'),
    'activity',coalesce((select jsonb_agg(a) from (select item_id,accion,fecha from activity
      where user_id=auth.uid() order by fecha desc,id desc limit 40) a),'[]')
  )
$$;

create function public.vault_item(p_id uuid) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select to_jsonb(i) from items i where id=p_id and user_id=auth.uid()
$$;

create function public.vault_save(p_id uuid,p_data jsonb) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  old_item items;
  v items;
  tag_name text;
  tid uuid;
  action text;
begin
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if p_id is not null then
    select * into old_item from items where id=p_id and user_id=auth.uid() for update;
    if not found then return null; end if;
    if old_item.is_deleted and not (p_data @> '{"is_deleted":false}') then
      raise exception 'restore first' using errcode='22023';
    end if;
  end if;
  v := jsonb_populate_record(old_item,p_data);
  if p_data ? 'archivo_path' and (select coalesce(sum(archivo_bytes),0) from items
      where user_id=auth.uid() and id is distinct from p_id) + v.archivo_bytes > vault_capacity() then
    raise exception 'quota' using errcode='P0001';
  end if;
  if p_id is null then
    insert into items(tipo,titulo,descripcion,contenido_texto,url,lenguaje_codigo,archivo_path,
                      archivo_nombre,archivo_mime,archivo_bytes)
      values(v.tipo,v.titulo,coalesce(v.descripcion,''),v.contenido_texto,v.url,v.lenguaje_codigo,
             v.archivo_path,v.archivo_nombre,v.archivo_mime,v.archivo_bytes) returning id into p_id;
    action := 'create';
  else
    if old_item.tipo <> v.tipo then raise exception 'type' using errcode='22023'; end if;
    update items set titulo=v.titulo, descripcion=v.descripcion, contenido_texto=v.contenido_texto,
      url=v.url, lenguaje_codigo=v.lenguaje_codigo, archivo_path=v.archivo_path,
      archivo_nombre=v.archivo_nombre, archivo_mime=v.archivo_mime, archivo_bytes=v.archivo_bytes,
      favorito=v.favorito,is_deleted=v.is_deleted,updated_at=now()
      where id=p_id and user_id=auth.uid();
    if old_item.archivo_path is distinct from v.archivo_path then
      insert into pending_deletes(path) values (old_item.archivo_path);
    end if;
    action := case when p_data ? 'is_deleted' then case when v.is_deleted then 'trash' else 'restore' end
                   when p_data ? 'favorito' then case when v.favorito then 'star' else 'unstar' end
                   else 'update' end;
  end if;
  if p_data ? 'tags' then
    delete from item_tags where item_id=p_id;
    for tag_name in select distinct jsonb_array_elements_text(p_data->'tags') loop
      insert into tags(nombre,color) values(tag_name, (hashtext(tag_name) & 2147483647) % 6)
        on conflict(user_id,nombre) do update set nombre=excluded.nombre returning id into tid;
      insert into item_tags values(p_id,tid);
    end loop;
    delete from tags t where user_id=auth.uid() and not exists(select from item_tags where tag_id=t.id);
  end if;
  insert into activity(item_id,accion) values(p_id,action);
  return p_id;
end $$;

create function public.vault_purge(p_id uuid) returns boolean
language plpgsql security invoker set search_path = public, pg_temp as $$
declare old_path text;
begin
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  delete from items where user_id=auth.uid() and id=p_id and is_deleted returning archivo_path into old_path;
  if not found then return false; end if;
  if old_path is not null then insert into pending_deletes(path) values(old_path); end if;
  delete from tags t where user_id=auth.uid() and not exists(select from item_tags where tag_id=t.id);
  return true;
end $$;

create function public.vault_cleanup(p_done text[]) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  delete from pending_deletes where user_id=auth.uid() and path=any(p_done);
  return (select coalesce(jsonb_agg(path),'[]') from (select path from pending_deletes
          where user_id=auth.uid() limit 50) q);
end $$;

revoke execute on function public.vault_capacity,public.vault_list,public.vault_item,public.vault_save,public.vault_purge,public.vault_cleanup from public,anon;
grant execute on function public.vault_capacity,public.vault_list,public.vault_item,public.vault_save,public.vault_purge,public.vault_cleanup to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('boveda','boveda',false,4194304,array[
  'application/pdf','image/jpeg','image/png','image/webp','image/gif','text/plain','application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);
create policy boveda_read on storage.objects for select to authenticated
  using (bucket_id='boveda' and (storage.foldername(name))[1]=auth.uid()::text);
create policy boveda_create on storage.objects for insert to authenticated
  with check (bucket_id='boveda' and (storage.foldername(name))[1]=auth.uid()::text);
create policy boveda_delete on storage.objects for delete to authenticated
  using (bucket_id='boveda' and (storage.foldername(name))[1]=auth.uid()::text);
commit;
