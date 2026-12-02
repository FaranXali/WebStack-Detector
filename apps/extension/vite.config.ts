import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * The popup is a normal Vite page, built into `dist/` beside the manifest and
 * icons copied from `public/`. `base: './'` keeps asset URLs relative, which is
 * what a `chrome-extension://` page needs: there is no server root.
 *
 * There is no dev server. Load `dist/` as an unpacked extension and run
 * `npm run dev:extension` to rebuild on change.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'chrome120',
  },
})
