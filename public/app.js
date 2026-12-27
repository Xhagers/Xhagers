import {
  $,
  labels,
  types,
  languages,
  esc,
  icon,
  action,
  empty,
  bytes,
  size,
  image,
  fileURL,
  plural,
  normalize,
  safeURL,
  tagButtons,
  row,
  timeline,
  dashboard,
} from './ui.js';
import { SessionScope, StaleSessionError } from './session.js';

const session = new SessionScope();
let endingSession = false;

let state,
  tags = [],
  view = 'home',
  tag = '',
  generation = 0,
  timer,
  lockTimer;
const workspace = $('workspace'),
  search = $('search'),
  panel = $('panel'),
  editor = $('editor'),
  form = $('item-form');
const main = document.querySelector('main');
for (const el of document.querySelectorAll('[data-i]')) el.outerHTML = icon(el.dataset.i);
const find = (id) => state.items.find((i) => i.id === id);
const menu = (key, label, name, danger = false) =>
  action(key, label, name, 'menu-action' + (danger ? ' danger' : ''));
const option = (value, label) => '<option value="' + esc(value) + '">' + esc(label) + '</option>';
const toggle = (attr, key, label, on) =>
  '<button type="button" data-' +
  attr +
  '="' +
  key +
  '" aria-pressed="' +
  on +
  '">' +
  esc(label) +
  '</button>';
function notify(message) {
  const toast = $('toast');
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(toast);
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (toast.hidden = true), 3200);
}
function closeDialogs() {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  document.body.append($('toast'));
}
function lock() {
  session.invalidate();
  generation++;
  clearTimeout(lockTimer);
  closeDialogs();
  state = null;
  editing = current = null;
  $('accept').onclick = null;
  $('accept').disabled = false;
  $('confirm').querySelector('p').textContent = '';
  $('filename').textContent = '';
  $('panel-title').textContent = '';
  $('confirm-title').textContent = '';
  $('toast').textContent = '';
  $('toast').hidden = true;
  clearTimeout(timer);
  $('feature-star').hidden = true;
  delete $('feature-star').dataset.star;
  $('meter').value = 0;
  $('login').reset();
  form.querySelector('.error').textContent = '';
  tags = [];
  search.value = '';
  view = 'home';
  tag = '';
  for (const id of [
    'feature',
    'recent',
    'activity',
    'tags',
    'results',
    'suggestions',
    'tag-filter',
    'panel-body',
    'username',
    'greeting',
    'avatar',
    'summary',
    'shortcuts',
    'amount',
    'percent',
    'legend',
    'trash-count',
    'count',
  ]) {
    $(id).replaceChildren();
  }
  form.reset();
  workspace.hidden = true;
  $('access').hidden = false;
  $('access').querySelector('.error').textContent = '';
  const demo = document.documentElement.hasAttribute('data-demo');
  $('login').hidden = demo;
  if ($('login').elements.password.type === 'text') $('reveal').click();
  $('enter-demo').hidden = !demo;
  if (demo) $('privacy').textContent = 'Entorno de prueba con datos en memoria';
}
async function api(path, method = 'GET', data) {
  const signal = session.signal;
  const headers = { 'X-Boveda': '1' };
  const multipart = data instanceof FormData;
  if (data && !multipart) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch('/api/' + path, {
      method,
      headers,
      body: multipart ? data : JSON.stringify(data),
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    session.assert(signal);
    throw error;
  }
  session.assert(signal);
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    session.assert(signal);
    if (response.status === 401 && path !== 'login') lock();
    throw Error(failure?.error || 'Error de conexión. Inténtalo de nuevo.');
  }
  try {
    const result = await (method === 'GET' && path.startsWith('upload?') ? response.blob() : response.json());
    session.assert(signal);
    return result;
  } catch (error) {
    session.assert(signal);
    throw error;
  }
}

