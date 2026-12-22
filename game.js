export const teams = {
  IND: 'India',
  AUS: 'Australia',
  PAK: 'Pakistan',
  NZ: 'New Zealand',
  ENG: 'England',
  SA: 'South Africa',
  SL: 'Sri Lanka',
  BAN: 'Bangladesh',
}
export const flags = {
  IND: 'in',
  AUS: 'au',
  PAK: 'pk',
  NZ: 'nz',
  ENG: 'gb-eng',
  SA: 'za',
  SL: 'lk',
  BAN: 'bd',
}
export const venues = {
  IND: 'Wankhede Stadium, Mumbai',
  AUS: 'MCG, Melbourne',
  PAK: 'Gaddafi Stadium, Lahore',
  NZ: 'Eden Park, Auckland',
  ENG: 'Lord’s, London',
  SA: 'The Wanderers, Johannesburg',
  SL: 'R. Premadasa Stadium, Colombo',
  BAN: 'Sher-e-Bangla Stadium, Dhaka',
}
export const fixtures = [
  { id: 'demo', teams: ['IND', 'AUS'] },
  { id: 'pak-nz', teams: ['PAK', 'NZ'] },
  { id: 'eng-sa', teams: ['ENG', 'SA'] },
  { id: 'sl-ban', teams: ['SL', 'BAN'] },
]
// Simulated lineups. The last five slots include the bowling rotation.
export const squad = {
  PAK: [
    'Mohammad Rizwan',
    'Saim Ayub',
    'Babar Azam',
    'Fakhar Zaman',
    'Usman Khan',
    'Iftikhar Ahmed',
    'Shadab Khan',
    'Imad Wasim',
    'Shaheen Afridi',
    'Haris Rauf',
    'Naseem Shah',
  ],
  NZ: [
    'Finn Allen',
    'Devon Conway',
    'Kane Williamson',
    'Daryl Mitchell',
    'Glenn Phillips',
    'Mark Chapman',
    'Mitchell Santner',
    'Ish Sodhi',
    'Trent Boult',
    'Lockie Ferguson',
    'Tim Southee',
  ],
  ENG: [
    'Phil Salt',
    'Jos Buttler',
    'Will Jacks',
    'Jonny Bairstow',
    'Harry Brook',
    'Liam Livingstone',
    'Moeen Ali',
    'Sam Curran',
    'Jofra Archer',
    'Adil Rashid',
    'Mark Wood',
  ],
  SA: [
    'Quinton de Kock',
    'Reeza Hendricks',
    'Aiden Markram',
    'Tristan Stubbs',
    'Heinrich Klaasen',
    'David Miller',
    'Marco Jansen',
    'Keshav Maharaj',
    'Kagiso Rabada',
    'Tabraiz Shamsi',
    'Anrich Nortje',
  ],
  SL: [
    'Pathum Nissanka',
    'Kusal Mendis',
    'Kusal Perera',
    'Charith Asalanka',
    'Kamindu Mendis',
    'Dasun Shanaka',
    'Wanindu Hasaranga',
    'Maheesh Theekshana',
    'Matheesha Pathirana',
    'Dunith Wellalage',
    'Nuwan Thushara',
  ],
  BAN: [
    'Litton Das',
    'Tanzid Hasan',
    'Najmul Hossain Shanto',
    'Towhid Hridoy',
    'Mahmudullah',
    'Jaker Ali',
    'Shakib Al Hasan',
    'Rishad Hossain',
    'Taskin Ahmed',
    'Tanzim Sakib',
    'Mustafizur Rahman',
  ],
  IND: [
    'Rohit Sharma',
    'Shubman Gill',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Kuldeep Yadav',
    'Jasprit Bumrah',
    'Arshdeep Singh',
  ],
  AUS: [
    'Travis Head',
    'David Warner',
    'Mitchell Marsh',
    'Glenn Maxwell',
    'Marcus Stoinis',
    'Tim David',
    'Matthew Wade',
    'Pat Cummins',
    'Mitchell Starc',
    'Adam Zampa',
    'Josh Hazlewood',
  ],
}
export const buckets = ['0-5', '6-10', '11+']
export const bucket = (runs) => buckets[runs <= 5 ? 0 : runs <= 10 ? 1 : 2]
export const points = (guess, actual) =>
  [10, 3, 0][Math.abs(buckets.indexOf(guess) - buckets.indexOf(actual))]
