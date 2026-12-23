import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
const startPilot = (command: string, mode: string) => process.env.VITE_HYBRID_START ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_HYBRID_START ?? (command === 'serve' ? 'opt-in' : 'off');

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), tailwindcss()],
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
          ],
        },
      },
    },
  },
  server: {
    open: true,
  },
}))
