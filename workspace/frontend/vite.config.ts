import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  root: resolve(__dirname, "desktop"),
  publicDir: resolve(__dirname, "public"),
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(__dirname, ".") } },
  define: {
    "process.env.NEXT_PUBLIC_API_URL": JSON.stringify("http://127.0.0.1:18765"),
  },
  server: { strictPort: true },
  build: {
    outDir: resolve(__dirname, "dist-desktop"),
    emptyOutDir: true,
    sourcemap: true,
  },
});
