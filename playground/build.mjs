// Builds a single self-contained HTML file of the solo game: playground/flagfall-solo.html
// Usage (after npm install): node playground/build.mjs
// three.js is loaded from jsdelivr at runtime; everything else is inlined.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const result = await build({
  entryPoints: [resolve(here, 'main.tsx')],
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  minify: true,
  write: false,
  target: 'es2020',
  external: ['three'],
  loader: { '.webp': 'dataurl' },
  nodePaths: (process.env.NODE_PATH || '').split(':').filter(Boolean),
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

let js = result.outputFiles[0].text.replace(/from\s*"three"/g, `from"${THREE_URL}"`).replace(/<\/script/gi, '<\\/script');
const css = readFileSync(resolve(here, '../src/app/globals.css'), 'utf8');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#060a1c">
<title>FLAGFALL</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700;900&family=Exo+2:ital,wght@1,800;1,900&family=Rajdhani:wght@600;700&display=swap">
<style>
/* VOICE arcade neon; IDEA a glowing hologram arena; PICTURE the live 3D match; COLOUR red vs blue on deep night; TYPE Orbitron + system */
:root{--font-display:'Orbitron';--font-hero:'Exo 2';--font-ui:'Rajdhani';color-scheme:dark}
${css}
#boot{position:fixed;inset:0;display:grid;place-items:center;color:#8f9cc4;font-family:system-ui;background:#060a1c}
</style>
</head>
<body>
<div id="root"><div id="boot">Loading FLAGFALL…</div></div>
<script type="module">
window.addEventListener('error',e=>{const b=document.getElementById('boot');if(b)b.textContent='Could not start: '+e.message});
${js}
</script>
</body>
</html>`;
writeFileSync(resolve(here, 'flagfall-solo.html'), html);
console.log(`wrote playground/flagfall-solo.html (${(html.length / 1024).toFixed(0)} KB)`);
