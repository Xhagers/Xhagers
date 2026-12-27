import { supabase } from './supabase.js';
import { ApiError, check, MAX_FILE, uuid } from './validation.js';

export const adapter = Symbol('backend local');
export const cookieName = '__Host-boveda';
export function setCookie(res, token, seconds) {
  res.setHeader(
    'Set-Cookie',
    cookieName + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds,
  );
}

export async function body(req, multipart = false) {
  const contentType = req.headers['content-type'] || '';
  check(
    (multipart ? /^multipart\/form-data;/i : /^application\/json(;|$)/i).test(contentType),
    'Formato no admitido.',
    415,
  );
  const max = multipart ? MAX_FILE + 32768 : 650000;
  check(!(Number(req.headers['content-length']) > max), 'Solicitud demasiado grande.', 413);
  // Vercel puede entregar JSON ya interpretado o el cuerpo sin procesar.
  let parsed;
  try {
    parsed = req.body;
  } catch {
    throw new ApiError(400, 'Solicitud incompleta.');
  }
  if (!multipart && parsed && typeof parsed === 'object' && !Buffer.isBuffer(parsed)) {
    let serialized;
    try {
      serialized = JSON.stringify(parsed);
    } catch {
      throw new ApiError(400, 'Solicitud incompleta.');
    }
    check(Buffer.byteLength(serialized) <= max, 'Solicitud demasiado grande.', 413);
    check(!Array.isArray(parsed), 'Datos no válidos.');
    return parsed;
  }
  const chunks = [];
  let size = 0;
  // Los helpers de Vercel reenvían multipart mediante los eventos data/end.
  if (parsed == null) {
    await new Promise((resolve, reject) => {
      req.on('data', (part) => {
        size += part.length;
        if (size <= max) chunks.push(part);
      });
      req.on('end', resolve);
      req.on('error', reject);
      req.on('aborted', () => reject(new ApiError(400, 'Solicitud interrumpida.')));
    });
    check(size <= max, 'Solicitud demasiado grande.', 413);
  } else {
    check(Buffer.byteLength(parsed) <= max, 'Solicitud demasiado grande.', 413);
    chunks.push(Buffer.from(parsed));
  }
  try {
    const raw = Buffer.concat(chunks);
    if (multipart) return await new Response(raw, { headers: { 'Content-Type': contentType } }).formData();
    const data = JSON.parse(raw.toString());
    check(data && typeof data === 'object' && !Array.isArray(data), 'Datos no válidos.');
    return data;
  } catch {
    throw new ApiError(400, 'Solicitud incompleta.');
  }
}

export function route(methods, handler, requireAuth = true) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      if (!methods.includes(req.method)) {
        res.setHeader('Allow', methods.join(', '));
        throw new ApiError(405, 'Método no permitido.');
      }
      const { origin, host, cookie = '' } = req.headers;
      if (req.method !== 'GET') {
        check(
          req.headers['x-boveda'] === '1' &&
            (!origin || (URL.canParse(origin) && new URL(origin).host === host)) &&
            (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'),
          'Origen no admitido.',
          403,
        );
      }
      const token = cookie
        .split(/;\s*/)
        .find((c) => c.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1);
      if (requireAuth) check(token, 'Inicia sesión.', 401);
      const db = (req[adapter] || supabase)(req.url.split('?')[0] === '/api/login' ? undefined : token);
      const user = requireAuth ? await db.user() : null;
      if (requireAuth) uuid(user.id);
      const query = new URL(req.url, 'http://localhost').searchParams;
      const result = await handler({ req, res, db, user, query, token });
      if (!res.writableEnded) res.end(JSON.stringify(result));
    } catch (error) {
      const known = error instanceof ApiError;
      res.statusCode = known ? error.status : 500;
      if (res.statusCode === 401) setCookie(res, '', 0);
      if (!known) console.error('Error interno de la bóveda', error.name, error.code);
      res.end(JSON.stringify({ error: known ? error.message : 'Error interno. Vuelve a intentarlo.' }));
    }
  };
}

export async function cleanup(db) {
  try {
    const paths = await db.rpc('cleanup', { p_done: [] });
    if (!paths.length) return true;
    await db.remove(paths);
    return !(await db.rpc('cleanup', { p_done: paths })).length;
  } catch {
    return false;
  }
}
