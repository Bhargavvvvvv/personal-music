import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { api } from './local/library.ts'
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'loopback-music',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!req.url?.startsWith('/api/')) return next()
          api(req, res).catch(next)
        })
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 4313,
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/*.local.json',
        '**/.dev.vars*',
        '**/secrets*.json',
        '**/client_secret*.json',
        '**/*-key.json',
        '**/*service-account*.json',
        '**/*credentials*.json',
        '**/wrangler.production.jsonc',
        '**/.git/**',
      ],
    },
  },
})
