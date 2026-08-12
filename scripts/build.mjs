import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'dist')

await rm(out, { recursive: true, force: true })
await mkdir(join(out, 'renderer'), { recursive: true })
await mkdir(join(out, 'tauri-sidecar'), { recursive: true })

// Keep production resources lean and avoid shipping application source text.
// Local debugging builds can opt in with RINO_SOURCEMAP=1.
const shared = {
  bundle: true,
  sourcemap: process.env.RINO_SOURCEMAP === '1',
  logLevel: 'info',
}

await Promise.all([
  esbuild.build({
    ...shared,
    entryPoints: { app: join(root, 'src/renderer/main.tsx') },
    outdir: join(out, 'renderer'),
    platform: 'browser',
    format: 'esm',
    target: 'chrome120',
    jsx: 'automatic',
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
    assetNames: 'assets/[name]-[hash]',
    loader: { '.ttf': 'file' },
  }),
  esbuild.build({
    ...shared,
    entryPoints: [join(root, 'src/tauri-sidecar/index.ts')],
    outfile: join(out, 'tauri-sidecar/index.js'),
    platform: 'node',
    format: 'esm',
    target: 'node20',
  }),
])

await cp(join(root, 'src/renderer/index.html'), join(out, 'renderer/index.html'))
await cp(join(root, 'src/renderer/styles.css'), join(out, 'renderer/styles.css'))
await cp(join(root, 'src/renderer/assets'), join(out, 'renderer/assets'), { recursive: true })
await cp(
  join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
  join(out, 'renderer/pdf.worker.min.mjs'),
)
console.log(`Built → ${out}`)
