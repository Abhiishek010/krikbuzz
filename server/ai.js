import { existsSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { abusive, answers, lines, refusal } from './facts.js'

export function intelligence(env = process.env) {
  const path = env.MODEL_PATH || 'data/qwen2.5-0.5b-instruct-q4_k_m.gguf'
  let worker,
    ready = false,
    serial = 0
  const jobs = new Map()
  if (env.AI_URL) ready = true
  else if (env.AI_OFF !== '1' && existsSync(path)) {
    worker = new Worker(new URL('./local.js', import.meta.url), { workerData: path })
    worker.on('error', (e) => {
      ready = false
      console.error('Model unavailable:', e.message)
    })
    worker.on('message', ({ ready: ok, id, result }) => {
      if (ok) {
        ready = true
        console.log('Qwen ready')
      } else jobs.get(id)?.(result)
    })
  }
  async function generate(instruction, options, creative = false) {
    if (!ready || jobs.size >= 8) return
    const prompt = instruction + '\nReply only: ' + options.join(' or ')
    let result
    if (env.AI_URL) {
      try {
        const response = await fetch(env.AI_URL, {
          method: 'POST',
          signal: AbortSignal.timeout(2200),
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.AI_KEY },
          body: JSON.stringify({
            model: env.AI_MODEL,
            messages: [{ role: 'user', content: prompt }],
            temperature: creative ? 0.8 : 0,
            max_tokens: 80,
          }),
        })
        result = (await response.json()).choices[0].message.content.trim()
      } catch {
        return
      }
    } else {
      const id = ++serial
      result = await new Promise((resolve) => {
        const timer = setTimeout(
          () => {
            jobs.delete(id)
            resolve()
          },
          creative ? 5500 : 3900,
        )
        jobs.set(id, (value) => {
          clearTimeout(timer)
          jobs.delete(id)
          resolve(value)
        })
        worker.postMessage({
          id,
          prompt,
          options,
          expires: Date.now() + (creative ? 5400 : 3800),
          creative,
        })
      })
    }
    if (options.includes(result)) return result
  }
  return {
    status: () => (ready ? (worker ? 'local' : 'hosted') : 'fallback'),
    close: () => worker?.terminate(),
    async moderate(text) {
      if (abusive(text)) return false
      const verdict = await generate(
        'Does this message insult, threaten or attack anyone? Reply YES for abuse or NO for normal cricket banter. "You worthless clown" YES. "What a shot!" NO. Message: ' +
          JSON.stringify(text),
        ['NO', 'YES'],
      )
      return verdict !== 'YES'
    },
    async ask(question, round) {
      const options = answers(question, round)
      if (!options.length) return { answer: refusal, source: 'guardrail' }
      const [key, fact] = options[0]
      const style = await generate(
        'Select reply style for ' +
          JSON.stringify(question) +
          ' using ' +
          key +
          ': ' +
          fact +
          ' A direct, B scorecard, C live update.',
        ['A', 'B', 'C'],
      )
      const response = style && { A: '', B: 'From the scorecard — ', C: 'Live update — ' }[style] + fact
      return { answer: response || fact, source: response ? 'model' : 'scorecard' }
    },
    async describe(b) {
      const { outcome, shot } = b
      const options = lines(b)
      // Decode one label instead of a whole sentence so simultaneous matches can share one CPU worker.
      const labels = options.map((_, i) => String.fromCharCode(65 + i))
      const label = await generate(
        'Choose commentary focus: ' +
          (shot
            ? 'A placement, B direction, C batter, D action, E reaction'
            : 'A action, B player, C reaction') +
          '. Ball: ' +
          outcome +
          ' ' +
          (shot?.sector || ''),
        labels,
        true,
      )
      const commentary = options[labels.indexOf(label)]
      const fields = commentary ? { commentary, ai: true } : {}
      if (b.inningsEnd) {
        const h = b.highlights
        const choice = await generate(
          'Pick the key highlight. A ' + h[0] + ' B ' + h[1] + ' C ' + h[2],
          ['A', 'B', 'C'],
          true,
        )
        const lead = h[['A', 'B', 'C'].indexOf(choice)]
        if (lead)
          Object.assign(fields, { highlights: [lead, ...h.filter((x) => x !== lead)], summaryAI: true })
      }
      return fields
    },
  }
}
