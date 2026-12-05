import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import esbuild from 'esbuild';

/**
 * Builds the bundle behind the Vercel function api/index.mjs from the compiled Nest app.
 *
 * Nest 12 packages are ESM-only, while dist/ (and some deps, e.g.
 * @nestjs/throttler) are CommonJS and require() them. Vercel's Node runtime
 * does not allow require() of an ES module, so everything is bundled: esbuild
 * links CJS and ESM together at build time and no such require() is left.
 *
 * Only CommonJS packages that need their own files on disk stay external:
 * Prisma (generated client + query engine), argon2 (native binary) and
 * swagger-ui-dist (static assets). Optional peer packages Nest probes for
 * with try/require (e.g. @nestjs/microservices) are not installed; they stay
 * external and simply fail to load, as Nest expects.
 */
const KEEP_EXTERNAL = new Set(['@prisma/client', '.prisma', 'argon2', 'swagger-ui-dist']);

const packageName = (spec) =>
  spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];

// External packages that are actually installed; imported statically below
// so Vercel's file tracer ships them with the function.
const shipped = new Set();

const externalsPlugin = {
  name: 'externals',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, async (args) => {
      if (args.pluginData?.probing) return undefined;
      if (isBuiltin(args.path)) return { path: args.path, external: true };
      const probe = await build.resolve(args.path, {
        kind: args.kind,
        resolveDir: args.resolveDir,
        importer: args.importer,
        pluginData: { probing: true },
      });
      if (probe.errors.length > 0) return { path: args.path, external: true };
      if (KEEP_EXTERNAL.has(packageName(args.path))) {
        shipped.add(args.path);
        return { path: args.path, external: true };
      }
      return undefined; // bundle it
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
  mainFields: ['module', 'main'],
  // Keep class/function names: Nest uses them for DI tokens and log context.
  keepNames: true,
  logLevel: 'error',
  plugins: [externalsPlugin],
  write: false,
});

const header = [
  ...[...shipped].sort().map((p) => `import ${JSON.stringify(p)};`),
  "import { createRequire as __createRequire } from 'node:module';",
  "import { fileURLToPath as __fileURLToPath } from 'node:url';",
  "import { dirname as __pathDirname } from 'node:path';",
  'const require = __createRequire(import.meta.url);',
  'const __filename = __fileURLToPath(import.meta.url);',
  'const __dirname = __pathDirname(__filename);',
].join('\n');

// api/index.mjs is a small committed stub that imports this file, so the
// generated bundle stays out of git while Vercel still traces it.
mkdirSync('dist-vercel', { recursive: true });
writeFileSync('dist-vercel/handler.mjs', `${header}\n${result.outputFiles[0].text}`);
console.log(`dist-vercel/handler.mjs built; external: ${[...shipped].sort().join(', ')}`);

// Vercel requires a static output directory even for API-only projects.
// No index.html here on purpose: it would shadow the "/" rewrite to /api.
mkdirSync('public', { recursive: true });
writeFileSync('public/robots.txt', 'User-agent: *\nDisallow: /\n');

// Apply pending Prisma migrations automatically on Vercel cloud builds
// (using the unpooled/direct Neon endpoint so advisory locks succeed).
if (process.env.VERCEL === '1') {
  const directUrl =
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.DATABASE_URL?.replace('-pooler.', '.');
  if (!directUrl) {
    throw new Error('DATABASE_URL is not set in Vercel environment');
  }
  console.log('Running Prisma migrations on Vercel...');
  execFileSync(
    process.execPath,
    ['./node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    {
      stdio: 'inherit',
      env: { ...process.env, DATABASE_URL: directUrl },
    },
  );
}
