import { TPQ, type Score } from '../core/model.ts'
import { writeMusicXml } from '../core/musicxml.ts'
import { parseNotationSystem } from '../core/notation.ts'

export function exampleStudy() {
  const bars = [
    ['[E4+G4]/q C5/8 B4/8 G4/q E4/q', 'C3/8 G3/8 C4/8 G3/8 E3/8 G3/8 C4/8 G3/8'],
    ['[D4+F4]/q B4/8 A4/8 G4/h', 'G2/8 D3/8 G3/8 D3/8 B2/8 D3/8 G3/8 D3/8'],
    ['[C4+E4]/q A4/8 B4/8 C5/q E5/q', 'A2/8 E3/8 A3/8 E3/8 C3/8 E3/8 A3/8 E3/8'],
    ['D5/q C5/q A4/h', 'F2/8 C3/8 F3/8 C3/8 A2/8 C3/8 F3/8 C3/8'],
    ['[E4+G4]/q C5/8 D5/8 E5/q G5/q', 'C3/8 G3/8 C4/8 G3/8 E3/8 G3/8 C4/8 G3/8'],
    ['F#5/8 E5/8 D5/q A4/h', 'D3/8 A3/8 D4/8 A3/8 F#3/8 A3/8 D4/8 A3/8'],
    ['B4/q D5/q G4/q F4/q', 'G2/8 D3/8 G3/8 D3/8 B2/8 D3/8 G3/8 D3/8'],
    ['[C4+E4+G4]/w', '[C3+G3]/w'],
  ]
  const { measures, events } = parseNotationSystem({
    measureCount: bars.length,
    measures: bars.map(([right, left], i) => ({ number: i + 1, staves: { 1: { 1: right }, 2: { 1: left } } })),
  })
  measures[0].dynamics = [{ offset: 0, level: 'p' }]
  measures[2].dynamics = [{ offset: 0, wedge: 'crescendo' }]
  measures[4].dynamics = [{ offset: 0, wedge: 'stop' }, { offset: 0, level: 'f' }]
  measures[6].dynamics = [{ offset: 0, wedge: 'diminuendo' }]
  measures[7].dynamics = [{ offset: 0, wedge: 'stop' }, { offset: 0, level: 'mp' }]
  const score: Score = {
    id: 'example', title: 'Morning Arpeggios', source: 'musicxml',
    ticksPerQuarter: TPQ, tempoMap: [{ tick: 0, bpm: 84 }], measures, events,
  }
  return { score, musicxml: writeMusicXml(score), origins: null }
}
