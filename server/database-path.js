// Normalize before resolving the volume path: a leading tab makes /app relative.
export function databasePath(env) {
  const path = env.DB_PATH?.trim() || 'data/live.sqlite'
  if (/[\r\n\t\0]/.test(path)) {
    throw Error('DB_PATH contains an embedded control character. Re-enter the database filename.')
  }
  return path
}
