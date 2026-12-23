import { readFile } from 'node:fs/promises';
import { localDatabase } from './local-db.js';
import { check } from '../server/validation.js';
import { setCookie } from '../server/http.js';

// Un PDF válido con portada vectorial y una muestra de color RGB sin comprimir.
function samplePDF(title) {
  const stream = 'q 500 0 0 480 50 100 cm /Im Do Q BT /F1 30 Tf 50 680 Td (' + title + ') Tj ET';
  const pixels = Buffer.alloc(900 * 900 * 3);
  for (let p = 0; p < pixels.length; p += 3) {
    const x = (p / 3) % 900,
      y = Math.floor(p / 2700);
    pixels[p] = 208 - y / 8;
    pixels[p + 1] = 204 - x / 9;
    pixels[p + 2] = 255 - y / 18;
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> /XObject << /Im 6 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /XObject /Subtype /Image /Width 900 /Height 900 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Length ' +
      pixels.length +
      ' >>\nstream\n' +
      pixels.toString('latin1') +
      '\nendstream',
  ];
  let pdf = '%PDF-1.4\n',
    xref = 'xref\n0 7\n0000000000 65535 f \n';
  objects.forEach((obj, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n';
  });
  return Buffer.from(
    pdf + xref + 'trailer\n<< /Root 1 0 R /Size 7 >>\nstartxref\n' + pdf.length + '\n%%EOF',
    'latin1',
  );
}

export async function demo() {
  const { account, db } = await localDatabase();
  // La demo usa una cuota reducida para mostrar el medidor.
  await db.exec('create or replace function public.vault_capacity() returns bigint language sql immutable as $$ select 10485760::bigint $$');
  const local = await account();
  const sessions = new Set();
  function session() {
    const access_token = crypto.randomUUID();
    sessions.add(access_token);
    return { access_token, expires_in: 3600 };
  }
  let minutes = 10;
  async function seed(titulo, tags, data, accion = 'create', deleted = false) {
    const id = await local.rpc('save', { p_id: null, p_data: { titulo, tags, ...data } });
    const date = new Date(Date.now() - minutes * 60000).toISOString();
    await local.run('update items set created_at=$2,updated_at=$2,favorito=$3,is_deleted=$4 where id=$1', [
      id,
      date,
      accion === 'star',
      deleted,
    ]);
    await db.query('update activity set fecha=$2,accion=$3 where item_id=$1', [id, date, accion]);
    minutes = minutes > 3000 ? minutes + 1440 : Math.round(minutes * 2.4 + 22);
  }
  async function file(title, bytes, mime, tags, action) {
    const path = local.id + '/' + crypto.randomUUID();
    await local.upload(path, bytes);
    await seed(
      title,
      tags,
      {
        tipo: 'file',
        archivo_path: path,
        archivo_mime: mime,
        archivo_nombre: title,
        archivo_bytes: bytes.length,
      },
      action,
    );
  }
  const link = (name, url, tags, action) => seed(name, tags, { tipo: 'link', url }, action);
  const code = (name, lang, body, action) =>
    seed(name, ['Desarrollo'], { tipo: 'code', lenguaje_codigo: lang, contenido_texto: body }, action);
  await file('Propuesta de diseño.pdf', samplePDF('Propuesta de diseno'), 'application/pdf', [
    'Diseño',
    'Trabajo',
  ]);
  await link('Figma Community', 'https://www.figma.com/community', ['Diseño', 'Recursos']);
  await code(
    'useDebounce.ts',
    'typescript',
    `export function debounce(fn: () => void, delay = 250) {
  let timer: ReturnType<typeof setTimeout>;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, delay);
  };
}`,
    'update',
  );
  await file(
    'Lago al atardecer.webp',
    await readFile('public/assets/lago.webp'),
    'image/webp',
    ['Personal', 'Inspiración'],
    'star',
  );
  await file(
    'Notas de reunión.txt',
    Buffer.from('Revisar los prototipos y preparar la entrega.'),
    'text/plain',
    ['Trabajo'],
  );
  await link('MDN Web Docs', 'https://developer.mozilla.org/es/', ['Desarrollo', 'Recursos']);
  await file('Guía de marca.pdf', samplePDF('Guia de marca'), 'application/pdf', ['Diseño']);
  for (const [name, body] of [
    ['Proyectos', 'Diseño del panel, buscador y página de detalle.'],
    ['Ideas', 'Crear una galería de fotos de viajes.'],
    ['Itinerario', 'Día 1 · Recorrer la orilla del lago.'],
    ['Objetivos', 'Aprender TypeScript y practicar SQL.'],
    ['Recordatorios', 'Hacer una copia de seguridad.'],
    ['Lista de viaje', 'Mochila, cámara y mapas.'],
    ['Pendientes', 'Organizar las referencias de diseño.'],
    ['Lecturas', 'HTML, CSS y accesibilidad.'],
  ])
    await file(name + '.txt', Buffer.from(body), 'text/plain', ['Personal']);
  for (const [name, url] of [
    ['GitHub', 'github.com'],
    ['Lucide', 'lucide.dev'],
    ['Awwwards', 'www.awwwards.com'],
    ['Supabase', 'supabase.com'],
    ['Vercel', 'vercel.com'],
    ['Unsplash', 'unsplash.com'],
  ])
    await link(name, 'https://' + url, ['Recursos']);
  await code('fecha.js', 'javascript', "const hoy = new Date().toLocaleDateString('es');");
  await code('grid.css', 'css', '.grid { display: grid; gap: 1rem; }');
  await code('consulta.sql', 'sql', 'select now();');
  await code('saludo.py', 'python', 'print("Hola, mundo")');
  await code('botón.html', 'xml', '<button type="button">Guardar</button>');
  for (const title of ['Borrador', 'Prueba', 'Versión anterior']) {
    await seed(
      title,
      [],
      { tipo: 'code', lenguaje_codigo: 'plaintext', contenido_texto: title },
      'trash',
      true,
    );
  }
  return {
    start(res) {
      setCookie(res, session().access_token, 3600);
    },
    connect(token) {
      return {
        ...local,
        demo: true,
        async user() {
          check(sessions.has(token), 'Inicia sesión.', 401);
          return {
            id: local.id,
            email: 'gerson@example.test',
            user_metadata: { full_name: 'Gerson Ramirez' },
          };
        },
        async login() {
          return session();
        },
        async logout() {
          sessions.delete(token);
        },
      };
    },
  };
}