async function login(credentials) {
  if (endingSession) return;
  const error = $('access').querySelector('.error');
  error.textContent = '';
  try {
    await api('login', 'POST', credentials);
    sessionEvents?.postMessage('login');
    $('login').reset();
    await refresh();
  } catch (e) {
    if (!(e instanceof StaleSessionError)) error.textContent = e.message;
  }
}
$('login').onsubmit = async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  await login(Object.fromEntries(new FormData($('login'))));
  button.disabled = false;
};
$('enter-demo').onclick = () => login({ demo: true });
$('reveal').onclick = () => {
  const input = $('login').elements.password;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('reveal').innerHTML = icon(show ? 'eye-off' : 'eye');
  $('reveal').title = show ? 'Ocultar contraseña' : 'Mostrar contraseña';
  $('reveal').setAttribute('aria-label', $('reveal').title);
};
async function refresh() {
  const turn = ++generation;
  const signal = session.signal;
  const next = await api('items');
  while (next.hasMore) {
    session.assert(signal);
    const page = await api('items?offset=' + next.items.length);
    session.assert(signal);
    if (turn !== generation) return;
    next.items.push(...page.items);
    next.hasMore = page.hasMore;
  }
  session.assert(signal);
  if (turn !== generation) return;
  state = next;
  $('toast').hidden = true;
  workspace.hidden = false;
  $('access').hidden = true;
  tags = [
    ...new Map(
      state.items
        .filter((i) => !i.is_deleted)
        .flatMap((i) => i.tags)
        .map((t) => [t.nombre, t]),
    ).values(),
  ];
  $('tag-filter').innerHTML =
    option('', 'Todas las etiquetas') + tags.map((t) => option(t.nombre, t.nombre)).join('');
  if (!tags.some((t) => t.nombre === tag)) tag = '';
  const picked = dashboard(state, tags);
  if (picked?.tipo === 'code') {
    api('items?id=' + picked.id)
      .then((data) => {
        if (turn !== generation) return;
        const pre = document.createElement('pre');
        pre.textContent = data.contenido_texto.slice(0, 500);
        $('feature').querySelector('.cover').replaceChildren(pre);
      })
      .catch(() => {});
  }
  render();
  resetLock();
}
function resetLock() {
  clearTimeout(lockTimer);
  if (state) lockTimer = setTimeout(() => logout('Sesión cerrada por inactividad.'), 15 * 60 * 1000);
}
for (const event of ['pointerdown', 'keydown', 'scroll'])
  document.addEventListener(event, resetLock, { passive: true });
async function logout(message = 'Sesión cerrada.') {
  if (endingSession) return;
  endingSession = true;
  lock();
  const submit = $('login').querySelector('[type=submit]');
  submit.disabled = true;
  $('enter-demo').disabled = true;
  sessionEvents?.postMessage('logout');
  try {
    await api('logout', 'POST');
    notify(message);
  } catch (error) {
    if (!(error instanceof StaleSessionError))
      notify('No se pudo confirmar el cierre remoto. Cierra el navegador.');
  } finally {
    endingSession = false;
    submit.disabled = false;
    $('enter-demo').disabled = false;
  }
}

