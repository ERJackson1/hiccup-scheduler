import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative paths so the app works from a GitHub Pages project URL.
  base: './',
  plugins: [react()],
})
