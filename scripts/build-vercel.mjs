import { mkdirSync, writeFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import esbuild from 'esbuild';

// Every bare package specifier left out of the bundle. They load from
// node_modules at runtime, so Vercel must ship them with the function.
const externals = new Set();
const collectExternals = {
  name: 'collect-externals',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, (args) => {
      if (!isBuiltin(args.path)) externals.add(args.path);
      return { path: args.path, external: true };
    });
  },
};

const result = await esbuild.build({
  stdin: {
    contents: 'export { handler as default } from "./dist/vercel.js";',
    resolveDir: process.cwd(),
    loader: 'js',
  },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  plugins: [collectExternals],
  write: false,
});

// dist/ is CommonJS, so the bundle calls require(); ESM has none, so make one.
// Vercel's file tracer only follows static `import`s in an .mjs file, not
// require() calls, so import each external package as well: that makes the
// tracer ship it (and its dependencies) with the function.
const header = [
  ...[...externals].sort().map((p) => `import ${JSON.stringify(p)};`),
  "import { createRequire as __createRequire } from 'node:module';",
  'const require = __createRequire(import.meta.url);',
].join('\n');

mkdirSync('api', { recursive: true });
writeFileSync('api/index.mjs', `${header}\n${result.outputFiles[0].text}`);
console.log(`api/index.mjs: ${externals.size} external packages imported`);

// Vercel requires a static output directory even for API-only projects.
// No index.html here on purpose: it would shadow the "/" rewrite to /api.
mkdirSync('public', { recursive: true });
writeFileSync('public/robots.txt', 'User-agent: *\nDisallow: /\n');
