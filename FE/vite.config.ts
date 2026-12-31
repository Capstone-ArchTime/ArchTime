import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// https://vite.dev/config/
const startPilot = (command: string, mode: string) => process.env.VITE_HYBRID_START ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_HYBRID_START ?? (command === 'serve' ? 'opt-in' : 'off');

/**
 * What pdf.js reads while it draws a page (character maps, the standard fonts, picture decoders, colour profiles), served by
 * ArchTime itself: nothing of a document, not even which font it uses, is asked of another site. See components/reader/pdf.ts.
 */
function pdfjsFiles(): Plugin {
  const root = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
  const base = `assets/pdfjs-${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version}`;
  const folders = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
  return {
    name: 'archtime-pdfjs-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(`/${base}/`)) { next(); return; }
        // The names are plain (checked below), so nothing has to be decoded.
        const [folder, file, more] = req.url.split('?')[0].slice(base.length + 2).split('/');
        if (more !== undefined || !folders.includes(folder) || !/^[\w.-]+$/.test(file ?? '') || !existsSync(path.join(root, folder, file))) { next(); return; }
        if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
        if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
        createReadStream(path.join(root, folder, file)).pipe(res);
      });
    },
    generateBundle() {
      for (const folder of folders) for (const file of readdirSync(path.join(root, folder)))
        this.emitFile({ type: 'asset', fileName: `${base}/${folder}/${file}`, source: readFileSync(path.join(root, folder, file)) });
    },
  };
}

/**
 * /version.json: which commit this build is of, so anybody can tell what a site runs. The commit comes from the build's
 * environment (Vercel sets VERCEL_GIT_COMMIT_SHA); without it the file says null, never a guess.
 */
function versionFile(): Plugin {
  return {
    name: 'archtime-version-file',
    generateBundle() {
      const commit = [process.env.ARCHTIME_COMMIT, process.env.VERCEL_GIT_COMMIT_SHA].map(v => v?.trim().toLowerCase()).find(v => v && /^[0-9a-f]{7,40}$/.test(v)) ?? null;
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit, builtAt: new Date().toISOString() }) });
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), tailwindcss(), pdfjsFiles(), versionFile()],
  define: {
    // The C4 demo data ships only with the dev server or a build made with VITE_C4_DEMO=true (an approved preview).
    // A compile-time constant, so a production build without the flag drops the demo and its data chunk entirely.
    __C4_DEMO_BUILD__: JSON.stringify(command === 'serve' || (process.env.VITE_C4_DEMO ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_C4_DEMO) === 'true'),
    // The Hybrid Edition prototype (src/hybrid), the same way: dev server, or VITE_HYBRID_PREVIEW=true.
    __HYBRID_PREVIEW__: JSON.stringify(command === 'serve' || (process.env.VITE_HYBRID_PREVIEW ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_HYBRID_PREVIEW) === 'true'),
    // The "Start here" pilot on the workspace page: VITE_HYBRID_START=off (default: none of its code ships) | opt-in (the page
    // offers it, each person chooses) | on (it is the page, and each person can go back). The dev server is opt-in.
    __HYBRID_START__: JSON.stringify(['opt-in', 'on'].includes(startPilot(command, mode))),
    __HYBRID_START_DEFAULT__: JSON.stringify(startPilot(command, mode) === 'on'),
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    manifest: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Keep React and its renderer together to preserve initialization order.
          // Leave UI modules automatic so a vendor group cannot pull lazy forms,
          // selects and other route-only controls into the initial download.
          groups: [
            {
              name: 'react-runtime',
              test: /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
              priority: 30,
              includeDependenciesRecursively: false,
            },
            {
              name: 'router',
              test: /[\\/]node_modules[\\/](?:react-router|react-router-dom)[\\/]/,
              priority: 20,
              includeDependenciesRecursively: false,
            },
            // Only the document reader loads it, and only when a document is opened.
            { name: 'pdfjs', test: /[\\/]node_modules[\\/]pdfjs-dist[\\/]/, priority: 10, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
  server: {
    open: true,
  },
}))
