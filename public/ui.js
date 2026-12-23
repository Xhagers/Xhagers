export const $ = (id) => document.getElementById(id);
export const labels = {
  home: 'Mi espacio',
  all: 'Todos los recursos',
  file: 'Documentos',
  link: 'Enlaces',
  code: 'Código',
  favorites: 'Favoritos',
  trash: 'Papelera',
};
export const types = { file: 'Archivo', link: 'Enlace', code: 'Código' };
export const languages = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  python: 'Python',
  xml: 'HTML / XML',
  css: 'CSS',
  json: 'JSON',
  sql: 'SQL',
  bash: 'Bash',
  java: 'Java',
  cpp: 'C++',
  csharp: 'C#',
  go: 'Go',
  php: 'PHP',
  rust: 'Rust',
  markdown: 'Markdown',
  plaintext: 'Texto',
};
const icons = { file: 'file-text', link: 'link-2', code: 'code-xml' };
export const esc = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export const icon = (name) =>
  '<svg aria-hidden="true"><use href="/vendor/icons.svg#' + name + '"></use></svg>';
export const fileURL = (item, inline = true) => '/api/upload?id=' + item.id + (inline ? '&inline=1' : '');
export const image = (item) => item.archivo_mime?.startsWith('image/');
export const plural = (count, label, many = label + 's') => count + ' ' + (count === 1 ? label : many);
export const bytes = (value) => {
  const unit = value >= 1024 ** 3 ? 3 : value >= 1024 ** 2 ? 2 : value >= 1024 ? 1 : 0;
  return (
    (value / 1024 ** unit).toLocaleString('es-ES', { maximumFractionDigits: 1 }) +
    ' ' +
    ['B', 'KB', 'MB', 'GB'][unit]
  );
};
export const size = (items) => items.reduce((sum, i) => sum + (i.archivo_bytes || 0), 0);
export const normalize = (str) =>
  str
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
export const safeURL = (str) => URL.canParse(str) && ['https:', 'http:'].includes(new URL(str).protocol);
export const empty = (message, name = 'folder-open') =>
  '<div class="empty">' + icon(name) + '<p>' + esc(message) + '</p></div>';
export const action = (key, label, name, css = 'menu-action') =>
  '<button class="' + css + '" data-go="' + key + '">' + icon(name) + esc(label) + '</button>';

export function ago(timestamp) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(timestamp)) / 60000));
  if (!minutes) return 'Ahora';
  if (minutes < 60) return 'Hace ' + minutes + ' min';
  if (minutes < 1440) return 'Hace ' + Math.floor(minutes / 60) + ' h';
  if (minutes < 2880) return 'Ayer';
  return 'Hace ' + Math.floor(minutes / 1440) + ' días';
}

export function tagButtons(tags) {
  return tags
    .map(
      (t) =>
        '<button class="chip c' +
        Number(t.color) +
        '" data-tag="' +
        esc(t.nombre) +
        '"><span>' +
        esc(t.nombre) +
        '</span></button>',
    )
    .join('');
}

export function tile(i) {
  let name = icons[i.tipo],
    color = i.tipo;
  if (i.archivo_mime === 'application/pdf') color = 'red';
  if (i.archivo_mime === 'text/plain') color = 'blue';
  if (i.archivo_mime === 'application/zip') name = 'file-archive';
  if (image(i)) {
    name = 'image';
    color = 'mint';
  }
  if (i.tipo === 'code') color = 'lilac';
  if (i.tipo === 'link' && /^https:\/\/(www\.)?figma\.com\//.test(i.url)) {
    return '<span class="tile figma"><svg viewBox="0 0 20 30" stroke="none" aria-hidden="true"><path fill="#f24e1e" d="M10 0H5a5 5 0 0 0 0 10h5Z"/><path fill="#ff7262" d="M10 0h5a5 5 0 0 1 0 10h-5Z"/><path fill="#a259ff" d="M10 10H5a5 5 0 0 0 0 10h5Z"/><path fill="#0acf83" d="M10 20H5a5 5 0 1 0 5 5Z"/><circle cx="15" cy="15" r="5" fill="#1abcfe"/></svg></span>';
  }
  return '<span class="tile ' + color + '">' + icon(name) + '</span>';
}
export function row(i, full = false) {
  const meta = full
    ? (i.archivo_bytes ? bytes(i.archivo_bytes) : languages[i.lenguaje_codigo] || types[i.tipo]) + ' · '
    : '';
  return (
    '<div class="row"><button class="row-info" data-open="' +
    i.id +
    '">' +
    tile(i) +
    '<span><strong>' +
    esc(i.titulo) +
    '</strong><small>' +
    meta +
    ago(i.updated_at) +
    '</small></span></button>' +
    (full ? '<div class="chips">' + tagButtons(i.tags.slice(0, 2)) + '</div>' : '') +
    (full && i.favorito && !i.is_deleted
      ? '<button class="icon-btn marked" data-star="' +
        i.id +
        '" aria-label="Quitar de favoritos">' +
        icon('star') +
        '</button>'
      : '') +
    '<button class="icon-btn" data-options="' +
    i.id +
    '" aria-label="Opciones de ' +
    esc(i.titulo) +
    '">' +
    icon('ellipsis-vertical') +
    '</button></div>'
  );
}

