import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // opentype.js 1.3.5 esm has no default export, but dxf-viewer imports one.
  // The UMD build does, and esbuild gives it a proper default. ponytail: alias, not a shim file.
  resolve: { alias: { 'opentype.js': 'opentype.js/dist/opentype.js' } },
})
