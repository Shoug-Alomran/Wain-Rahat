/**
 * Copy pdf.js's worker into /public so the browser can load it from our own
 * origin (allowed by the CSP's worker-src 'self'). Runs before dev and build,
 * so it always matches the installed pdfjs-dist version.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const src = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
mkdirSync("public", { recursive: true });
copyFileSync(src, "public/pdf.worker.min.mjs");
