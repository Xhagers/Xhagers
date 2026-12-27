# Bóveda personal

Una web privada para guardar archivos, enlaces con notas y fragmentos de código desde un ordenador o móvil. Sustituye la portada anterior. El usuario es el correo de Supabase Auth. Cada cuenta ve sus recursos, etiquetas, favoritos, actividad y papelera. La página incluye búsqueda instantánea, filtros, ordenación y un indicador del espacio ocupado.

El cliente funciona con HTML, CSS y módulos JavaScript. El servidor valida cada operación. Las políticas de PostgreSQL y Storage separan los datos por cuenta. El objetivo es confidencialidad entre usuarios y frente a visitantes anónimos. El servidor y los administradores de Supabase pueden acceder al contenido. No hay cifrado de extremo a extremo.

## Probar sin credenciales

Con Node.js 24 y npm, desde la raíz del repositorio:

```sh
npm ci
npm test
npm run demo
```

Abre la dirección local que imprime el servidor (puerto 3000). La primera visita abre una cuenta de ejemplo. Tras salir, usa **Entrar a la demo**. Los datos se comparten entre las pestañas del servidor de prueba y desaparecen al reiniciar. Usa únicamente datos ficticios. La demo usa PGlite, ejecuta el SQL del proyecto y simula Auth y el servicio de objetos. No se publica como función en Vercel.

- **Prueba rápida**. Crea un enlace, añade dos etiquetas separadas por comas y busca el título con Ctrl K o ⌘ K. Abre el menú de tres puntos para editar, marcar como favorito o enviar a la papelera. Restaura el recurso. Comprueba que solo desde la papelera se puede eliminar definitivamente.
- **Archivos**. Prueba un PDF y una imagen. Abre la vista previa, descarga y compara el archivo. Editar permite cambiar los metadatos o sustituir el contenido. Duplicar crea otra copia privada. Los documentos de Office y ZIP se visualizan como ficha con descarga. El visor PDF depende del navegador. La vista TXT muestra los primeros 100 000 bytes.
- **Código**. Crea un fragmento, elige el lenguaje y comprueba el resaltado y el botón de copia. El texto se conserva sin ejecutarse. La descarga de código y enlaces es de texto plano.
- **Bloqueo rápido**. Pulsa el candado de la barra superior para cerrar la sesión. La interfaz limpia los datos de la cuenta y cancela las solicitudes pendientes; para volver a entrar debes autenticarte.
- **Sincronización**. La página consulta la cuenta al entrar y tras guardar cambios. Usa el menú de cuenta y **Actualizar datos** para recoger cambios hechos desde otro dispositivo.
- **Conexión real**. Después de configurar Supabase, copia `.env.example` como `.env` en el servidor local, completa las dos variables y ejecuta `npm run dev`. Si faltan las dos variables, este comando inicia la demo. Para comprobar la pantalla de acceso sin activar la demo usa `npm run dev -- --live`. En Vercel nunca se activa la demo por falta de configuración.

## Estructura

```text
.
├── .env.example
├── .gitignore
├── README.md
├── api/
│   ├── items.js
│   ├── login.js
│   ├── logout.js
│   └── upload.js
├── package-lock.json
├── package.json
├── public/
│   ├── app.js
│   ├── assets/
│   │   ├── avatar.webp
│   │   ├── brand.svg
│   │   ├── folder.webp
│   │   └── lago.webp
│   ├── index.html
│   ├── styles.css
│   ├── session.js
│   ├── ui.js
│   └── vendor/                 generado por npm run build
│       ├── Highlight.txt
│       ├── Inter.txt
│       ├── Lucide.txt
│       ├── github.min.css
│       ├── highlight.min.js
│       ├── icons.svg
│       ├── inter.woff2
│       └── theme.css
├── scripts/
│   ├── assets.js
│   ├── demo.js
│   ├── dev.js
│   └── local-db.js
├── server/
│   ├── http.js
│   ├── supabase.js
│   └── validation.js
├── supabase/
│   └── schema.sql
├── tests/
│   ├── proxy.test.js
│   ├── session.test.js
│   └── vault.test.js
├── ui-theme.json
└── vercel.json
```

## Arquitectura

```mermaid
flowchart LR
  U[PC o móvil] -->|HTTPS| P[Interfaz estática en public]
  P -->|Rutas relativas /api y cookie HttpOnly| V[Funciones Node.js en Vercel]
  V -->|Correo y contraseña o validación de JWT| A[Supabase Auth]
  V -->|JWT de usuario con RLS| D[(PostgreSQL)]
  V -->|JWT de usuario y ruta por propietario| S[Storage privado boveda]
  S -->|URL firmada de 60 segundos| V
  V -->|JSON o bytes sin credenciales| P
```

La clave de servicio viaja en el encabezado de servidor `apikey`. Para leer o escribir datos, el encabezado `Authorization` contiene el JWT del usuario, nunca la clave de servicio. Las funciones SQL son `SECURITY INVOKER`. Una cuenta sin sesión válida no llega a las consultas. El cliente no conoce la URL del proyecto, la clave ni las URL firmadas.

### Modelo relacional

