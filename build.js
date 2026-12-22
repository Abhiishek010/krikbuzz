import { build } from 'esbuild'
import { cpSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { flags } from './game.js'
cpSync('public', 'dist', { recursive: true })
for (const flag of Object.values(flags))
  copyFileSync('node_modules/flag-icons/flags/4x3/' + flag + '.svg', 'dist/' + flag + '.svg')
for (const font of ['inter', 'plus-jakarta-sans'])
  copyFileSync(
    'node_modules/@fontsource-variable/' + font + '/files/' + font + '-latin-wght-normal.woff2',
    'dist/' + font + '.woff2',
  )
for (const size of [192, 512])
  await sharp('public/mark.svg', { density: 1000 })
    .resize(size, size, { fit: 'contain', background: 'white' })
    .flatten({ background: 'white' })
    .png()
    .toFile('dist/' + size + '.png')
await build({
  entryPoints: ['client/app.jsx'],
  bundle: true,
  jsx: 'automatic',
  minify: true,
  outfile: 'dist/app.js',
  external: ['/*.woff2', '/*.webp'],
})
writeFileSync('dist/sw.js', readFileSync('public/sw.js', 'utf8').replace('BUILD', Date.now()))
