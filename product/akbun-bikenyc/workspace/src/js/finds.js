// Small things to notice. A find is a place to pass or a thing to do.
import { LANDMARKS, PARKS, hood } from './city.js';

const spot = (name) => { const [x, v] = (LANDMARKS.find((l) => l.name === name) || PARKS.find((p) => p.name === name)).at; return [x, -v]; }; // the lists count uptown as positive
const place = (id, title, line, hint, name, r) => ({ id, title, line, hint, at: typeof name === 'string' ? spot(name) : name, r });
const deed = (id, title, line, hint, when) => ({ id, title, line, hint, when });

export const FINDS = [
  place('empire', 'Empire State Building', 'The setbacks were a zoning rule before they were a style.', 'It is hard to miss from Fifth Avenue in the 30s.', 'Empire State Building', 125),
  place('chrysler', 'Chrysler Building', 'Steel arches at the top, brick nearly all the way there.', 'Look for a pointed crown east of Grand Central.', 'Chrysler Building', 110),
  place('terminal', 'Grand Central Terminal', 'Terminal, not station: the tracks end here.', 'Park Avenue has to go round something at 42nd Street.', 'Grand Central Terminal', 115),
  place('wtc', 'One World Trade Center', 'A square at the street, a square at the top, turned by an eighth.', 'The tallest thing downtown.', 'One World Trade Center', 150),
  place('woolworth', 'Woolworth Building', 'It held the height record for seventeen years.', 'A pale tower beside City Hall Park.', 'Woolworth Building', 90),
  place('municipal', 'Municipal Building', 'A small round temple stands on top of forty floors of paperwork.', 'Where the Brooklyn Bridge comes down.', 'Municipal Building', 100),
  place('garden', 'Madison Square Garden', 'Neither on Madison nor square.', 'A drum above the trains at 33rd Street.', 'Madison Square Garden', 130),
  place('guggenheim', 'Guggenheim Museum', 'One ramp, wound up like a spring.', 'Something round on upper Fifth Avenue.', 'Guggenheim Museum', 75),
  place('met', 'Metropolitan Museum of Art', 'Four city blocks of front door.', 'Follow the park side of Fifth Avenue into the 80s.', 'Metropolitan Museum of Art', 175),
  place('un', 'United Nations', 'The thin side faces the city.', 'As far east as 42nd Street goes.', 'United Nations', 170),
  place('rock', '30 Rockefeller Plaza', 'A slab as thin as a book on its end.', 'Between Fifth and Sixth, around 49th.', '30 Rockefeller Plaza', 105),
  place('pencil', '432 Park Avenue', 'Square windows, square floors, and a very long way up.', 'The plainest of the thin towers.', '432 Park Avenue', 90),
  place('washington', 'Washington Square Park', 'The arch marks the start of Fifth Avenue.', 'Ride Fifth Avenue until it runs out.', 'Washington Square Park', 130),
  place('union', 'Union Square', 'Broadway and Fourth Avenue meet here, which is the union.', '14th Street, in the middle.', 'Union Square', 120),
  place('bryant', 'Bryant Park', 'A lawn with a library underneath it.', 'Behind the library, at 41st Street.', 'Bryant Park', 100),
  place('tompkins', 'Tompkins Square Park', 'Old elms, a dog run, and chess that never ends.', 'Deep in the East Village.', 'Tompkins Square Park', 130),
  place('scramble', 'Times Square', 'Bright enough to read by at midnight.', 'Seventh Avenue and Broadway cross here.', [-560, -81 * 45.5], 90),
  place('uptown', 'The top of the island', 'Past 200th Street the grid finally gives up.', 'Keep going uptown.', [-1100, -81 * 204], 420),
  deed('water', 'Halfway across', 'The wind is stronger out here, and it smells of the harbour.', 'Ride up onto a bridge.', (s) => s.ride.deck && Math.abs(s.t - 0.5) < 0.2),
  deed('mile', 'First mile', 'About twenty blocks. People here count in blocks.', 'Just ride.', (s) => s.miles >= 1),
  deed('five', 'Five miles', 'Nearly half the length of Manhattan.', 'Ride some more.', (s) => s.miles >= 5),
  deed('wheelie', 'Front wheel optional', 'The basket was not designed for this.', 'Keep one wheel up for four seconds.', (s) => s.wheelie > 4),
  deed('hands', 'Look, no hands', 'Everyone on the pavement pretended not to notice.', 'Let go for six seconds while moving.', (s) => s.hands > 6),
  deed('fast', 'Downhill, probably', 'Twenty-four miles an hour on a bike with a basket.', 'Stand on the pedals and stay there.', (s) => s.ride.v * 2.237 > 24),
  deed('red', 'The full red', 'Thirty seconds is longer than it looks.', 'Stop at a red light and wait for the green.', (s) => s.waited),
  deed('greens', 'Green wave', 'Five in a row. The lights on the avenues are timed for this.', 'Pass five green lights without stopping.', (s) => s.greens >= 5),
  deed('night', 'City that never sleeps', 'More lit windows than stars.', 'Ride after dark.', (s) => s.night > 0.9 && s.ride.v > 2),
  deed('dock', 'Another silver bike', 'Exactly like the last one, but the seat is wrong.', 'Find a rack and change bikes.', (s) => s.docked),
  deed('hop', 'Kerb service', 'The kerb is fifteen centimetres. The bike is thirty kilos.', 'Hop.', (s) => s.hopped),
  deed('hoods', 'Ten neighbourhoods', 'Ask ten people where each one ends and get ten maps.', 'Cross a few boundaries.', (s) => s.hoods >= 10),
];
for (const f of FINDS) f.hood = f.at ? hood(...f.at) : 'Anywhere';

/** Finds that come true now and were not found before. */
export function look(state, found) {
  const { x, z } = state.ride;
  return FINDS.filter((f) => !found.has(f.id) && (f.at ? Math.hypot(x - f.at[0], z - f.at[1]) < f.r : f.when(state)));
}
export const deckShare = (r) => (r.deck ? r.along(r.deck, r.x, r.z).t : 0);
