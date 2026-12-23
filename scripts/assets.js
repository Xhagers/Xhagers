import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
const vendor = 'public/vendor/';
await mkdir(vendor, { recursive: true });
for (const [source, target] of [
  ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter.woff2'],
  ['@highlightjs/cdn-assets/highlight.min.js', 'highlight.min.js'],
  ['@highlightjs/cdn-assets/styles/github.min.css', 'github.min.css'],
  ['@fontsource-variable/inter/LICENSE', 'Inter.txt'],
  ['@highlightjs/cdn-assets/LICENSE', 'Highlight.txt'],
  ['lucide-static/LICENSE', 'Lucide.txt'],
])
  await copyFile('node_modules/' + source, vendor + target);

const icons = `layout-grid file-text link-2 code-xml star settings
  log-out search menu plus x arrow-up-right arrow-left arrow-right calendar-days
  cloud ellipsis ellipsis-vertical chevron-right tags trash-2 history cloud-upload
  pencil maximize-2 download copy undo-2 external-link folder folder-open file-archive
  file lock-keyhole eye eye-off user-round refresh-cw image`.split(/\s+/);
const symbols = await Promise.all(
  icons.map(async (name) => {
    const svg = await readFile('node_modules/lucide-static/icons/' + name + '.svg', 'utf8');
    return (
      '<symbol id="' +
      name +
      '" viewBox="0 0 24 24">' +
      svg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/)[1] +
      '</symbol>'
    );
  }),
);
await writeFile(
  vendor + 'icons.svg',
  '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('\n') + '</svg>',
);
const theme = JSON.parse(await readFile('ui-theme.json', 'utf8'));
await writeFile(
  vendor + 'theme.css',
  ':root {\n' +
    Object.entries(theme)
      .map(([key, value]) => '  --' + key + ': ' + value + ';')
      .join('\n') +
    '\n}',
);
