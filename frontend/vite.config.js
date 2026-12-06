import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Cổng 5173 khớp với CLIENT_ORIGIN mặc định trong backend/.env (CORS allowlist).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
});