export const overs = (legal) => Math.floor(legal / 6) + '.' + (legal % 6)
export const rate = (runs, legal) => (legal ? ((runs * 6) / legal).toFixed(2) : '0.00')
export const opponent = (team, sides = fixtures[0].teams) => sides.find((code) => code !== team)
export const sum = (balls) => balls.reduce((n, b) => n + b.runs, 0)
export const short = (name) => name.split(' ').at(-1)
const sectors = [
  'straight down the ground',
  'through mid-off',
  'through cover',
  'through point',
  'past third man',
  'towards fine leg',
  'through square leg',
  'through midwicket',
  'through mid-on',
]
export function shotFor(seq, runs) {
  // Stable simulated bearing for this delivery. Zero degrees points back past the bowler.
  const angle = (seq * 137.508 + Math.sin(seq) * 23 + 360) % 360
  const distance = { 1: 0.38, 2: 0.61, 3: 0.83, 4: 0.96, 6: 1.04 }[runs]
  return { angle: Math.round(angle), distance, sector: sectors[Math.round(angle / 40) % 9] }
}
export function nextInnings(last, sides = last?.teams ?? fixtures[0].teams) {
  const second = last?.innings === 1
  return {
    round: second ? last.round : (last?.round ?? 0) + 1,
    innings: second ? 2 : 1,
    team: second ? sides[0] : sides[1],
    target: second ? last.score.runs + 1 : null,
    over: 1,
  }
}
// The first delivery, including a wide, closes the market for that over.
export function market(last) {
  if (!last || last.inningsEnd || (last.over === 20 && !last.overEnd)) return nextInnings(last)
  const { round, innings, team, target, over } = last
  return { round, innings, team, target, over: over + 1 }
}
const outcomes = [
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  4,
  4,
  4,
  4,
  6,
  6,
  'W',
  'Wd',
  'Nb',
]
const zero = { runs: 0, wickets: 0, legalBalls: 0, extras: 0, stand: 0, standBalls: 0 }
export function deliver(
  last,
  outcome = outcomes[Math.floor(Math.random() * outcomes.length)],
  time = Date.now(),
  fixture = last?.teams ? { id: last.matchId, teams: last.teams } : fixtures[0],
) {
  const start = !last || last.inningsEnd
  const { round, innings, team, target } = start ? nextInnings(last, fixture.teams) : last
  const prev = start ? zero : last.score
  const over = 1 + Math.floor(prev.legalBalls / 6)
  const bowlingTeam = opponent(team, fixture.teams)
  const bowler = squad[bowlingTeam][[8, 10, 7, 9, bowlingTeam === 'AUS' ? 4 : 6][(over - 1) % 5]]
  let [a, b] = start ? squad[team] : last.pair
  const batter = a
  const legal = outcome !== 'Wd' && outcome !== 'Nb'
  const wicket = outcome === 'W'
  const runs = legal ? (wicket ? 0 : outcome) : 1
  const legalBalls = prev.legalBalls + Number(legal)
  const wickets = prev.wickets + Number(wicket)
  const total = prev.runs + runs
  const inningsEnd = wickets === 10 || legalBalls === 120 || (target != null && total >= target)
  const overEnd = legal && legalBalls % 6 === 0
  if (wicket && wickets < 10) a = squad[team][wickets + 1]
  if (legal && runs % 2) [a, b] = [b, a]
  if (overEnd) [a, b] = [b, a]
  const score = {
    runs: total,
    wickets,
    legalBalls,
    overs: overs(legalBalls),
    runRate: rate(total, legalBalls),
    extras: prev.extras + Number(!legal),
    stand: wicket ? 0 : prev.stand + runs,
    standBalls: wicket ? 0 : prev.standBalls + Number(legal),
  }
  return {
    type: 'ball',
    matchId: fixture.id,
    teams: fixture.teams,
    seq: (last?.seq ?? 0) + 1,
    time,
    round,
    innings,
    team,
    target,
    over,
    ball: (prev.legalBalls % 6) + 1,
    legal,
    wicket,
    runs,
    outcome,
    batter,
    bowler,
    pair: [a, b],
    overEnd,
    inningsEnd,
    ...(legal && runs > 0 ? { shot: shotFor((last?.seq ?? 0) + 1, runs) } : {}),
    overRuns: (start || last.overEnd ? 0 : last.overRuns) + runs,
    score,
  }
}

export function figures(balls) {
  const batting = {},
    bowling = {}
  const add = (name) => (batting[name] ??= { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false })
  for (const ball of balls) {
    const bat = add(ball.batter)
    const bowl = (bowling[ball.bowler] ??= {
      name: ball.bowler,
      balls: 0,
      runs: 0,
      wickets: 0,
      dots: 0,
    })
    bowl.runs += ball.runs
    if (ball.legal) {
      bat.balls++
      bowl.balls++
      bat.runs += ball.runs
      if (ball.runs === 4) bat.fours++
      if (ball.runs === 6) bat.sixes++
      if (!ball.runs) bowl.dots++
      if (ball.wicket) {
        bat.out = true
        bowl.wickets++
      }
    }
    if (!ball.inningsEnd || ball.score.wickets === 10) ball.pair.forEach(add)
    else if (balls.length === 1) add(squad[ball.team][1])
  }
  return { batting: Object.values(batting), bowling: Object.values(bowling) }
}

export function situation(b) {
  const { runs, wickets, legalBalls } = b.score
  const [chasing, first] = (b.teams ?? fixtures[0].teams).map((code) => teams[code])
  if (!b.target)
    return b.inningsEnd
      ? chasing + ' need ' + (runs + 1) + ' runs to win'
      : first + ' are batting first'
  if (!b.inningsEnd)
    return chasing + ' need ' + (b.target - runs) + ' from ' + (120 - legalBalls) + ' balls'
  if (runs >= b.target) return chasing + ' won by ' + (10 - wickets) + ' wickets'
  return runs === b.target - 1 ? 'Match tied' : first + ' won by ' + (b.target - 1 - runs) + ' runs'
}
