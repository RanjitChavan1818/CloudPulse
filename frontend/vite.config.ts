import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Public build setting only. Leave unset for the local proxy or same-origin hosting.
const apiOrigin = process.env.VITE_API_ORIGIN ?? ''
if (apiOrigin) {
  const url = URL.parse(apiOrigin)
  if (!url || url.protocol !== 'https:' || apiOrigin !== url.origin)
    throw Error('VITE_API_ORIGIN must be a canonical HTTPS origin without a trailing slash')
}

export default defineConfig({
  define: { __CLOUDPULSE_API_ORIGIN__: JSON.stringify(apiOrigin) },
  envDir: false,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { strictPort: true, proxy: { '/api': 'http://localhost:5000' } },
})
