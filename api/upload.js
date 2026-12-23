import { route, body, cleanup } from '../server/http.js';
import { ApiError, check, fields, inspect, uuid } from '../server/validation.js';

export default route(['GET', 'POST'], async ({ req, res, db, user, query }) => {
  if (req.method === 'GET') {
    const row = await db.rpc('item', { p_id: uuid(query.get('id')) });
    check(row?.tipo === 'file' && row.archivo_path.startsWith(user.id + '/'), 'Archivo no encontrado.', 404);
    const inline =
      query.get('inline') === '1' && /^(image\/(webp|gif|jpeg|png)|application\/pdf)$/.test(row.archivo_mime);
    const bytes = await db.download(row.archivo_path);
    check(bytes.length === row.archivo_bytes, 'Archivo incompleto.', 502);
    const name = encodeURIComponent(row.archivo_nombre).replace(/'/g, '%27');
    res.setHeader('Content-Type', inline ? row.archivo_mime : 'application/octet-stream');
    res.setHeader('Content-Disposition', (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + name);
    res.setHeader('Content-Length', bytes.length);
    return res.end(bytes);
  }
  const form = await body(req, true);
  let data;
  try {
    data = JSON.parse(form.get('metadata'));
  } catch {
    throw new ApiError(400, 'Metadatos no válidos.');
  }
  const p_data = fields(data);
  check(p_data.tipo === 'file');
  const p_id = data.id ? uuid(data.id) : null;
  const { bytes, ...info } = await inspect(form.get('file'));
  const path = user.id + '/' + crypto.randomUUID();
  await db.upload(path, bytes, info.archivo_mime);
  let id;
  try {
    id = await db.rpc('save', { p_id, p_data: { ...p_data, ...info, archivo_path: path } });
    check(id, 'Archivo no encontrado.', 404);
  } catch (error) {
    // Un fallo de red puede ocultar una transacción ya confirmada.
    if (error.status < 500) await db.remove([path]).catch(() => {});
    throw error;
  }
  return { id, cleaned: await cleanup(db) };
});