export function timeline(events, items) {
  return (
    events
      .map((event) => {
        const i = items.find((i) => i.id === event.item_id);
        if (!i) return '';
        const created = {
          file: ['Archivo subido', 'cloud-upload', 'lilac'],
          link: ['Enlace guardado', 'link-2', 'blue'],
          code: ['Código guardado', 'code-xml', 'peach'],
        };
        const [title, name, tone] = {
          create: created[i.tipo],
          update: [types[i.tipo] + ' actualizado', i.tipo === 'code' ? 'code-xml' : 'pencil', 'peach'],
          star: ['Añadido a favoritos', 'star', 'gold'],
          unstar: ['Quitado de favoritos', 'star', 'gold'],
          trash: ['Enviado a la papelera', 'trash-2', 'red'],
          restore: ['Recurso restaurado', 'undo-2', 'mint'],
        }[event.accion];
        return (
          '<button data-open="' +
          i.id +
          '" class="event"><span class="tile ' +
          tone +
          '">' +
          icon(name) +
          '</span><span><strong>' +
          title +
          '</strong><small>' +
          esc(i.titulo) +
          '</small><time datetime="' +
          esc(event.fecha) +
          '">' +
          ago(event.fecha) +
          '</time></span></button>'
        );
      })
      .join('') || empty('Aquí aparecerá tu actividad.', 'history')
  );
}

export function dashboard({ user, items, activity, capacity, demo }, tags) {
  const active = items.filter((i) => !i.is_deleted);
  const first = user.name.split(' ')[0];
  $('username').textContent = user.name;
  $('avatar').innerHTML = demo
    ? '<img src="/assets/avatar.webp" alt="">'
    : esc(first.slice(0, 2).toUpperCase());
  $('demo').hidden = !demo;
  $('today').textContent = new Date()
    .toLocaleDateString('es-ES', { weekday: 'long', month: 'long', day: 'numeric' })
    .replace(/^./, (x) => x.toUpperCase());
  $('greeting').textContent = '¡Hola, ' + (first.length > 11 ? first.slice(0, 10) + '…' : first) + '!';
  $('summary').textContent = active.length
    ? 'Tienes ' + plural(active.length, 'recurso guardado', 'recursos guardados') + '.'
    : 'Tu bóveda está lista.';
  $('shortcuts').innerHTML = Object.keys(types)
    .map((key) => {
      const n = active.filter((i) => i.tipo === key).length;
      const unit = { file: 'archivo', link: 'enlace', code: 'snippet' }[key];
      return (
        '<button class="card" data-go="' +
        key +
        '"><span class="tile ' +
        key +
        '">' +
        icon(icons[key]) +
        '</span>' +
        icon('arrow-up-right') +
        '<strong>' +
        labels[key] +
        '</strong><small>' +
        plural(n, unit) +
        '</small></button>'
      );
    })
    .join('');
  const used = size(items),
    percent = (used / capacity) * 100;
  $('amount').innerHTML = '<strong>' + bytes(used) + '</strong> de ' + bytes(capacity);
  $('percent').textContent = (percent > 0 && percent < 1 ? '<1' : Math.round(percent)) + '%';
  $('meter').max = capacity;
  $('meter').value = used;
  $('legend').innerHTML =
    '<span>Usado</span><span>Disponible (' + bytes(Math.max(0, capacity - used)) + ')</span>';
  $('recent').innerHTML =
    active
      .slice(0, 5)
      .map((i) => row(i))
      .join('') || empty('Guarda tu primer recurso para verlo aquí.');
  $('tags').innerHTML =
    tagButtons(tags.slice(0, 6)) || '<p class="muted">Añade etiquetas al guardar un recurso.</p>';
  $('trash-count').textContent = plural(items.length - active.length, 'elemento');
  $('activity').innerHTML = timeline(activity.slice(0, 4), items);
  const picked = active.find((i) => i.favorito);
  $('feature-star').hidden = !picked;
  if (!picked) {
    $('feature').innerHTML = empty('Marca un recurso como favorito para destacarlo.', 'star');
    return;
  }
  $('feature-star').dataset.star = picked.id;
  const cover = image(picked) ? '<img alt="" src="' + fileURL(picked) + '">' : icon(icons[picked.tipo]);
  const meta = image(picked) ? 'Imagen' : types[picked.tipo];
  $('feature').innerHTML =
    '<button data-open="' +
    picked.id +
    '"><span class="cover ' +
    picked.tipo +
    '">' +
    cover +
    '</span><span class="caption"><span><strong>' +
    esc(picked.titulo) +
    '</strong><small>' +
    meta +
    (picked.archivo_bytes ? ' · ' + bytes(picked.archivo_bytes) : '') +
    '</small></span>' +
    icon('maximize-2') +
    '</span></button>';
  return picked;
}
