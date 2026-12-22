import { mortarSite, type MortarTheme } from '@mortar-kit/admin/vite';
import midnight from '@mortar-kit/theme-midnight';
import mono from '@mortar-kit/theme-mono';
import soft from '@mortar-kit/theme-soft';
import warm from '@mortar-kit/theme-warm';
import { defineConfig } from 'vite';

// Example Mortar site. mortarSite() is the whole setup: SSR with public
// pages sent as plain HTML (no JavaScript, apart from interactive bricks
// such as the contact form), the admin at /admin, and server functions over
// `server` from src/server/mortar.ts, which the app reaches through
// `virtual:mortar`. Documents are JSON files in
// content/<collection>/<slug>.json, uploads are in uploads/<key>.
//
// A site would pass one theme; the example takes
// MORTAR_THEME=midnight|warm|soft|mono so each can be tried (the default
// look without it).
const themes: Record<string, MortarTheme> = { midnight, mono, soft, warm };
const theme = process.env.MORTAR_THEME;
if (theme && !themes[theme]) throw new Error(`MORTAR_THEME must be one of ${Object.keys(themes).join(', ')}`);
export default defineConfig({
  plugins: [mortarSite({ theme: theme ? themes[theme] : undefined })],
  server: { port: Number(process.env.PORT ?? 3000) },
});
