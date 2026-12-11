import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          // Garante que artefatos internos do ambiente (ZIP do backend e relatórios)
          // não sejam expostos no diretório dist/ publicado no Cloudflare Pages.
          const privateZip = path.resolve(distDir, 'odyssey-tur-apps-script.zip');
          if (fs.existsSync(privateZip)) {
            fs.rmSync(privateZip, {force: true});
          }
          const internalAssets = path.resolve(distDir, 'assets', 'aistudio');
          if (fs.existsSync(internalAssets)) {
            const publicBrandAssets = new Set([
              'nome_e_logo_sem_fundo_61d70353.png',
              'perfil_3b9e45de.jpeg',
            ]);
            for (const entry of fs.readdirSync(internalAssets)) {
              if (!publicBrandAssets.has(entry)) {
                fs.rmSync(path.join(internalAssets, entry), {
                  recursive: true,
                  force: true,
                });
              }
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](firebase|@firebase)[\\/]/,
              },
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
