import { defineConfig } from 'vite';

// The Stellar SDK is most of the bundle and rarely changes, so it gets its own file.
export default defineConfig({
  build: {
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'stellar', test: /node_modules/ }] } } },
  },
});
