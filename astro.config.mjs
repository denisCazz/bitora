// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import node from '@astrojs/node';

const SITEMAP_EXCLUDE = new Set([
  'https://bitora.it/services/',
  'https://bitora.it/404/',
  'https://bitora.it/landing/',
  'https://bitora.it/tools/',
  'https://bitora.it/cmms/',
  'https://bitora.it/shop/',
  'https://bitora.it/demo/',
  'https://bitora.it/progetti/hololux/',
  'https://bitora.it/progetti/kristina/',
  'https://bitora.it/progetti/wine-cafe/',
  'https://bitora.it/progetti/myzone/',
  'https://bitora.it/progetti/tropini-service/',
  'https://bitora.it/automazioni/',
  'https://bitora.it/formazione/',
  'https://bitora.it/piemonte/',
  'https://bitora.it/siti-web/',
  'https://bitora.it/gestionali/',
  'https://bitora.it/casi-studio/',
  'https://bitora.it/contatti/',
  'https://bitora.it/natale_desy/',
  'https://bitora.it/desy_natale/',
]);

// https://astro.build/config
// Sostituisce @astrojs/tailwind (non compatibile con Astro 7): inietta le basi
// Tailwind in ogni pagina, compilate da PostCSS (postcss.config.cjs).
const tailwindBase = {
  name: 'bitora-tailwind-base',
  hooks: {
    'astro:config:setup': ({ injectScript }) => {
      injectScript('page-ssr', "import '/src/styles/tailwind.css';");
    },
  },
};

export default defineConfig({
  adapter: node({ mode: 'standalone' }),
  integrations: [
    tailwindBase,
    sitemap({
      filter: page => {
        if (SITEMAP_EXCLUDE.has(page)) return false;
        if (page.includes('/ops/')) return false;
        return true;
      },
      customPages: [
        'https://bitora.it/blog/',
        'https://bitora.it/blog/quanto-costa-crm-pmi/',
        'https://bitora.it/blog/quanto-costa-sito-web-pmi/',
        'https://bitora.it/blog/gestionale-pmi-2026/',
        'https://bitora.it/blog/web-design-carmagnola-2025/',
        'https://bitora.it/blog/tessere-nfc-ristoranti/',
      ],
      serialize: item => {
        const path = new URL(item.url).pathname;
        const priority =
          path === '/'
            ? 1
            : /^\/(siti-web-professionali|e-commerce|e-commerce-b2b|sistemi-aziendali|app-mobile|intelligenza-artificiale|nfc-ecosystem|servizi|contattaci|aziende-agricole|prezzi|siti-web-ristoranti|software-installatori)\/$/.test(
                  path
                )
              ? 0.9
              : path.startsWith('/progetti/') || path === '/lavori/' || path.startsWith('/blog/')
                ? 0.7
                : /privacy|cookie/.test(path)
                  ? 0.2
                  : 0.6;
        // No lastmod: a build timestamp on every URL tells Google nothing and
        // teaches it to ignore lastmod for this site.
        return { ...item, priority };
      },
    }),
    react(),
  ],
  // Canonical production origin (affects sitemap, etc.)
  site: 'https://bitora.it/',
  base: '/',
  trailingSlash: 'always',
  output: 'server',
  redirects: {
    '/cmms/': '/gestione-interventi/',
    '/services/': '/servizi/',
    // Il vecchio negozio di tessere NFC: ora è su un sottodominio dedicato
    '/shop/': 'https://shopnfc.bitora.it/',
    '/demo/': '/richiedi-demo/',
    '/progetti/hololux/': '/lavori/',
    '/progetti/kristina/': '/progetti/sartoria-kristina/',
    // Consolidated pages — preserve SEO equity
    '/soluzioni/': '/servizi/',
    '/siti-web-piemonte/': '/siti-web-professionali/',
    '/e-commerce-piemonte/': '/e-commerce/',
    '/siti-web-torino/': '/siti-web-professionali/',
    '/carmagnola/': '/siti-web-professionali/',
    '/grafica-digitale-social-media/': '/servizi/',
    '/progetto-fuoco/': '/chi-siamo/',
    '/settori/': '/contattaci/',
    '/settori/ristoranti/': '/siti-web-ristoranti/',
    '/settori/turismo/': '/contattaci/',
    '/settori/professionisti/': '/contattaci/',
    '/tessere-nfc-torino/': '/nfc-ecosystem/',
    '/progetti/wine-cafe/': '/lavori/',
    '/progetti/myzone/': '/lavori/',
    '/progetti/tropini-service/': '/lavori/',
    '/progetti/mistral-gestionale/': '/lavori/',
    // Legacy ai.bitora.it paths (prerendered fallback does not run middleware)
    '/automazioni/': '/intelligenza-artificiale/',
    '/formazione/': '/intelligenza-artificiale/',
    '/piemonte/': '/intelligenza-artificiale/',
    '/siti-web/': '/siti-web-professionali/',
    '/gestionali/': '/sistemi-aziendali/',
    '/casi-studio/': '/lavori/',
    '/contatti/': '/contattaci/',
    '/desy_natale/': '/natale_desy/',
  },
  // Production fix: prevent false-positive CSRF blocks behind proxies/CDNs
  // (e.g. apex vs www, https termination). If you later ensure correct
  // X-Forwarded-* headers, you can re-enable this.
  security: {
    checkOrigin: false,
    allowedDomains: [
      { hostname: 'bitora.it', protocol: 'https' },
      { hostname: 'www.bitora.it', protocol: 'https' },
      { hostname: 'ai.bitora.it', protocol: 'https' },
    ],
  },
  compressHTML: true,
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'viewport',
  },
  build: {
    inlineStylesheets: 'auto',
    assets: 'assets',
  },
  publicDir: './public',
  outDir: './dist',
  // Production response headers (security, cache, www -> apex) live in
  // server.mjs: `server.headers` here only applies to `astro dev`/`preview`.
  vite: {
    server: {
      // Dev-only: allow POSTs when accessing via non-localhost hostnames/tunnels.
      // This prevents Vite's CSRF protection from rejecting cross-site form posts.
      cors: true,
      allowedHosts: true,
      hmr: {
        host: 'localhost',
        port: 4321,
        protocol: 'ws',
      },
    },
    build: {
      cssMinify: 'lightningcss',
      // esbuild: output within ~1-2% of terser at a fraction of the CPU/RAM.
      minify: 'esbuild',
    },
    ssr: {
      noExternal: ['react-icons'],
      external: ['@prisma/adapter-pg', '@prisma/client', 'pg'],
    },
  },
});
