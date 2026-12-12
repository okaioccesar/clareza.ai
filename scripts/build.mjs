// Builds the static site into dist/. Usage: node scripts/build.mjs [--watch]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { brand } from '../src/brand.ts';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const watch = process.argv.includes('--watch');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

// Static files and the HTML pages (with the product name and contact filled in).
fs.cpSync(path.join(root, 'public'), dist, { recursive: true });
const contact = brand.contactEmail
  ? `<a href="mailto:${brand.contactEmail}">${brand.contactEmail}</a>`
  : 'o canal de suporte indicado no aplicativo';
// A new cache name per build makes installed apps drop old files after a deploy.
const swPath = path.join(dist, 'sw.js');
fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replace('%VERSION%', Date.now().toString(36)));

for (const page of ['index.html', 'privacidade.html', 'termos.html']) {
  const html = fs
    .readFileSync(path.join(root, 'src', page), 'utf8')
    .replaceAll('%BRAND%', brand.name)
    .replaceAll('%TAGLINE%', brand.tagline)
    .replaceAll('%CONTACT%', contact)
    .replaceAll('%PRIVACY_UPDATED%', brand.privacyUpdated);
  fs.writeFileSync(path.join(dist, page), html);
}

const shared = {
  bundle: true,
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  target: ['es2022'],
  logLevel: 'info',
  legalComments: 'eof',
};
const builds = [
  { ...shared, entryPoints: { app: 'src/app/main.ts' }, format: 'iife', outdir: dist },
  { ...shared, entryPoints: { theme: 'src/theme.ts' }, format: 'iife', outdir: dist },
  { ...shared, entryPoints: { 'cloud-client': 'src/app/auth-client.ts' }, format: 'iife', outdir: dist },
  { ...shared, entryPoints: { app: 'src/styles/main.css' }, outdir: dist, external: ['*.svg'] },
];

if (watch) {
  for (const options of builds) await (await esbuild.context({ ...options, absWorkingDir: root })).watch();
  console.log('Observando alterações…');
} else {
  await Promise.all(builds.map((options) => esbuild.build({ ...options, absWorkingDir: root })));
}
