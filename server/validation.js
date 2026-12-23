import { fileTypeFromBuffer } from 'file-type';

export const MAX_FILE = 4 * 1024 ** 2;
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message = 'Datos no válidos.', status = 400) {
  if (!ok) throw new ApiError(status, message);
}

export function uuid(value) {
  check(
    typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value),
    'Identificador no válido.',
  );
  return value;
}
export function text(value, limit, required = true) {
  check(typeof value === 'string');
  const clean = value
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim();
  check(clean.length <= limit && (!required || clean.length), 'Revisa los campos y su longitud.');
  return clean;
}
export function fields(data) {
  check(data && ['link', 'file', 'code'].includes(data.tipo), 'Elige un tipo de recurso.');
  const { tipo, tags = [] } = data;
  check(Array.isArray(tags) && tags.length <= 10, 'Usa hasta 10 etiquetas.');
  const row = {
    tipo,
    titulo: text(data.titulo, 120),
    descripcion: text(data.descripcion ?? '', 1000, false),
    tags: [...new Set(tags.map((t) => text(t, 32)))],
  };
  check(!row.tags.some((t) => /[,\r\n]/.test(t)), 'Etiqueta no válida.');
  if (tipo === 'link') {
    const raw = text(data.url, 2048);
    check(URL.canParse(raw), 'Escribe una URL completa.');
    const url = new URL(raw);
    check(
      ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048,
      'Solo se admiten enlaces HTTP o HTTPS sin credenciales.',
    );
    row.url = url.href;
  }
  if (tipo === 'code') {
    const code = data.contenido_texto;
    check(
      typeof code === 'string' && code.trim() && !code.includes('\0') && code.length <= 100000,
      'Usa de 1 a 100 000 caracteres de código.',
    );
    row.contenido_texto = code;
    row.lenguaje_codigo = text(data.lenguaje_codigo, 24);
    check(/^[a-z0-9#+-]+$/.test(row.lenguaje_codigo));
  }
  return row;
}

const formats = new Set(['pdf', 'jpeg', 'jpg', 'png', 'webp', 'gif', 'zip', 'docx', 'xlsx', 'pptx', 'txt']);
export async function inspect(file) {
  check(file instanceof File && file.size, 'Selecciona un archivo con contenido.');
  check(file.size <= MAX_FILE, 'Máximo 4 MB por archivo.', 413);
  const name = text(file.name, 180).replace(/[/\\\r\n]/g, '_');
  const ext = name.split('.').pop().toLowerCase();
  check(formats.has(ext) && name.includes('.'), 'Formato no admitido.', 415);
  const bytes = Buffer.from(await file.arrayBuffer());
  let type;
  try {
    type = await fileTypeFromBuffer(bytes);
    if (!type && ext === 'txt') {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!content.includes('\0')) type = { ext: 'txt', mime: 'text/plain' };
    }
  } catch {
    throw new ApiError(415, 'Archivo dañado o no admitido.');
  }
  check(
    type && type.ext === (ext === 'jpeg' ? 'jpg' : ext),
    'El contenido no coincide con la extensión.',
    415,
  );
  return { bytes, archivo_nombre: name, archivo_mime: type.mime, archivo_bytes: file.size };
}
