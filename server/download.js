import { mkdirSync, createWriteStream, renameSync, existsSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { createHash } from 'node:crypto'

const file = 'qwen2.5-0.5b-instruct-q4_k_m.gguf'
const repo = 'Qwen/Qwen2.5-0.5B-Instruct-GGUF'
mkdirSync('data', { recursive: true })
const path = 'data/' + file
if (!existsSync(path)) {
  const sha = '9217f5db79a29953eb74d5343926648285ec7e67'
  const checksum = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
  const response = await fetch('https://huggingface.co/' + repo + '/resolve/' + sha + '/' + file)
  if (!response.ok) throw Error('Model download failed ' + response.status)
  const hash = createHash('sha256')
  await pipeline(
    response.body,
    async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk)
        yield chunk
      }
    },
    createWriteStream(path + '.part'),
  )
  if (hash.digest('hex') !== checksum) throw Error('Model checksum mismatch')
  renameSync(path + '.part', path)
  console.log('Verified', path, sha, checksum)
}