function render() {
  const home = view === 'home';
  $('crumb').textContent = labels[view];
  main.classList.toggle('browse', !home);
  $('overview').hidden = !home;
  $('collection').hidden = home;
  for (const button of document.querySelectorAll('nav button')) {
    if (button.dataset.go === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (home) return;
  $('list-title').textContent = search.value ? 'Resultados' : labels[view];
  $('filters').innerHTML = ['all', 'file', 'link', 'code', 'favorites', 'trash']
    .map((k) => toggle('filter', k, k === 'all' ? 'Todo' : labels[k], view === k))
    .join('');
  $('tag-filter').value = tag;
  const query = normalize(search.value.trim());
  const result = state.items.filter((i) => {
    const matches =
      view === 'trash'
        ? i.is_deleted
        : !i.is_deleted && (view === 'all' || view === i.tipo || (view === 'favorites' && i.favorito));
    return (
      matches &&
      (!tag || i.tags.some((t) => t.nombre === tag)) &&
      (!query ||
        normalize(
          [
            i.titulo,
            i.descripcion,
            i.archivo_nombre,
            i.url,
            i.lenguaje_codigo,
            ...i.tags.map((t) => t.nombre),
          ].join(' '),
        ).includes(query))
    );
  });
  if ($('sort').value === 'name') result.sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'));
  if ($('sort').value === 'size') result.sort((a, b) => b.archivo_bytes - a.archivo_bytes);
  $('count').textContent = plural(result.length, 'recurso');
  $('results').innerHTML =
    result.map((i) => row(i, true)).join('') ||
    empty(
      view === 'trash' && !query ? 'La papelera está vacía.' : 'No hay recursos que coincidan.',
      'search',
    );
}
function browse(key, selected = '') {
  closeDialogs();
  search.value = '';
  view = key;
  tag = selected;
  render();
  window.scrollTo(0, 0);
}
search.oninput = () => {
  if (view === 'home') view = 'all';
  render();
};
$('sort').onchange = render;
$('tag-filter').onchange = (e) => {
  tag = e.target.value;
  render();
};
$('shortcut').onclick = () => search.focus();
if (/Mac/.test(navigator.platform)) $('shortcut').textContent = '⌘ K';
document.addEventListener('keydown', (e) => {
  if (!state || document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    search.select();
  }
  if (e.key === 'Escape') browse('home');
});

function openPanel(title, content, wide = false) {
  $('panel-title').textContent = title;
  $('panel-body').innerHTML = content;
  panel.classList.toggle('wide', wide);
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}
function ask(title, message, label, callback) {
  $('confirm-title').textContent = title;
  $('confirm').querySelector('p').textContent = message;
  $('accept').textContent = label;
  $('accept').classList.toggle('danger', label === 'Eliminar');
  $('accept').onclick = async () => {
    const signal = session.signal;
    $('accept').disabled = true;
    try {
      await callback();
    } catch (e) {
      if (!(e instanceof StaleSessionError)) notify(e.message);
    } finally {
      if (signal === session.signal) {
        $('accept').disabled = false;
        $('confirm').close();
      }
    }
  };
  $('confirm').showModal();
}
function settings() {
  const { user, demo } = state;
  openPanel(
    'Configuración',
    '<div class="identity">' +
      (demo ? '<img src="/assets/avatar.webp" alt="">' : icon('user-round')) +
      '<div>' +
      esc(user.name) +
      '<small>' +
      esc(user.email) +
      '</small></div></div>' +
      (demo
        ? '<p class="muted">Demo local compartida. Se reinicia al detener el servidor. No subas datos privados.</p>'
        : '') +
      '<p class="muted">La sesión se cierra tras 15 minutos de inactividad.</p>' +
      menu('all', 'Todos los recursos', 'layout-grid') +
      menu('storage', 'Almacenamiento', 'cloud') +
      menu('tags', 'Etiquetas', 'tags') +
      menu('trash', 'Papelera', 'trash-2') +
      menu('sync', 'Actualizar datos', 'refresh-cw') +
      menu('logout', 'Cerrar sesión', 'log-out', true),
  );
}
$('account').onclick = settings;
function storage() {
  const files = state.items.filter((i) => i.tipo === 'file');
  openPanel(
    'Almacenamiento',
    '<p>' +
      bytes(size(files)) +
      ' de ' +
      bytes(state.capacity) +
      ' usados</p>' +
      '<p class="muted">Los archivos de la papelera ocupan espacio hasta que los elimines definitivamente. El límite por archivo es de 4 MB.</p>' +
      menu('file', 'Documentos · ' + bytes(size(files.filter((i) => !i.is_deleted))), 'folder') +
      menu('trash', 'Papelera · ' + bytes(size(files.filter((i) => i.is_deleted))), 'trash-2'),
  );
}

let editing, kind;
form.elements.lenguaje_codigo.innerHTML = Object.entries(languages)
  .map(([v, k]) => option(v, k))
  .join('');
function selectType(key) {
  kind = key;
  $('types').hidden = !!editing;
  $('types').innerHTML = Object.keys(types)
    .map((k) => toggle('kind', k, types[k], key === k))
    .join('');
  for (const group of form.querySelectorAll('[data-type]')) {
    group.hidden = group.dataset.type !== key;
    for (const control of group.querySelectorAll('input,textarea,select')) control.disabled = group.hidden;
  }
}
function edit(i) {
  closeDialogs();
  editing = i;
  form.reset();
  form.querySelector('.error').textContent = '';
  $('editor-title').textContent = i ? 'Editar recurso' : 'Nuevo recurso';
  $('filename').textContent = i?.archivo_nombre
    ? 'Sustituir ' + i.archivo_nombre
    : 'Seleccionar o soltar un archivo';
  form.elements.file.required = !i;
  if (i) {
    for (const key of ['titulo', 'url', 'descripcion', 'contenido_texto', 'lenguaje_codigo'])
      form.elements[key].value = i[key] || '';
    form.elements.tags.value = i.tags.map((t) => t.nombre).join(', ');
  }
  $('suggestions').innerHTML = tagButtons(tags.slice(0, 6)).replaceAll('<button ', '<button type="button" ');
  selectType(i?.tipo || (Object.hasOwn(types, view) ? view : 'file'));
  editor.showModal();
  form.elements.titulo.focus();
}
form.elements.file.onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $('filename').textContent = file.name;
  if (!form.elements.titulo.value.trim()) form.elements.titulo.value = file.name.slice(0, 120);
  form.querySelector('.error').textContent = file.size > 4194304 ? 'El archivo supera los 4 MB.' : '';
};
const splitTags = () => [
  ...new Set(
    form.elements.tags.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];
async function save(data, file, id) {
  if (file?.name) {
    if (file.size > 4194304) throw Error('El archivo supera los 4 MB.');
    const multipart = new FormData();
    multipart.set('metadata', JSON.stringify({ ...data, id }));
    multipart.set('file', file);
    return api('upload', 'POST', multipart);
  }
  return api(id ? 'items?id=' + id : 'items', id ? 'PATCH' : 'POST', data);
}
form.onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const file = data.file;
  delete data.file;
  data.tipo = kind;
  data.tags = splitTags();
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  button.textContent = 'Guardando…';
  try {
    const result = await save(data, file, editing?.id);
    if (!state) return;
    editor.close();
    if (!editing && view !== 'home') browse('all');
    await updated(result, 'Recurso guardado.');
  } catch (error) {
    if (error instanceof StaleSessionError) return;
    if (!state) notify(error.message);
    else form.querySelector('.error').textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = 'Guardar';
  }
};
async function updated(result, message) {
  closeDialogs();
  if (!state) return;
  try {
    await refresh();
  } catch (error) {
    if (error instanceof StaleSessionError) return;
    notify('Se guardó el cambio. Actualiza para verlo.');
    return;
  }
  notify(result.cleaned === false ? 'Cambio guardado. Limpieza de archivos pendiente.' : message);
}
async function change(i, data, message) {
  const result = await api('items?id=' + i.id, data ? 'PATCH' : 'DELETE', data);
  await updated(result, message);
}
const star = (i) =>
  change(i, { favorito: !i.favorito }, i.favorito ? 'Quitado de favoritos.' : 'Añadido a favoritos.');

let current;
async function resource(i) {
  if (i.tipo !== 'code') return i;
  return { ...i, ...(await api('items?id=' + i.id)) };
}
function options(i) {
  current = i;
  let list = menu('preview', 'Vista previa', 'eye');
  if (i.is_deleted)
    list +=
      menu('restore', 'Restaurar', 'undo-2') + menu('purge', 'Eliminar definitivamente', 'trash-2', true);
  else
    list +=
      menu('edit', 'Editar', 'pencil') +
      menu('star', i.favorito ? 'Quitar de favoritos' : 'Añadir a favoritos', 'star') +
      menu('copy', i.tipo === 'file' ? 'Duplicar archivo' : 'Copiar ' + types[i.tipo].toLowerCase(), 'copy') +
      menu('download', 'Descargar', 'download') +
      menu('remove', 'Mover a la papelera', 'trash-2', true);
  openPanel(i.titulo, list);
}
async function preview(i) {
  const signal = session.signal;
  const full = await resource(i);
  session.assert(signal);
  if (!state) return;
  current = full;
  let content = '';
  if (image(i)) content = '<img class="preview" src="' + fileURL(i) + '" alt="' + esc(i.titulo) + '">';
  else if (i.archivo_mime === 'application/pdf')
    content = '<iframe title="Vista previa del PDF" src="' + fileURL(i) + '"></iframe>';
  else if (i.tipo === 'link' && safeURL(i.url))
    content =
      '<a href="' +
      esc(i.url) +
      '" target="_blank" rel="noopener noreferrer">' +
      esc(i.url) +
      ' ' +
      icon('external-link') +
      '</a>';
  else if (i.tipo === 'code')
    content = '<small>' + esc(languages[i.lenguaje_codigo] || 'Código') + '</small><pre><code></code></pre>';
  else if (i.archivo_mime === 'text/plain') {
    const blob = await api('upload?id=' + i.id);
    content = '<pre><code>' + esc(await blob.slice(0, 100000).text()) + '</code></pre>';
  } else content = empty('Descarga el archivo para abrirlo en tu dispositivo.', 'file');
  session.assert(signal);
  if (!state) return;
  const meta =
    i.tipo === 'file' ? '<small>' + esc(i.archivo_nombre) + ' · ' + bytes(i.archivo_bytes) + '</small>' : '';
  const buttons = i.is_deleted
    ? action('restore', 'Restaurar', 'undo-2', 'primary')
    : action('edit', 'Editar', 'pencil', 'soft') +
      action(
        'copy',
        i.tipo === 'file' ? 'Duplicar' : 'Copiar ' + types[i.tipo].toLowerCase(),
        'copy',
        'soft',
      );
  openPanel(
    i.titulo,
    content +
      meta +
      (i.descripcion ? '<p class="notes">' + esc(i.descripcion) + '</p>' : '') +
      '<div class="chips">' +
      tagButtons(i.tags) +
      '</div><footer>' +
      buttons +
      action('download', 'Descargar', 'download', 'primary') +
      '<button class="icon-btn" data-options="' +
      i.id +
      '" aria-label="Más opciones">' +
      icon('ellipsis') +
      '</button></footer>',
    i.tipo !== 'link',
  );
  if (i.tipo === 'code') {
    const code = panel.querySelector('code');
    code.textContent = full.contenido_texto;
    if (window.hljs?.getLanguage(i.lenguaje_codigo)) {
      code.className = 'language-' + i.lenguaje_codigo;
      window.hljs.highlightElement(code);
    }
  }
}

async function copy(i) {
  const signal = session.signal;
  if (i.tipo === 'file') {
    const blob = await api('upload?id=' + i.id);
    session.assert(signal);
    const file = new File([blob], i.archivo_nombre, { type: i.archivo_mime });
    const data = {
      tipo: 'file',
      titulo: ('Copia de ' + i.titulo).slice(0, 120),
      descripcion: i.descripcion,
      tags: i.tags.map((t) => t.nombre),
    };
    return updated(await save(data, file), 'Archivo duplicado.');
  }
  const data = i.url || i.contenido_texto || (await resource(i)).contenido_texto;
  session.assert(signal);
  await navigator.clipboard.writeText(data);
  session.assert(signal);
  notify('Copiado al portapapeles.');
}
async function download(i) {
  const signal = session.signal;
  const a = document.createElement('a');
  if (i.tipo === 'file') {
    a.href = fileURL(i, false);
    a.download = i.archivo_nombre;
  } else {
    const body = i.url || i.contenido_texto || (await resource(i)).contenido_texto;
    session.assert(signal);
    a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
    a.download = i.titulo.replace(/[/\\]/g, '_') + '.txt';
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  a.click();
}
async function go(key) {
  if (Object.hasOwn(labels, key)) return browse(key);
  const i = current;
  switch (key) {
    case 'new':
      return edit();
    case 'settings':
      return settings();
    case 'storage':
      return storage();
    case 'sync':
      closeDialogs();
      await refresh();
      return notify('Datos actualizados.');
    case 'history':
      return openPanel(
        'Actividad reciente',
        '<div class="timeline">' + timeline(state.activity, state.items) + '</div>',
      );
    case 'tags':
      return openPanel(
        'Etiquetas',
        '<div class="chips">' + (tagButtons(tags) || 'Añade etiquetas al editar un recurso.') + '</div>',
      );
    case 'logout':
      return logout();
    case 'preview':
      return preview(i);
    case 'edit': {
      const item = await resource(i);
      if (state) edit(item);
      return;
    }
    case 'star':
      return star(i);
    case 'copy':
      return copy(i);
    case 'download':
      return download(i);
    case 'restore':
      return change(i, { is_deleted: false }, 'Recurso restaurado.');
    case 'remove':
      return ask(
        'Mover a la papelera',
        'Podrás recuperar «' + i.titulo + '» desde la papelera.',
        'Mover',
        () => change(i, { is_deleted: true }, 'Recurso en la papelera.'),
      );
    case 'purge':
      return ask(
        'Eliminar definitivamente',
        'Se eliminará «' + i.titulo + '». Esta acción no se puede deshacer.',
        'Eliminar',
        () => change(i, null, 'Recurso eliminado.'),
      );
  }
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('button');
  if (!button || !state) return;
  const d = button.dataset;
  try {
    if ('close' in d) button.closest('dialog').close();
    else if (d.filter) {
      view = d.filter;
      render();
    } else if (d.kind) selectType(d.kind);
    else if (d.tag && editor.open)
      form.elements.tags.value = [...new Set([...splitTags(), d.tag])].join(', ');
    else if (d.tag) browse('all', d.tag);
    else if (d.options) options(find(d.options));
    else if (d.open || d.star || d.go) {
      button.disabled = true;
      if (d.open) await preview(find(d.open));
      else if (d.star) await star(find(d.star));
      else await go(d.go);
    }
  } catch (error) {
    if (!(error instanceof StaleSessionError)) notify(error.message);
  } finally {
    button.disabled = false;
  }
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
      dialog.close();
  });
}
panel.addEventListener('close', () => {
  if (!panel.open) $('panel-body').replaceChildren();
});
const sessionEvents = 'BroadcastChannel' in window ? new BroadcastChannel('vault-session') : null;
if (sessionEvents) sessionEvents.onmessage = () => lock();
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
refresh().catch((error) => {
  if (error instanceof StaleSessionError) return;
  lock();
  if (error.message !== 'Inicia sesión.') $('access').querySelector('.error').textContent = error.message;
});
