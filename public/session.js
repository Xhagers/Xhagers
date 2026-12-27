/** Invalidate asynchronous work as soon as the active session changes. */
export class StaleSessionError extends Error {
  constructor() {
    super('La sesión cambió.');
    this.name = 'StaleSessionError';
  }
}

export class SessionScope {
  #controller = new AbortController();

  get signal() {
    return this.#controller.signal;
  }

  invalidate() {
    this.#controller.abort();
    this.#controller = new AbortController();
  }

  assert(signal) {
    if (signal !== this.signal || signal.aborted) throw new StaleSessionError();
  }
}
