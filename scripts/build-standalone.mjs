// Builds Musikkduellen as ONE self-contained HTML file that runs entirely in the browser
// (single screen, buzzer mode, no server). Output: apps/web/dist-standalone/musikkduellen.html
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const web = new URL('../apps/web/', import.meta.url).pathname;
// Address the phones' QR code points to (the published page). Override with MD_PUBLIC_URL.
const publicUrl = process.env.MD_PUBLIC_URL ?? 'https://claude.ai/artifact/PHSZybw7mRhnDYJrn7sHB6';
execSync('npx vite build --mode standalone', { cwd: web, stdio: 'inherit', env: { ...process.env, VITE_STANDALONE: '1', VITE_PUBLIC_URL: publicUrl } });

const dir = join(web, 'dist-standalone', 'assets');
const files = readdirSync(dir);
const js = files.filter((f) => f.endsWith('.js'));
const css = files.filter((f) => f.endsWith('.css'));
if (js.length !== 1) throw new Error(`Expected exactly one JS bundle, got ${js.join(', ')}`);

const escapeScript = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const cssText = css.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
const jsText = escapeScript(readFileSync(join(dir, js[0]), 'utf8'));

// No <html>/<head>/<body>: the page is meant to be embedded in a host skeleton,
// but browsers also render this file fine when opened directly.
const html = `<title>Musikkduellen</title>
<meta name="description" content="Musikkquiz for to – appen er quizmasteren.">
<style>${cssText}</style>
<div id="root"></div>
<script type="module">${jsText}</script>
`;
const out = join(web, 'dist-standalone', 'musikkduellen.html');
writeFileSync(out, html);
console.log(`Standalone page: ${out} (${(html.length / 1024).toFixed(0)} KB)`);

// A complete document for ordinary static hosting (GitHub Pages): dist-pages/index.html
if (process.argv.includes('--pages')) {
  const { mkdirSync } = await import('node:fs');
  const pagesDir = join(web, 'dist-pages');
  mkdirSync(pagesDir, { recursive: true });
  const doc = `<!doctype html>
<html lang="nb">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#0b0b14">
${html.replace('<div id="root"></div>', '').replace(/<script type="module">[\s\S]*<\/script>\s*$/, '')}
</head>
<body>
<div id="root"></div>
<script type="module">${jsText}</script>
</body>
</html>
`;
  writeFileSync(join(pagesDir, 'index.html'), doc);
  writeFileSync(join(pagesDir, '.nojekyll'), '');
  console.log(`GitHub Pages site: ${join(pagesDir, 'index.html')}`);
}
