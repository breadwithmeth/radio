import { build } from 'esbuild';
import { cp, mkdir, writeFile } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
const common = { bundle: true, sourcemap: true, target: 'node20', logLevel: 'info' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main.ts'], outfile: 'dist/main.js', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/preload.ts'], outfile: 'dist/preload.js', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/renderer.ts'], outfile: 'dist/renderer.js', platform: 'browser', format: 'iife', target: 'chrome120' }),
]);
await cp('src/index.html', 'dist/index.html');

// Шрифты кладём в сборку: на точке может не быть интернета
const fonts = [
  ['eb-garamond', 'EB Garamond', [400, 500]],
  ['ibm-plex-mono', 'IBM Plex Mono', [400, 500]],
];
const ranges = {
  cyrillic: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116',
  latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
};
await mkdir('dist/fonts', { recursive: true });
let css = '';
for (const [pkg, family, weights] of fonts) {
  for (const w of weights) {
    for (const [subset, range] of Object.entries(ranges)) {
      const file = `${pkg}-${subset}-${w}-normal.woff2`;
      await cp(`node_modules/@fontsource/${pkg}/files/${file}`, `dist/fonts/${file}`);
      css += `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:swap;src:url(${file}) format('woff2');unicode-range:${range}}\n`;
    }
  }
}
await writeFile('dist/fonts/fonts.css', css);