```mermaid
erDiagram
  USERS ||--o{ ITEMS : posee
  USERS ||--o{ TAGS : define
  ITEMS ||--o{ ITEM_TAGS : recibe
  TAGS ||--o{ ITEM_TAGS : agrupa
  ITEMS ||--o{ ACTIVITY : genera
  USERS ||--o{ ACTIVITY : consulta
  USERS ||--o{ PENDING_DELETES : limpia
  USERS {
    uuid id PK
  }
  ITEMS {
    uuid id PK
    uuid user_id FK
    text tipo
    text titulo
    text descripcion
    text contenido_texto
    text url
    text archivo_path UK
    text archivo_nombre
    text archivo_mime
    int archivo_bytes
    text lenguaje_codigo
    boolean favorito
    boolean is_deleted
    timestamptz created_at
    timestamptz updated_at
  }
  TAGS {
    uuid id PK
    uuid user_id FK
    text nombre
    smallint color
  }
  ITEM_TAGS {
    uuid item_id PK,FK
    uuid tag_id PK,FK
  }
  ACTIVITY {
    bigint id PK
    uuid user_id FK
    uuid item_id FK
    text accion
    timestamptz fecha
  }
  PENDING_DELETES {
    text path PK
    uuid user_id FK
  }
```

[SQL completo para Supabase](supabase/schema.sql). Los tipos son `file`, `link` y `code`. La clave compuesta evita etiquetas duplicadas en el mismo recurso. Las políticas de la tabla puente verifican los dos extremos. El historial muestra las últimas 40 acciones y se elimina en cascada al purgar el recurso. La búsqueda SQL usa un índice GIN y el cliente filtra instantáneamente los metadatos descargados en páginas de 100. Los archivos y cuerpos de código se recuperan a demanda.

### Ciclo de una petición

```mermaid
flowchart TD
  A[Entrar con correo y contraseña] --> B[POST /api/login]
  B --> C{Auth acepta}
  C -->|No| E[Error sin credenciales]
  C -->|Sí| D[Cookie HttpOnly Secure SameSite Strict]
  D --> F[Petición a /api/items o /api/upload]
  F --> G{Método, origen de escritura y sesión válidos}
  G -->|No| E
  G -->|Sí| H[Validar campos, tamaño y tipo]
  H --> I{Recurso permitido por RLS}
  I -->|No| E
  I -->|Sí| J[PostgreSQL y Storage privado]
  J --> K[Respuesta sin caché al navegador]
  K --> L[POST /api/logout]
  L --> M[Cerrar sesión local en Auth y borrar cookie]
```

### Contrato HTTP

Para mutaciones se requiere `X-Boveda: 1` y origen propio en navegador. Cuerpos JSON salvo el envío de archivo.

| Ruta | Operación |
| --- | --- |
| POST /api/login | Envía email y password. El servidor emite una cookie de hasta una hora, limitada por la caducidad del JWT. |
| POST /api/logout | Cierra la sesión actual. No cierra las de otros dispositivos. |
| GET /api/items | Lista y actividad. Parámetros opcionales offset, q, tag y filter (all, file, link, code, favorites, trash). all incluye papelera para el recuento, la interfaz la separa. |
| GET /api/items?id=UUID | Obtiene el contenido de código del propietario. |
| POST /api/items | Crea código o enlace con tipo, titulo, descripcion, tags y los campos de contenido. |
| PATCH /api/items?id=UUID | Guarda los datos editados o un cambio individual de favorito o is_deleted. |
| DELETE /api/items?id=UUID | Purga un recurso ya enviado a la papelera. |
| POST /api/upload | FormData con file y metadata en JSON. Incluye id en metadata para sustituir. |
| GET /api/upload?id=UUID | Descarga. Añade inline=1 para mostrar imágenes o PDF en la página. |

Máximo de 4 MiB por archivo para mantener petición y respuesta por debajo del límite de Vercel Functions. Se aceptan PDF, JPEG, PNG, WEBP, GIF, TXT UTF-8, ZIP, DOCX, XLSX y PPTX. El servidor inspecciona el contenido y compara con la extensión. Esta detección no es un antivirus. La cuota lógica predeterminada es 1 GiB por cuenta, incluida la papelera. La demo usa 10 MiB. Para cambiar la cuota ajusta `vault_capacity()` según el espacio real contratado. El texto admite 120 caracteres de título, 1000 de notas, 100 000 de código y hasta 10 etiquetas de 32 caracteres cada una.

## Interfaz

El archivo [ui-theme.json](ui-theme.json) controla colores, radios, sombras y tipografía. La compilación copia Inter, iconos Lucide y la distribución CDN de Highlight.js a la web estática junto con sus licencias. Así el contenido privado permanece en el mismo origen y la CSP no requiere scripts externos.

