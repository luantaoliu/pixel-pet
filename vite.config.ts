import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
        vue: resolve(import.meta.dirname, 'src/vue.ts'),
        react: resolve(import.meta.dirname, 'src/react.ts'),
        'species/cat': resolve(import.meta.dirname, 'src/species/cat.ts'),
        'species/dog': resolve(import.meta.dirname, 'src/species/dog.ts'),
        skins: resolve(import.meta.dirname, 'src/species/cat-skins.ts'),
        props: resolve(import.meta.dirname, 'src/props/builtins.ts'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external: ['vue', 'react'],
      output: {
        assetFileNames: assetInfo => {
          if (assetInfo.names?.some(n => n.endsWith('.css'))) return 'style.css';
          return 'assets/[name][extname]';
        },
      },
    },
  },
});
