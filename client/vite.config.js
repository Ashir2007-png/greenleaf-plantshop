import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'path'
import { fileURLToPath } from 'url'
import { HOME_HERO_IMAGE } from './src/config/cloudinaryAssets.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const homeModule = path.resolve(__dirname, 'src/pages/shop/Home.jsx')

function getChunkAssets(entry, bundle) {
  const assets = new Set()
  const pending = [entry]

  while (pending.length > 0) {
    const chunk = pending.pop()
    if (chunk?.type !== 'chunk' || assets.has(chunk.fileName)) continue

    assets.add(chunk.fileName)
    for (const css of chunk.viteMetadata?.importedCss ?? []) assets.add(css)
    pending.push(...chunk.imports.map((name) => bundle[name]))
  }

  return assets
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'preload-home-assets',
      transformIndexHtml(_html, { bundle, chunk }) {
        const home = Object.values(bundle ?? {}).find((asset) =>
          asset.type === 'chunk' && asset.facadeModuleId === homeModule
        )
        const entryAssets = getChunkAssets(chunk, bundle)
        const homeAssets = [...getChunkAssets(home, bundle)].filter((asset) => !entryAssets.has(asset))

        return [{
          tag: 'script',
          injectTo: 'head-prepend',
          children: `
            if (location.pathname === '/') {
              const hero = ${JSON.stringify(HOME_HERO_IMAGE)};
              const preload = document.createElement('link');
              preload.rel = 'preload';
              preload.as = 'image';
              preload.fetchPriority = 'high';
              preload.href = matchMedia(hero.mobileMedia).matches ? hero.mobile : hero.desktop;
              document.head.append(preload);

              for (const asset of ${JSON.stringify(homeAssets)}) {
                const link = document.createElement('link');
                link.crossOrigin = '';
                link.href = asset;
                if (asset.endsWith('.css')) {
                  link.rel = 'preload';
                  link.as = 'style';
                } else {
                  link.rel = 'modulepreload';
                }
                document.head.append(link);
              }
            }
          `,
        }]
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react'
          }
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
})
