import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { HOME_HERO_IMAGE } from './src/config/cloudinaryAssets.js'
import HomeHero from './src/pages/shop/HomeHero.jsx'
import {
  readShopStateFromSearch,
  resolvePublicApiOrigin,
  shopProductsQuery,
  startCatalogRequests,
} from './src/utils/catalogStartup.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const routeModules = {
  '/': 'shop/Home',
  '/shop': 'shop/Shop',
  '/product': 'shop/ProductDetails',
  '/cart': 'shop/Cart',
  '/wishlist': 'shop/Wishlist',
  '/login': 'auth/Login',
  '/admin/login': 'auth/Login',
  '/register': 'auth/Register',
  '/forgot-password': 'auth/ForgotPassword',
  '/reset-password': 'auth/ResetPassword',
  '/verify-email': 'auth/VerifyEmail',
}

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

function createHomeShellTags() {
  const heroCss = readFileSync(path.join(__dirname, 'src/pages/shop/HomeHero.css'), 'utf8')
  return [
    {
      tag: 'template',
      attrs: { id: 'greenleaf-home-shell-template' },
      injectTo: 'body',
      children: `
        <div id="greenleaf-home-shell">
          <style>
            body:has(> #greenleaf-home-shell) { margin: 0; }
            #greenleaf-home-shell {
              min-height: 100vh;
              background: radial-gradient(circle at 10% 5%, #e7eee1 0, transparent 34%), #f5f6f0;
              color: #173c2a;
              font: 400 1rem/1.5 "Plus Jakarta Sans", system-ui, sans-serif;
            }
            #greenleaf-home-shell *, #greenleaf-home-shell::before { box-sizing: border-box; }
            #greenleaf-home-shell::before {
              content: "";
              display: block;
              height: 69px;
              background: white;
              border-bottom: 1px solid #e2e9df;
            }
            @media (max-width: 900px) {
              #greenleaf-home-shell::before { height: 107px; }
            }
            #greenleaf-home-shell + #root { display: none; }
            ${heroCss}
          </style>
          ${renderToStaticMarkup(createElement(HomeHero))}
        </div>
      `,
    },
    {
      tag: 'script',
      injectTo: 'body',
      children: `
        (() => {
          const template = document.getElementById('greenleaf-home-shell-template');
          if (location.pathname.replace(/\\/+$/, '') === '') {
            const shell = template.content.firstElementChild;
            document.getElementById('root').before(shell);
            const disposeOnNavigation = () => {
              if (shell.isConnected && location.pathname === '/') return;
              shell.remove();
              window.removeEventListener('greenleaf-navigate', disposeOnNavigation);
              window.removeEventListener('popstate', disposeOnNavigation);
            };
            window.addEventListener('greenleaf-navigate', disposeOnNavigation);
            window.addEventListener('popstate', disposeOnNavigation);
          }
          template.remove();
        })();
      `,
    },
  ]
}

function preloadRoutes() {
  let apiOrigin
  let base
  return {
    name: 'preload-public-routes',
    configResolved(config) {
      apiOrigin = config.env.VITE_API_URL || ''
      base = config.base
    },
    transformIndexHtml(_html, { bundle, chunk }) {
      const entryAssets = getChunkAssets(chunk, bundle)
      const assetsByRoute = {}
      for (const [route, module] of Object.entries(routeModules)) {
        const facadeModuleId = path.resolve(__dirname, `src/pages/${module}.jsx`)
        const entry = Object.values(bundle ?? {}).find((asset) =>
          asset.type === 'chunk' && asset.facadeModuleId === facadeModuleId
        )
        assetsByRoute[route] = [...getChunkAssets(entry, bundle)]
          .filter((asset) => !entryAssets.has(asset))
          .map((asset) => base + asset)
      }

      const safeOrigin = JSON.stringify(apiOrigin).replaceAll('<', '\\u003c')
      return [{
        tag: 'script',
        injectTo: 'head',
        children: `
          (() => {
            const route = location.pathname.replace(/\\/+$/, '') || '/';
            if (route === '/') {
              const hero = ${JSON.stringify(HOME_HERO_IMAGE)};
              const preload = document.createElement('link');
              preload.rel = 'preload';
              preload.as = 'image';
              preload.fetchPriority = 'high';
              preload.href = matchMedia(hero.mobileMedia).matches ? hero.mobile : hero.desktop;
              document.head.append(preload);
            }
            const assetsByRoute = ${JSON.stringify(assetsByRoute)};
            const key = route.startsWith('/product/') ? '/product' : route;
            for (const asset of Object.hasOwn(assetsByRoute, key) ? assetsByRoute[key] : []) {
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
            (${startCatalogRequests.toString()})(window, ${safeOrigin},
              ${resolvePublicApiOrigin.toString()}, ${readShopStateFromSearch.toString()}, ${shopProductsQuery.toString()});
          })();
        `,
      }, ...(chunk ? createHomeShellTags() : [])]
    },
  }
}

export default defineConfig({
  plugins: [react(), preloadRoutes()],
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
