import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { normalizeBasePath, rewriteIndexHtmlSiteUrl } from './services/siteMeta'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', ['VITE_', 'VERCEL'])
  const base = normalizeBasePath(env.VITE_BASE_PATH)
  const siteUrl = env.VITE_SITE_URL
  const isVercelDeploy = env.VERCEL === '1' || env.VERCEL === 'true'

  return {
    base,
    build: {
      rollupOptions: {
        input: { index: 'index.html', ladder: 'ladder/index.html', 'not-found': '404.html' },
      },
    },
    define: {
      'import.meta.env.VITE_IS_VERCEL_DEPLOY': JSON.stringify(isVercelDeploy ? 'true' : 'false'),
    },
    plugins: [
      react(),
      {
        name: 'site-url-html-transform',
        transformIndexHtml(html: string): string {
          return rewriteIndexHtmlSiteUrl(html, siteUrl)
        },
      },
    ],
  }
})
