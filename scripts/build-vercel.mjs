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
});
