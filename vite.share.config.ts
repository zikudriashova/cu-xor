import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Сборка «для пересылки»: весь JS и CSS встраиваются в один HTML-файл.
 * Файл открывается двойным кликом в Chrome / Edge / Safari — без Node и сервера.
 */
export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    outDir: 'share',
    emptyOutDir: true,
    target: 'es2022',
  },
});
