import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/cms/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': '/src'
    }
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-icons': ['lucide-react']
        }
      }
    }
  },
  server: {
    port: 3000,
    host: true,
    proxy: {
      '/cms/api': {
        target: 'http://localhost:8001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/cms\/api/, '/api')
      },
      '/api': {
        target: 'http://localhost:8001',
        changeOrigin: true
      },
      '/sso': {
        target: process.env.VITE_WORKSPACE_URL || 'http://localhost:3001',
        changeOrigin: true
      }
    }
  }
});
