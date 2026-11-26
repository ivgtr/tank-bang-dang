import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'], arenas: ['./src/stages/authored-arenas.json'] },
      },
    },
  },
})