```text
ACCESO
                 ╭──────────────────────────╮
                 │ Bóveda   [carpeta]       │
                 │ Iniciar sesión           │
                 │ Correo electrónico       │
                 │ Contraseña [mostrar]     │
                 │ [Entrar a mi bóveda]     │
                 ╰──────────────────────────╯

PANEL
┌ Bóveda  ›  Mi espacio ─────────────────────── usuario  ☰ ┐
│ avatar │ Buscar en mi bóveda │ Recientes  │ Actividad    │
│ Inicio │ Bienvenida, fecha   │ Ver todo   │ Historial    │
│ Docs   │ [+ Nuevo recurso]   │ Recursos ⋮ │              │
│ Links  │ Docs  Links  Código │ Etiquetas  │ Destacado    │
│ Código │ Almacenamiento      │ Etiquetas  │ Imagen o     │
│ ★      │ ███████░░░░░░  %    │ Papelera   │ fragmento    │
│ ⚙ Salir│                     │            │              │
└────────┴─────────────────────┴────────────┴──────────────┘
En tablet y móvil, los bloques se apilan y la barra se fija abajo.

CREAR O EDITAR                         VISTA PREVIA
╭────────────────────────────────╮     ╭────────────────────────────────╮
│ Archivo | Enlace | Código   ×  │     │ Título                      ×  │
│ Título                         │     │ Imagen, PDF, texto, URL o      │
│ Soltar archivo / URL /         │     │ código coloreado               │
│ Lenguaje y código              │     │ Notas y etiquetas              │
│ Notas y etiquetas              │     │ Editar  Copiar  Descargar  ⋯   │
│           Cancelar   Guardar   │     ╰────────────────────────────────╯
╰────────────────────────────────╯
```

## Despliegue HTTPS

1. Crea un proyecto Supabase dedicado. En **Authentication → Providers**, activa correo y contraseña. Desactiva el registro público y los inicios anónimos. En **Authentication → Users** crea el usuario con correo confirmado y contraseña única. Usa el correo como usuario. El nombre visible se toma de `full_name` o de la parte anterior a la arroba.
2. En **SQL Editor** ejecuta una sola vez [supabase/schema.sql](supabase/schema.sql) en ese proyecto. Crea las tablas, índices, funciones, permisos, políticas y el bucket. No borres tablas preexistentes para resolver conflictos. En **Storage** confirma que `boveda` es privado y no hay políticas adicionales permisivas. Habilita la Data API para el esquema public.
3. Desde la configuración del proyecto copia el Project URL y la clave de servidor `service_role`. En Vercel importa el repositorio con esta versión, desde su raíz, como **Other**, con Node.js 24. Configura **Settings → Environment Variables** para Production. Guarda `SUPABASE_URL` con el origen HTTPS del proyecto, sin ruta, y `SUPABASE_SERVICE_ROLE_KEY` como secreto de servidor. No uses prefijos públicos. Para Preview usa un proyecto separado de pruebas.
4. Despliega desde Vercel. [vercel.json](vercel.json) indica `npm run build` y el directorio estático `public`. Vercel ejecuta las funciones de `api`. Un alojamiento exclusivamente estático como GitHub Pages no ejecuta este backend. Vuelve a desplegar tras cambiar las variables. No sirvas el directorio raíz con un servidor de archivos.
5. Desde el dominio HTTPS abre la página en un ordenador y un móvil. Entra en ambos con la misma cuenta, crea un recurso en uno y actualiza el otro. Comprueba la descarga, la papelera, el cierre de sesión y una segunda cuenta independiente antes de subir información privada.

### Lista de seguridad y mantenimiento

- [ ] Revisa que `.env` esté excluido de Git. Nunca pegues secretos en el cliente, en comentarios de código ni en el chat. Rota la clave de servicio si se divulgó.
- [ ] Verifica en la red del navegador que solo se consulta el origen de la aplicación. Las herramientas de desarrollo permiten inspeccionar y repetir peticiones del propio usuario. HttpOnly impide leer el JWT desde JavaScript. La autorización siempre se decide en el servidor y en RLS.
- [ ] Comprueba Secure, HttpOnly, SameSite=Strict, Path=/ y ausencia de Domain, además de CSP, nosniff, HSTS y no-store para la API. No registres cuerpos de login ni cookies. Usa el sitio como página principal y no dentro de un iframe de otro dominio.
- [ ] Comprueba que una segunda cuenta no lee, edita ni descarga recursos ajenos. Las pruebas locales usan roles PostgreSQL y un servicio de objetos simulado. Verifica las políticas en la plataforma real.
- [ ] Configura límites de intentos en Supabase Auth y en el firewall de Vercel para POST /api/login. No hay recuperación de contraseña pública. Administra las cuentas en Supabase.
- [ ] La interfaz intenta cerrar la sesión tras 15 minutos sin actividad. El servidor valida el JWT en cada petición protegida. No se guarda el refresh token. Tras caducar la sesión vuelve a entrar. Un JWT previamente copiado podría seguir siendo válido hasta su expiración.
- [ ] Define copias de seguridad de la base y los objetos por separado. Para archivos sustituidos o purgados, la cola pending_deletes reintenta la limpieza al subir o purgar. Revisa la cola y compara las rutas con Storage si hubo cortes durante una subida. Storage y PostgreSQL no comparten una transacción. Elimina objetos huérfanos solo tras verificar que no se referencian.
- [ ] Ejecuta `npm ci`, `npm run build`, `npm test` y `npm audit` antes de publicar cambios.
