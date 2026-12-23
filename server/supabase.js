import { ApiError, check } from './validation.js';

// La clave nunca se usa como Bearer. PostgREST y Storage reciben el JWT del usuario.
export function supabase(token) {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const apikey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  check(
    apikey && base && URL.canParse(base) && new URL(base).origin === base && base.startsWith('https://'),
    'Falta configurar la bóveda en el servidor.',
    503,
  );

  async function request(path, method = 'GET', data, mime) {
    const headers = { apikey };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (data !== undefined) headers['Content-Type'] = mime || 'application/json';
    const response = await fetch(base + path, {
      method,
      headers,
      body: mime ? data : JSON.stringify(data),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 204) return;
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 429) throw new ApiError(429, 'Demasiados intentos. Espera un momento.');
      if (path.startsWith('/auth/v1/token') && [400, 401, 422].includes(response.status)) {
        throw new ApiError(401, 'Correo o contraseña incorrectos.');
      }
      if (response.status === 401 || (path === '/auth/v1/user' && response.status === 403)) {
        throw new ApiError(401, 'Vuelve a iniciar sesión.');
      }
      if (result?.code === 'P0001') throw new ApiError(409, 'No queda suficiente espacio.');
      if (result?.code === '22023') throw new ApiError(409, 'Revisa el tipo y el estado del recurso.');
      throw new ApiError(502, 'No se pudo completar la operación en la nube.');
    }
    return result;
  }

  return {
    login: (email, password) => request('/auth/v1/token?grant_type=password', 'POST', { email, password }),
    user: () => request('/auth/v1/user'),
    logout: () => request('/auth/v1/logout?scope=local', 'POST'),
    rpc: (name, params) => request('/rest/v1/rpc/vault_' + name, 'POST', params),
    upload: (path, bytes, mime) => request('/storage/v1/object/boveda/' + path, 'POST', bytes, mime),
    remove: (paths) => request('/storage/v1/object/boveda', 'DELETE', { prefixes: paths }),
    async download(path) {
      const { signedURL } = await request('/storage/v1/object/sign/boveda/' + path, 'POST', {
        expiresIn: 60,
      });
      check(signedURL?.startsWith('/object/sign/boveda/' + path + '?'), 'Descarga no disponible.', 502);
      const file = await fetch(base + '/storage/v1' + signedURL, {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      check(file.ok, 'Descarga no disponible.', 502);
      return Buffer.from(await file.arrayBuffer());
    },
  };
}
