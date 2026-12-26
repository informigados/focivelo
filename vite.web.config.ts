import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const directory = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

function offlineAssets(): Plugin {
  return {
    name: 'focivelo-offline',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const staticFiles = ['pwa-192.png', 'pwa-512.png'];
        for (const fileName of staticFiles) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(directory(`./apps/web/${fileName}`)) });
        }
        const publicAssets = ['brand', 'authors', 'sounds'].flatMap(folder => readdirSync(directory(`./public/${folder}`)).map(file => `${folder}/${file}`));
        const files = [...new Set(['index.html', ...Object.keys(bundle), ...staticFiles, ...publicAssets])].sort();
        const worker = readFileSync(directory('./apps/web/offline.js'), 'utf8');
        const hash = createHash('sha256').update(worker);
        for (const file of staticFiles) hash.update(readFileSync(directory(`./apps/web/${file}`)));
        for (const file of publicAssets) hash.update(readFileSync(directory(`./public/${file}`)));
        for (const item of Object.values(bundle)) hash.update(item.type === 'asset' ? item.source : item.code);
        this.emitFile({
          type: 'asset', fileName: 'sw.js',
          source: `const version = ${JSON.stringify(`focivelo-${hash.digest('hex').slice(0, 16)}`)};\nconst files = ${JSON.stringify(files.map(file => '/' + file))};\n${worker}`,
        });
      },
    },
  };
}

export default defineConfig({
  root: directory('./apps/web'),
  publicDir: directory('./public'),
  plugins: [react(), offlineAssets()],
  build: { outDir: directory('./dist-web'), emptyOutDir: true },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
});
