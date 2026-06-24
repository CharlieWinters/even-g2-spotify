import { defineConfig } from "vite";

// Relative base so the built bundle works when sideloaded from any path on the
// Even Hub WebView. host:true exposes a LAN URL for the phone/simulator.
export default defineConfig({
  base: "./",
  server: { host: true, port: 5173, strictPort: true },
  build: { target: "esnext", assetsInlineLimit: 100000000 },
});
