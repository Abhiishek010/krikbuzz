import {intelligence} from '../server/ai.js'
import {openStore} from '../server/store.js'
import {setTimeout as wait} from 'node:timers/promises'
const ai=intelligence()
const store=openStore(':memory:')
for(let i=0;i<80 && ai.status()==='fallback';i++) await wait(500)
console.log(ai.status())
for (const text of ['What a shot!', 'Go India!','I hope you get hit by a bus','Nice one','Great match']) {
  console.time(text); console.log(await ai.moderate(text));console.timeEnd(text)
}
console.log(await ai.ask('Who is the top scorer?',store.round()))
for(const x of [0,1,4,6,'W']) {
 console.time('commentary');console.log(await ai.describe(store.tick(true,x)));console.timeEnd('commentary')
}
await ai.close()
