import { route, body, setCookie } from '../server/http.js';
import { check, text } from '../server/validation.js';

export default route(
  ['POST'],
  async ({ req, res, db }) => {
    const data = await body(req);
    if (db.demo && data?.demo === true) {
      const session = await db.login();
      setCookie(res, session.access_token, session.expires_in);
      return { ok: true };
    }
    const email = text(data?.email, 254);
    const password = data.password;
    check(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
        typeof password === 'string' &&
        password.length &&
        password.length <= 1024,
      'Revisa el correo y la contraseña.',
    );
    const session = await db.login(email, password);
    check(session.access_token && session.expires_in > 0, 'Error de autenticación.', 502);
    setCookie(res, session.access_token, Math.min(3600, Math.floor(session.expires_in)));
    return { ok: true };
  },
  false,
);
