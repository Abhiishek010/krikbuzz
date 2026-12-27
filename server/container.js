import { lstatSync, lchownSync } from 'node:fs'
import { resolve } from 'node:path'
import { databasePath } from './database-path.js'

// Railway mounts the volume after the image is built. Only manage the dedicated
// data directory and this database's files, never an arbitrary configured path.
if (process.getuid() === 0) {
  const dir = '/app/data'
  const database = resolve(databasePath(process.env))
  const { uid, gid } = lstatSync('/home/node')
  if (!uid || !gid) throw Error('Expected an unprivileged node account')
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a directory at /app/data')
  if (database === dir + '/live.sqlite') {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const file = database + suffix
      const entry = lstatSync(file, { throwIfNoEntry: false })
      if (!entry) continue
      if (!entry.isFile() || entry.nlink !== 1) throw Error('Expected a regular file at ' + file)
      if (entry.uid !== uid || entry.gid !== gid) lchownSync(file, uid, gid)
    }
    lchownSync(dir, uid, gid)
  }
  process.setgroups([])
  process.setgid(gid)
  process.setuid(uid)
}
await import('./index.js')
