import { rmSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { validateClientEnv } from './scripts/env.mjs';
import { createTtsHandler, type TtsEnv } from './server/tts-handler.ts';

/**
 * Plugin that adds security-related meta tags to the HTML head.
 * These provide client-side CSP and other security protections.
 * Full HTTP headers should be configured on the production web server.
 */
function securityHeadersPlugin(): Plugin {
  return {
    name: 'constellation-civic:security-headers',
    transformIndexHtml(html) {
      // Add Content-Security-Policy meta tag (client-side CSP)
      const csp = [
        '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob:; connect-src \'self\'; font-src \'self\'; frame-ancestors \'none\';"',
      ].join('\n');

      // Add Referrer-Policy meta tag
      const referrer = '<meta name="referrer" content="no-referrer">';

      // HSTS and X-Content-Type-Options are HTTP response headers,
      // but we add a hint meta tag for completeness
      const hstsHint = '<meta http-equiv="Cache-Control" content="no-transform">';

      // Mic permission notice - note that actual microphone permission
      // is handled at the browser level; this is a documentation hint
      const micNotice = '<meta name="cpm" content="microphone self only">';

      const modifiedHtml = html.replace(
        '</head>',
        `${csp}\n${referrer}\n${hstsHint}\n${micNotice}\n</head>`
      );

      return modifiedHtml;
    },
  };
}

/**
 * The MSW worker script is served from public/ by the dev server only.
 * Remove it from the build output so it can never ship to production.
 */
function stripMockWorkerFromBuild(): Plugin {
  let outDir = 'dist';
  return {
    name: 'constellation-civic:strip-mock-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      rmSync(fileURLToPath(new URL(`./${outDir}/mockServiceWorker.js`, import.meta.url)), {
        force: true,
      });
    },
  };
}

/**
 * Development / preview server mount for the TTS proxy (`POST /api/tts`). The handler itself
 * lives in server/tts-handler.ts and does not depend on Vite. It reads server-only variables
 * (SARVAM_API_KEY and friends), which never enter the client bundle.
 */
function ttsProxyPlugin(mode: string): Plugin {
  const mount = (middlewares: {
    use: (path: string, handler: ReturnType<typeof createTtsHandler>) => unknown;
  }) => {
    const serverEnv = loadEnv(mode, process.cwd(), '') as TtsEnv;
    middlewares.use('/api/tts', createTtsHandler({ env: serverEnv }));
  };
  return {
    name: 'constellation-civic:tts-proxy',
    configureServer(server) {
      mount(server.middlewares);
    },
    configurePreviewServer(server) {
      mount(server.middlewares);
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  validateClientEnv(env, { command });

  return {
    plugins: [react(), tailwindcss(), stripMockWorkerFromBuild(), ttsProxyPlugin(mode), securityHeadersPlugin()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      strictPort: false,
    },
    preview: {
      port: 4173,
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      cssCodeSplit: true,
      reportCompressedSize: true,
    },
  };
});
