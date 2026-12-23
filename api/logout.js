import { route, setCookie } from '../server/http.js';

export default route(
  ['POST'],
  async ({ res, db, token }) => {
    setCookie(res, '', 0);
    if (token) await db.logout();
    return { ok: true };
  },
  false,
);
