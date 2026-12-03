import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server proxies socket.io traffic to the backend so the browser talks to a
// single origin (no CORS in dev). In production the built app is served by the
// same Express server, so it is same-origin there too.
//
// The socket URL is injected as the global __SOCKET_URL__ (empty string => the
// client connects to the same origin as the page). Set VITE_SOCKET_URL in a
// .env file or the environment only when the client and server are hosted apart.
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const { env: processEnv } = process;
  const socketUrl = fileEnv.VITE_SOCKET_URL || processEnv.VITE_SOCKET_URL || '';
  const defaultLocale = fileEnv.VITE_DEFAULT_LOCALE || processEnv.VITE_DEFAULT_LOCALE || '';

  return {
    plugins: [react()],
    define: {
      __SOCKET_URL__: JSON.stringify(socketUrl),
      __DEFAULT_LOCALE__: JSON.stringify(defaultLocale),
    },
    server: {
      port: 5173,
      proxy: {
        '/socket.io': {
          target: 'http://localhost:8080',
          ws: true,
        },
        '/avatars': {
          target: 'http://localhost:8080',
        },
        '/api': {
          target: 'http://localhost:8080',
        },
      },
    },
    build: {
      outDir: 'dist',
    },
  };
});
