// Grabs: which hand holds which part of the board, and what a jump is called when it lands.

/**
 * hand: 0 the front one, 1 the back one. at: the place on the board, [toward the nose, up, toward the toes].
 * pitch lifts the nose, roll lifts the heel edge, back pushes the board behind the rider, over leans the chest
 * toward the nose, fold bends it over the toes, tuck is what is left between hips and board.
 */
export const GRABS = {
  indy: { name: 'Indy', key: 'KeyZ', hand: 1, at: [-0.03, 0.012, 0.13], pitch: 0.05, roll: -0.2, back: 0, over: -0.1, fold: 1.25, tuck: 0.34 },
  melon: { name: 'Melon', key: 'KeyX', hand: 0, at: [0.02, 0.012, -0.13], pitch: 0.1, roll: 0.55, back: 0.1, over: 0.3, fold: 0.6, tuck: 0.27 },
  method: { name: 'Method', key: 'KeyS', hand: 0, at: [0.1, 0.012, -0.13], pitch: 0.12, roll: 0.85, back: 0.2, over: 0.12, fold: 0.05, tuck: 0.37 },
  nose: { name: 'Nose grab', key: 'KeyC', hand: 0, at: [0.66, 0.07, 0.06], pitch: 0.5, roll: 0, back: 0, over: 0.75, fold: 0.9, tuck: 0.37 },
  tail: { name: 'Tail grab', key: 'KeyV', hand: 1, at: [-0.66, 0.07, 0.06], pitch: -0.45, roll: 0, back: 0, over: -0.75, fold: 0.9, tuck: 0.37 },
};

/** What a finger held down in the air grabs, by the way it was drawn since. */
export function grabOf(dx, dy, reach = 26) {
  if (Math.hypot(dx, dy) < reach) return 'indy';
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'melon' : 'method';
  return dy < 0 ? 'nose' : 'tail';
}

/** "Method 360", or nothing for a jump without either. */
export function trickName(halfTurns, grab) {
  return [grab ? GRABS[grab].name : '', halfTurns ? `${halfTurns * 180}` : ''].filter(Boolean).join(' ');
}

/** For keeping the best of a ride: longer holds and more turns count more. */
export const trickWorth = (halfTurns, grab, held) => halfTurns * 1.5 + (grab ? 1 + held * 2 : 0);
