import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const base = process.env.SAVERAIL_BASE || '/herramientas/saverail/'
if (!/^\/(?:[\w.-]+\/)*$/.test(base) || base.split('/').some(p => p === '..' || p === '.')) {
  throw new Error('SAVERAIL_BASE debe ser una ruta absoluta con / al final.')
}

export default defineConfig({
  base,
  plugins: [react(), {
    name: 'static-policy',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<!-- policy -->', `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:">`)
    }
  }],
  build: { target: 'es2022' },
})
