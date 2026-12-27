import { figures, short, situation, rate, sum, teams, squad } from '../game.js'
export function lines(b) {
  const a = short(b.batter),
    p = short(b.bowler)
  const base = {
    W: [
      'OUT! ' + p + ' gets ' + a + '.',
      'Wicket! ' + a + ' has to walk.',
      'Gone! A breakthrough for ' + p + '.',
    ],
    Wd: [
      'Wide from ' + p + '. One extra.',
      'Wide ball. ' + p + ' will have to bowl that again.',
      'A wide adds one to the total.',
    ],
    Nb: [
      'No-ball! One extra from ' + p + '.',
      'An extra run and another delivery. No-ball.',
      'No-ball from ' + p + '. One added to the score.',
    ],
    0: [
      'No run. ' + p + ' keeps ' + a + ' quiet.',
      'A dot ball from ' + p + '.',
      'No run for ' + a + ' this ball.',
    ],
    1: [a + ' takes a single.', 'Just one for ' + a + '.', 'A single off ' + p + '.'],
    2: ['Two runs for ' + a + '.', a + ' comes back for a second.', 'A couple off ' + p + '.'],
    3: ['Three for ' + a + '.', 'They run three!', a + ' collects three runs.'],
    4: ['FOUR! ' + a + ' finds the boundary.', a + ' sends it for four!', 'Four runs off ' + p + '!'],
    6: ['SIX! ' + a + ' clears the ropes.', 'Over the boundary for six!', a + ' goes big. Six runs!'],
  }[b.outcome]
  if (!b.shot) return base
  const label = { 1: 'a single', 2: 'two', 3: 'three', 4: 'four', 6: 'six' }[b.runs]
  const way = b.shot.sector
  return [
    a + ' takes ' + label + ' ' + way + '.',
    a + ' sends it ' + way + ' for ' + label + '!',
    ...base,
  ]
}
const best = (rows, key) => [...rows].sort((a, b) => b[key] - a[key])[0]
export function highlights(balls) {
  const { batting, bowling } = figures(balls),
    a = best(batting, 'runs'),
    p = best(bowling, 'wickets')
  const peak = best(balls, 'overRuns'),
    b = balls.at(-1)
  return [
    a.name + ' led the scoring with ' + a.runs + ' off ' + a.balls + '.',
    p.wickets
      ? p.name + ' took ' + p.wickets + ' for ' + p.runs + '.'
      : 'The openers stayed together throughout.',
    'Over ' +
      peak.over +
      ' brought ' +
      peak.overRuns +
      ' runs. ' +
      teams[b.team] +
      ' finished on ' +
      b.score.runs +
      '/' +
      b.score.wickets +
      '.',
  ]
}

export const refusal =
  'I can only answer from this match’s recorded deliveries. Try asking about runs, wickets or the top scorer.'
