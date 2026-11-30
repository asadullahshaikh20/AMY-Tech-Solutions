import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Preloads the two Latin font files the homepage always uses, so they arrive alongside the CSS.
 * Without this the browser only discovers them after parsing the CSS, draws the giant hero headline
 * in a fallback font first, and the page jumps when the real font swaps in.
 */
function preloadFonts(patterns) {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml(_html, ctx) {
      if (!ctx.bundle) return [];
      const files = Object.keys(ctx.bundle).filter((f) => f.endsWith('.woff2') && patterns.some((p) => p.test(f)));
      return files.map((f) => ({
        tag: 'link',
        attrs: { rel: 'preload', href: `/${f}`, as: 'font', type: 'font/woff2', crossorigin: '' },
        injectTo: 'head-prepend',
      }));
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    preloadFonts([/\/inter-latin-wght-normal-[^/]+\.woff2$/, /\/plus-jakarta-sans-latin-wght-normal-[^/]+\.woff2$/]),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
