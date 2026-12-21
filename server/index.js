import { mkdirSync } from 'node:fs'
import { createApp } from './app.js'
mkdirSync('data', { recursive: true })
const app = await createApp()
app.server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log('Krikbuzz Live at http://localhost:' + app.server.address().port)
})
