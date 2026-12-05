import { mkdirSync, writeFileSync } from 'node:fs';
import esbuild from 'esbuild';

esbuild.buildSync({
  stdin: {
    contents: 'export { handler as default } from "./dist/vercel.js";',
    resolveDir: process.cwd(),
    loader: 'js',
  },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  outfile: 'api/index.mjs',
  // dist/ is CommonJS; give the ESM bundle a real require() for externals.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

// Vercel requires a static output directory even for API-only projects.
// No index.html here on purpose: it would shadow the "/" rewrite to /api.
mkdirSync('public', { recursive: true });
writeFileSync('public/robots.txt', 'User-agent: *\nDisallow: /\n');
