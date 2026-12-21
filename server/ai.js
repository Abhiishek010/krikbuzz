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
    const prompt =
      instruction + '\nOutput exactly one of these options, verbatim:\n' + options.join('\n')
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
        const timer = setTimeout(() => {
          jobs.delete(id)
          resolve()
        }, 2300)
        jobs.set(id, (value) => {
          clearTimeout(timer)
          jobs.delete(id)
          resolve(value)
        })
        worker.postMessage({ id, prompt, options, expires: Date.now() + 2200, creative })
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
      const response = await generate(
        'Answer this cricket question using the verified ' +
          key +
          ' fact only. Question: ' +
          JSON.stringify(question),
        [fact, 'From the scorecard — ' + fact, 'Live update — ' + fact],
      )
      return { answer: response || fact, source: response ? 'model' : 'scorecard' }
    },
    async describe(b) {
      const { batter, bowler, outcome, shot } = b
      const options = lines(b)
      const commentary = await generate(
        'Write one vivid ball commentary line for ' +
          JSON.stringify({ batter, bowler, outcome, sector: shot?.sector }),
        options,
        true,
      )
      const fields = commentary ? { commentary, ai: true } : {}
      if (b.inningsEnd) {
        const h = b.highlights
        const lead = await generate(
          'Choose the most important highlight for the innings summary.',
          h,
          true,
        )
        if (lead)
          Object.assign(fields, { highlights: [lead, ...h.filter((x) => x !== lead)], summaryAI: true })
      }
      return fields
    },
  }
}
