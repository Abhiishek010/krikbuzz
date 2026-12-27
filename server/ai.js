import { existsSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { abusive, answers, lines, refusal } from './facts.js'

export function intelligence(env = process.env, now = Date.now) {
  const path = env.MODEL_PATH || 'data/qwen2.5-0.5b-instruct-q4_k_m.gguf'
  let worker,
    ready = false,
    serial = 0
  const jobs = new Map()
  const plans = new Map()
  const pending = new Map()
  let retryAt = 0,
    nextBackground = 0,
    streak = 0,
    inFlight = 0,
    lastWarning = 0
  // One budget shared across all fixtures on this hub. Never queue deliveries.
  const backgroundGap = Math.ceil(60000 / Math.min(60, Math.max(1, Number(env.AI_BACKGROUND_RPM) || 6)))
  const stats = { requests: 0, succeeded: 0, cacheHits: 0, limited: 0, failures: 0, lastError: null }
  function failed(reason) {
    stats.failures++
    stats.lastError = reason
    if (Date.now() - lastWarning > 30000) {
      console.warn('Hosted AI fallback', reason)
      lastWarning = Date.now()
    }
  }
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
  async function generate(instruction, options, creative = false, background = false) {
    if (!ready || jobs.size >= 8) return
    const prompt = instruction + '\nReply only: ' + options.join(' or ')
    let result
    if (env.AI_URL) {
      if (now() < retryAt || inFlight >= 2) return
      if (background) {
        if (inFlight || now() < nextBackground) return
        nextBackground = now() + backgroundGap
      }
      inFlight++
      stats.requests++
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
        if (!response.ok) {
          if (response.status === 429) {
            stats.limited++
            const retry = response.headers.get('retry-after')
            const wait = Number.isFinite(Number(retry))
              ? Number(retry) * 1000
              : Date.parse(retry) - now()
            const delay = Math.max(wait || 0, Math.min(300000, 15000 * 2 ** Math.min(streak++, 5)))
            retryAt = Math.max(retryAt, now() + delay)
            // Expose only the quota category. Provider messages may contain account data.
            const body = await response.json().catch(() => null)
            const message = String(body?.error?.message || '')
            const category = message.match(
              /\b(?:requests|tokens) per (?:minute|day)\b|\b(?:RPM|RPD|TPM|TPD)\b/i,
            )?.[0]
            stats.limitType =
              category ||
              (response.headers.get('x-ratelimit-remaining-requests') === '0'
                ? 'Requests/day'
                : response.headers.get('x-ratelimit-remaining-tokens') === '0'
                  ? 'Tokens/minute'
                  : 'Provider quota')
            failed('HTTP 429')
            return
          }
          await response.body?.cancel()
          failed('HTTP ' + response.status)
          return
        }
        result = (await response.json()).choices[0].message.content.trim()
        if (!options.includes(result)) {
          failed('Unexpected reply')
          return
        }
        stats.succeeded++
        if (now() >= retryAt) {
          streak = 0
          stats.lastError = null
          stats.limitType = null
        }
      } catch (e) {
        failed(e.name === 'TimeoutError' ? 'Timeout' : 'Provider request failed')
        return
      } finally {
        inFlight--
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
  // Cache only a model-selected order of safe styles. Never share rendered facts,
  // names, questions or chat across matches. Local inference remains per delivery.
  async function hostedStyle(ball, labels) {
    const key = String(ball.outcome) + '/' + labels.length
    const cached = plans.get(key)
    if (cached && cached.until > now()) {
      stats.cacheHits++
      return { label: cached.order[ball.seq % labels.length], aiSource: 'cached-style' }
    }
    const shared = pending.has(key)
    if (!shared) {
      const orders = labels.map((_, i) => [...labels.slice(i), ...labels.slice(0, i)].join(''))
      const focus = ball.shot
        ? 'A placement, B direction, C batter, D action, E reaction'
        : 'A action, B player, C reaction'
      const request = generate(
        'Rank cricket commentary styles for the delivery outcome ' +
          ball.outcome +
          '. ' +
          focus +
          '. Choose one ordering, most suitable first.',
        orders,
        true,
        true,
      )
        .then((order) => {
          if (order) plans.set(key, { order, until: now() + 1800000 })
          return order
        })
        .finally(() => pending.delete(key))
      pending.set(key, request)
    }
    const order = await pending.get(key)
    if (!order) {
      if (!cached) return {}
      stats.cacheHits++
      return { label: cached.order[ball.seq % labels.length], aiSource: 'cached-style' }
    }
    if (shared) stats.cacheHits++
    return {
      label: order[ball.seq % labels.length],
      aiSource: shared ? 'shared-style' : 'hosted-style',
    }
  }
  return {
    metrics: () => ({
      ...stats,
      backoffSeconds: Math.max(0, Math.ceil((retryAt - now()) / 1000)),
    }),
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
      const { label, aiSource } = env.AI_URL
        ? await hostedStyle(b, labels)
        : {
            aiSource: 'local',
            label: await generate(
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
            ),
          }
      const commentary = options[labels.indexOf(label)]
      const fields = commentary ? { commentary, ai: true, aiSource } : {}
      if (b.inningsEnd) {
        const h = b.highlights
        const choice = await generate(
          'Pick the key highlight. A ' + h[0] + ' B ' + h[1] + ' C ' + h[2],
          ['A', 'B', 'C'],
          true,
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
