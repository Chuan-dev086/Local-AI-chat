import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;

          if (id.includes("/react-syntax-highlighter/"))
            return "syntax-highlighter";
          if (id.includes("/refractor/") || id.includes("/highlight.js/"))
            return "syntax-languages";
          if (id.includes("/katex/")) return "katex";
          if (id.includes("/@mui/") || id.includes("/@emotion/")) return "mui";
          if (id.includes("/react-dom/") || id.includes("/react/"))
            return "react-vendor";
        },
      },
    },
  },
});
