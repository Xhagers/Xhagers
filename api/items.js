import { route, body, cleanup } from '../server/http.js';
import { check, fields, text, uuid } from '../server/validation.js';

export default route(['GET', 'POST', 'PATCH', 'DELETE'], async ({ req, query, db, user }) => {
  const rawId = query.get('id');
  const p_id = rawId === null ? null : uuid(rawId);
  if (req.method === 'GET') {
    if (p_id) {
      const item = await db.rpc('item', { p_id });
      check(item, 'Recurso no encontrado.', 404);
      return { contenido_texto: item.contenido_texto };
    }
    const p_offset = Number(query.get('offset') || 0);
    const p_filter = query.get('filter') || 'all';
    check(Number.isSafeInteger(p_offset) && p_offset >= 0 && p_offset < 2147483647);
    check(['all', 'trash', 'favorites', 'link', 'code', 'file'].includes(p_filter));
    const page = await db.rpc('list', {
      p_offset,
      p_filter,
      p_query: text(query.get('q') || '', 120, false),
      p_tag: text(query.get('tag') || '', 32, false),
    });
    const fullName = user.user_metadata?.full_name;
    const name = (typeof fullName === 'string' && fullName.trim().slice(0,100)) || user.email.split('@')[0];
    return {
      ...page,
      hasMore: page.items.length === 100,
      user: { name, email: user.email },
      demo: !!db.demo,
    };
  }
  if (req.method === 'DELETE') {
    check(p_id && (await db.rpc('purge', { p_id })), 'El recurso debe estar en la papelera.', 409);
    return { ok: true, cleaned: await cleanup(db) };
  }
  check(req.method === 'POST' ? !p_id : p_id);
  const data = await body(req);
  let p_data;
  if (p_id && typeof data?.is_deleted === 'boolean') p_data = { is_deleted: data.is_deleted };
  else if (p_id && typeof data?.favorito === 'boolean') p_data = { favorito: data.favorito };
  else {
    p_data = fields(data);
    check(p_id || p_data.tipo !== 'file', 'Adjunta un archivo.');
  }
  const id = await db.rpc('save', { p_id, p_data });
  check(id, 'Recurso no encontrado.', 404);
  return { id };
});
