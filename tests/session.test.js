import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionScope, StaleSessionError } from '../public/session.js';
import { body } from '../server/http.js';

test('cerrar sesión cancela solicitudes previas sin impedir una nueva sesión', async () => {
  const scope = new SessionScope();
  const previous = scope.signal;
  const response = new Promise((resolve) => setTimeout(() => resolve('dato'), 10));
  const pending = response.then((value) => {
    scope.assert(previous);
    return value;
  });
  const rejected = assert.rejects(pending, StaleSessionError);
  scope.invalidate();
  assert.equal(previous.aborted, true);
  assert.equal(scope.signal.aborted, false);
  scope.assert(scope.signal);
  await rejected;
});

test('respeta el límite del cuerpo JSON aunque Vercel ya lo haya interpretado', async () => {
  const request = (parsed) => ({ headers: { 'content-type': 'application/json' }, body: parsed });
  assert.deepEqual(await body(request({ titulo: 'Hola' })), { titulo: 'Hola' });
  await assert.rejects(body(request({ texto: 'á'.repeat(330000) })), { status: 413 });
  await assert.rejects(body(request(['no es un objeto de campos'])), { status: 400 });
});