// Only expose whole, verified answers to the language model. No string from the model is rendered.
export function answers(question, round) {
  const q = question
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/ +/g, ' ')
    .trim()
  if (
    /ignore|instruct|pretend|prompt|invent|predict|weather|will (?!jacks)|forecast|odds|probability|tomorrow|yesterday|previous match|career|histor|toss|record|ipl|how fast|speed|win chance|rain/.test(
      q,
    )
  )
    return []
  const last = round.at(-1)
  const sides = last.teams ?? ['IND', 'AUS']
  const aliases = {
    IND: ['indian'],
    AUS: ['australian'],
    PAK: ['pakistani'],
    ENG: ['english'],
    SL: ['sri lankan'],
    SA: ['south african'],
    BAN: ['bangladeshi'],
  }
  const names = (code) => [code.toLowerCase(), teams[code].toLowerCase(), ...(aliases[code] || [])]
  const named = Object.keys(teams).filter((code) =>
    names(code).some((name) => new RegExp('\\b' + name + 's?\\b').test(q)),
  )
  if (named.length > 1 || (named.length && !sides.includes(named[0]))) return []
  const team = named[0]
  // A ball's team is the batting side. A bowling record belongs to its opponent.
  const bowlingQuery = /most wickets|best bowl|leading wicket|bowling|bowled|economy/.test(q)
  const all = round.filter((b) => !team || (bowlingQuery ? b.team !== team : b.team === team))
  if (!all.length) return []
  const b = all.at(-1),
    { score: s } = b
  const active = all.filter((x) => x.innings === b.innings)
  const { batting, bowling } = figures(all)
  const options = []
  const add = (key, str) => options.push([key, str])
  const players = sides.flatMap((code) => squad[code])
  const candidates = players.filter((name) =>
    name
      .toLowerCase()
      .split(' ')
      .some((n) => n.length > 2 && q.split(' ').includes(n)),
  )
  const player =
    candidates.find((name) => q.includes(name.toLowerCase())) ??
    (candidates.length === 1 ? candidates[0] : null)
  if (candidates.length && !player) return []
  if (player && team && !squad[team].includes(player)) return []
  const stripped = player
    ? q
        .replace(player.toLowerCase(), '')
        .replace(short(player).toLowerCase(), '')
        .replace(player.split(' ')[0].toLowerCase(), '')
    : q
  // Default-deny unknown entities and qualifiers so another match or player never inherits a team total.
  const vocabulary =
    'a about after all and are as at aus australia australias australian balls ball bat batsman batsmen batter batters batting best boundaries boundary bowl bowled bowler bowlers bowling by can chase chasing could crease cricket crr current currently delivery did do does economy extras fall far for four fours from get give got has have he highest hit how i in ind india indias indian innings is just know last latest lead leading leads left lost many match me most much need needed now of on or out over overs partnership please rate remaining required right rrr run runs score scored scorer scores scoring show six sixes so stand stats status strike striker summary taken taking target team tell the there they this to today took top total update was we what whats which who whos wicket wickets win won would you 6'.split(
      ' ',
    )
  vocabulary.push(
    ...sides.flatMap(names).flatMap((name) => [name, name + 's'].flatMap((s) => s.split(' '))),
    'happened',
    'overall',
    'made',
    'deliveries',
    'scorers',
    'us',
    'teams',
    'batters',
    'entire',
    'player',
    'players',
    'here',
    'game',
  )
  const checkpoint = q.match(/\b(?:after|at) (\d+|six) overs?\b/)
  if (checkpoint) vocabulary.push(checkpoint[1])
  if (stripped.split(' ').some((word) => word && !vocabulary.includes(word))) return []
  if (checkpoint) {
    if (
      player ||
      !/(?:score|total|runs|run rate|crr)/.test(q) ||
      /required|target|most|highest|top|last|rrr/.test(q)
    )
      return []
    const over = checkpoint[1] === 'six' ? 6 : Number(checkpoint[1])
    const end = active.find((x) => x.over === over && x.overEnd)
    if (!end) return []
    const { runs, wickets, runRate } = end.score
    return [
      [
        'score at over',
        teams[end.team] +
          ' were ' +
          runs +
          '/' +
          wickets +
          ' after ' +
          over +
          ' overs. Run rate ' +
          runRate +
          '.',
      ],
    ]
  }
  if (/\b(?:after|at \d+|\d+ overs?|six overs?)\b/.test(q)) return []
  if (player && !/runs|wicket|bowled|bowling|economy|score|balls|stats|sixes|fours/.test(q)) return []
  if (player) {
    const f = figures(round),
      a = f.batting.find((x) => x.name === player),
      p = f.bowling.find((x) => x.name === player)
    if (/wicket|bowl|economy/.test(q)) {
      if (p)
        add(
          'bowling',
          p.name +
            ' has ' +
            p.wickets +
            ' wickets for ' +
            p.runs +
            ' runs from ' +
            p.balls +
            ' legal balls. Economy ' +
            rate(p.runs, p.balls) +
            '.',
        )
    } else if (a)
      add(
        'player',
        a.name +
          ' scored ' +
          a.runs +
          ' off ' +
          a.balls +
          ', with ' +
          a.fours +
          ' fours and ' +
          a.sixes +
          ' sixes.',
      )
    return options
  }
  if (/top scor|most runs|highest scor|leading scor|leads? (the )?scoring|scored (the )?most/.test(q)) {
    const top = best(batting, 'runs')
    const names = batting
      .filter((x) => x.runs === top.runs)
      .map((x) => x.name)
      .join(' and ')
    add(
      'top scorer',
      names +
        ' ' +
        (names === top.name ? 'leads' : 'lead') +
        ' with ' +
        top.runs +
        ' runs' +
        (names === top.name ? ' off ' + top.balls + ' balls' : ' each') +
        '.',
    )
  } else if (/most wickets|best bowl|leading wicket/.test(q)) {
    const p = best(bowling, 'wickets')
    add(
      'bowler',
      p.wickets
        ? p.name + ' tops the wicket tally with ' + p.wickets + ' for ' + p.runs + '.'
        : 'No wickets yet.',
    )
  } else if (/last (6|six) balls/.test(q)) {
    const recent = active.slice(-6)
    if (recent.length === 6)
      add(
        'last six',
        'The last six deliveries brought ' +
          sum(recent) +
          ' runs and ' +
          recent.filter((x) => x.wicket).length +
          ' wickets.',
      )
  } else if (/last over/.test(q)) {
    const recent = active.filter((x) => x.over === b.over - Number(!b.overEnd))
    if (recent.length)
      add(
        'last over',
        'Over ' +
          recent[0].over +
          ' brought ' +
          sum(recent) +
          ' runs and ' +
          recent.filter((x) => x.wicket).length +
          ' wickets.',
      )
  } else if (/last (ball|delivery)|just happened/.test(q))
    add('last ball', b.bowler + ' to ' + b.batter + '. ' + b.commentary)
  else if (/most (sixes|fours)/.test(q)) {
    const key = q.includes('sixes') ? 'sixes' : 'fours',
      p = best(batting, key)
    add(
      'boundaries',
      p[key] ? p.name + ' leads with ' + p[key] + ' ' + key + '.' : 'No ' + key + ' yet.',
    )
  } else if (/sixes|fours|boundar/.test(q)) {
    const rows = team ? all : round
    add(
      'boundaries',
      rows.filter((x) => x.runs === 4).length +
        ' fours and ' +
        rows.filter((x) => x.runs === 6).length +
        ' sixes so far.',
    )
  } else if (/partnership|stand/.test(q))
    add('partnership', 'The current stand is ' + s.stand + ' runs off ' + s.standBalls + ' balls.')
  else if (/required|rrr|need|target|chase|remaining|to win/.test(q)) {
    if (team && team !== last.team) return []
    if (last.inningsEnd && /required|rrr/.test(q)) return []
    if (last.target)
      add(
        'chase',
        'Target ' +
          last.target +
          '. ' +
          situation(last) +
          '.' +
          (!last.inningsEnd
            ? ' Required rate ' + rate(last.target - last.score.runs, 120 - last.score.legalBalls) + '.'
            : ''),
      )
  } else if (/batting|on strike|at the crease|striker/.test(q) && !b.inningsEnd)
    add('batting', b.pair[0] + ' is on strike with ' + b.pair[1] + '.')
  else if (/bowling|bowled/.test(q)) add('bowling', b.bowler + ' bowled the latest delivery.')
  else if (
    /\b(score|runs|wickets|overs|extras|crr|run rate|summary|update|total|status)\b/.test(q) &&
    !/\b(who|why|which|when|where|highest|most|lowest|first|last|over \d+)\b/.test(q)
  ) {
    add(
      'score',
      teams[b.team] +
        ' are ' +
        s.runs +
        '/' +
        s.wickets +
        ' after ' +
        s.overs +
        ' overs. Run rate ' +
        s.runRate +
        ', extras ' +
        s.extras +
        '.',
    )
  }
  return options
}
export function abusive(text) {
  if (
    /hope you (get (hit|hurt|killed|injured)|die)|wish you were dead|i('ll| will) (hurt|shoot|stab|kill)|you (should|deserve to) die|go to hell|you suck|piece of (garbage|trash)|son of a bitch/i.test(
      text,
    )
  )
    return true
  const clean = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[0134@$!]/g, (x) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', '@': 'a', $: 's', '!': 'i' })[x])
    .replace(/(.)\1{2,}/g, '$1')
  return (
    /fuck|shit|bitch|bastard|asshole|idiot|moron|stupid|loser|dumbass|dickhead|scumbag|trash player|kill (yourself|you)|go die|hate you|retard|chuti|madarch|bhench|behench|गांड|चूतिय|भोसड़|\b(m[c]|bc|kys|ass|dick)\b/.test(
      clean,
    ) || /fuck|bitch|asshole|idiot|killyourself/.test(clean.replace(/[^a-z]/g, ''))
  )
}
