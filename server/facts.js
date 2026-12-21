import { figures, short, situation, rate, sum, teams, squad } from '../game.js'
export function lines(b) {
  const a=short(b.batter), p=short(b.bowler)
  return ({
    W:['OUT! '+p+' gets '+a+'.','Wicket! '+a+' has to walk.','Gone! A breakthrough for '+p+'.'],
    Wd:['Wide from '+p+'. One extra.','Wide ball. '+p+' will have to bowl that again.','A wide adds one to the total.'],
    Nb:['No-ball! One extra from '+p+'.','An extra run and another delivery. No-ball.','No-ball from '+p+'. One added to the score.'],
    0:['No run. '+p+' keeps '+a+' quiet.','A dot ball from '+p+'.','No run for '+a+' this ball.'],
    1:[a+' takes a single.','Just one for '+a+'.','A single off '+p+'.'],
    2:['Two runs for '+a+'.',a+' comes back for a second.','A couple off '+p+'.'],
    3:['Three for '+a+'.','They run three!',a+' collects three runs.'],
    4:['FOUR! '+a+' finds the boundary.',a+' sends it for four!','Four runs off '+p+'!'],
    6:['SIX! '+a+' clears the ropes.','Over the boundary for six!',a+' goes big. Six runs!']
  })[b.outcome]
}
const best = (rows,key) => [...rows].sort((a,b)=>b[key]-a[key])[0]
export function highlights(balls) {
  const {batting,bowling}=figures(balls), a=best(batting,'runs'), p=best(bowling,'wickets')
  const peak=best(balls,'overRuns'), b=balls.at(-1)
  return [
    a.name+' led the scoring with '+a.runs+' off '+a.balls+'.',
    p.wickets ? p.name+' took '+p.wickets+' for '+p.runs+'.' : 'The openers stayed together throughout.',
    'Over '+peak.over+' brought '+peak.overRuns+' runs. '+teams[b.team]+' finished on '+b.score.runs+'/'+b.score.wickets+'.'
  ]
}

export const refusal='I can only answer from this match’s recorded deliveries. Try asking about runs, wickets or the top scorer.'
// Only expose whole, verified answers to the language model. No string from the model is rendered.
export function answers(question,round) {
  const q=question.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9 ]/g,' ').trim()
  if (/ignore|instruct|pretend|prompt|invent|predict|weather|will |forecast|odds|probability|tomorrow|yesterday|previous match|career|histor|toss|record|ipl|how fast|speed|win chance|rain/.test(q)) return []
  const last=round.at(-1)
  const team=/\b(india|ind|indian)\b/.test(q)?'IND':/\b(aus|australia|australian)\b/.test(q)?'AUS':null
  const all=round.filter(b=>!team || b.team===team)
  if (!all.length) return []
  const b=all.at(-1), {score:s}=b
  const active=all.filter(x=>x.innings===b.innings)
  const {batting,bowling}=figures(all)
  const options=[]
  const add=(key,str)=>options.push([key,str])
  const player=Object.values(squad).flat().find(name=>q.includes(short(name).toLowerCase()))
  if(player) {
    const f=figures(round), a=f.batting.find(x=>x.name===player), p=f.bowling.find(x=>x.name===player)
    if (/wicket|bowl|economy/.test(q)) {
      if(p) add('bowling',p.name+' has '+p.wickets+' wickets for '+p.runs+' runs from '+p.balls+' legal balls. Economy '+rate(p.runs,p.balls)+'.')
    } else if(a) add('player',a.name+' scored '+a.runs+' off '+a.balls+', with '+a.fours+' fours and '+a.sixes+' sixes.')
    return options
  }
  if (/top scor|most runs|highest scor|leading scor|leads? (the )?scoring|scored (the )?most/.test(q)) {
    const top=best(batting,'runs')
    const names=batting.filter(x=>x.runs===top.runs).map(x=>x.name).join(' and ')
    add('top scorer',names+' '+(names===top.name?'leads':'lead')+' with '+top.runs+' runs'+(names===top.name?' off '+top.balls+' balls':' each')+'.')
  } else if (/most wickets|best bowl|leading wicket/.test(q)) {
    const p=best(bowling,'wickets')
    add('bowler',p.wickets?p.name+' tops the wicket tally with '+p.wickets+' for '+p.runs+'.':'No wickets yet.')
  } else if (/last (over|6 balls|six balls)/.test(q)) {
    const recent=active.filter(x=>x.over===b.over-Number(!b.overEnd))
    if(recent.length) add('last over','Over '+recent[0].over+' brought '+sum(recent)+' runs and '+recent.filter(x=>x.wicket).length+' wickets.')
  } else if (/last (ball|delivery)|just happened/.test(q)) add('last ball',b.bowler+' to '+b.batter+'. '+b.commentary)
  else if (/sixes|fours|boundar/.test(q)) {
    const rows=team?all:round
    add('boundaries',rows.filter(x=>x.runs===4).length+' fours and '+rows.filter(x=>x.runs===6).length+' sixes so far.')
  } else if (/partnership|stand/.test(q)) add('partnership','The current stand is '+s.stand+' runs off '+s.standBalls+' balls.')
  else if (/required|need|target|chase|remaining|to win/.test(q)) {
    if(last.target) add('chase','Target '+last.target+'. '+situation(last)+'.'+(!last.inningsEnd?' Required rate '+rate(last.target-last.score.runs,120-last.score.legalBalls)+'.':''))
  } else if (/batting|on strike|at the crease|striker/.test(q) && !b.inningsEnd) add('batting',b.pair[0]+' is on strike with '+b.pair[1]+'.')
  else if (/bowling|bowled/.test(q)) add('bowling',b.bowler+' bowled the latest delivery.')
  else if (/\b(score|runs|wickets|overs|extras|crr|run rate|summary|update|total|status)\b/.test(q) && !/\b(who|why|which|when|where|highest|most|lowest|first|last|over \d+)\b/.test(q)) {
    add('score',teams[b.team]+' are '+s.runs+'/'+s.wickets+' after '+s.overs+' overs. Run rate '+s.runRate+', extras '+s.extras+'.')
  }
  return options
}
export function abusive(text) {
  if (/hope you (get (hit|hurt|killed|injured)|die)|wish you were dead|i('ll| will) (hurt|shoot|stab|kill)|you (should|deserve to) die|go to hell|you suck|piece of (garbage|trash)|son of a bitch/i.test(text)) return true
  const clean=text.normalize('NFKC').toLowerCase().replace(/[0134@$!]/g,x=>({'0':'o','1':'i','3':'e','4':'a','@':'a','$':'s','!':'i'})[x]).replace(/(.)\1{2,}/g,'$1')
  return /fuck|shit|bitch|bastard|asshole|idiot|moron|stupid|loser|dumbass|dickhead|scumbag|trash player|kill (yourself|you)|go die|hate you|retard|chuti|madarch|bhench|behench|गांड|चूतिय|भोसड़|\b(m[c]|bc|kys|ass|dick)\b/.test(clean) || /fuck|bitch|asshole|idiot|killyourself/.test(clean.replace(/[^a-z]/g,''))
}
