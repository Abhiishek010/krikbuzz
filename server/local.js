import { parentPort, workerData } from 'node:worker_threads'
import { getLlama, LlamaChatSession } from 'node-llama-cpp'
const llama = await getLlama({ gpu: false, build: 'never' })
const model = await llama.loadModel({ modelPath: workerData })
const context = await model.createContext({ contextSize: 1024, threads: 3 })
const sequence = context.getSequence()
parentPort.postMessage({ ready: true })
// A single worker owns the context. Fresh chat history per job prevents cross-user leakage.
let queue = Promise.resolve()
parentPort.on('message', (job) => {
  queue = queue
    .then(async () => {
      const { id, prompt, options, expires, creative } = job
      if (Date.now() > expires) return
      const grammar = await llama.createGrammar({
        grammar: 'root ::= ' + options.map((x) => JSON.stringify(x)).join(' | '),
      })
      const session = new LlamaChatSession({
        contextSequence: sequence,
        systemPrompt: 'You cover cricket. Follow the exact output constraints.',
      })
      try {
        const result = await session.prompt(prompt, {
          grammar,
          temperature: creative ? 0.85 : 0,
          maxTokens: 80,
        })
        parentPort.postMessage({ id, result })
      } finally {
        session.dispose()
      }
    })
    .catch((e) => {
      console.warn(e.message)
      parentPort.postMessage({ id: job.id })
    })
})
