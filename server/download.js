import { mkdirSync, createWriteStream, renameSync, existsSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { createHash } from 'node:crypto'

const file = 'qwen2.5-0.5b-instruct-q4_k_m.gguf'
const repo = 'Qwen/Qwen2.5-0.5B-Instruct-GGUF'
mkdirSync('data', { recursive: true })
const path = 'data/' + file
if (!existsSync(path)) {
  const meta = await fetch('https://huggingface.co/api/models/' + repo + '?blobs=true')
  if (!meta.ok) throw Error('Model metadata unavailable ' + meta.status)
  const {sha, siblings} = await meta.json()
  const {lfs} = siblings.find(s => s.rfilename === file)
  const response = await fetch('https://huggingface.co/' + repo + '/resolve/' + sha + '/' + file)
  if (!response.ok) throw Error('Model download failed ' + response.status)
  const hash = createHash('sha256')
  await pipeline(response.body, async function* (chunks) {
    for await (const chunk of chunks) { hash.update(chunk); yield chunk }
  }, createWriteStream(path + '.part'))
  if (hash.digest('hex') !== lfs.sha256) throw Error('Model checksum mismatch')
  renameSync(path + '.part', path)
  console.log('Verified', path, sha, lfs.sha256)
}
