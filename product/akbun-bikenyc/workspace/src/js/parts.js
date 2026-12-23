// The catalogue: every part by the name it has in design/parts.jsonl, built alone and standing at the origin.
import { Builder } from './mesh.js';
import { translate, rng } from './math.js';
import { car, bus, person, tree, bikeFrame, bikeFront, bikeWheel, cranks, hands, rider, BIKE } from './models.js';
import * as D from './detail.js';
import { rgb } from './plan.js';
import { KERB } from './world.js';

/** Every builder takes a seed. Builds along a wall ten metres long that faces -z. s = 5 is its middle, o metres out from it. */
const along = (f, y = 0) => (seed = 7) => {
  const b = new Builder(4000), bars = new Builder(2000), F = D.wallFrame(b, { x: -5, z: 0 }, { x: 5, z: 0 });
  f(b, F, bars, rng(seed)); return D.merge([[b, translate(0, -y, 0)], [bars, translate(0, -y, 0)]]);
};
const alone = (f, y = 0) => along((b, F, bars, r) => f(b, bars, r), y);
const bike = () => D.merge([bikeFrame('d6d9dc'), bikeFront('d6d9dc'), [bikeWheel(), translate(...BIKE.FRONT_AXLE)], [bikeWheel(), translate(...BIKE.REAR_AXLE)], [cranks(), translate(...BIKE.CRANK)]]);

export const PARTS = {
  'car-sedan': () => car('sedan'), 'car-suv': () => car('suv'), 'car-van': () => car('van'), 'car-pickup': () => car('pickup'), bus: () => bus(),
  'person-coat': () => person(0), 'person-pack': () => person(1), 'person-long-coat': () => person(2),
  bike, hands: () => hands(), rider: () => rider(), tree: () => tree(1, 0),
  stoop: along((b, F, bars, r) => D.stoop(b, bars, F, 5, r, rgb('8a6a58'), '121315'), KERB),
  'shop-front': along((b, F, bars, r) => D.shopFront(b, F, 3, r, []), KERB),
  entrance: along((b, F, bars, r) => D.entrance(b, F, 5, r), KERB),
  'sidewalk-shed': along((b, F, bars, r) => D.shed(b, F, r), KERB),
  'lamp-post': alone((b) => D.lampPost(b, 0, 0, 0, -1, []), KERB),
  'wire-pole': alone((b) => D.pole(b, [0, 0, 0, 1, 0]), KERB),
  'traffic-light': alone((b) => D.lightHead(b, 0, 0, 0, 0, -1, 0)),
  'warning-sign': along((b, F) => D.diamond(b, F, 5, 1)),
  'one-way-sign': alone((b) => D.oneWay(b, 0, 0, 1, 0)),
  'litter-bin': alone((b, bars, r) => D.bin(b, bars, [0, 0, 0], r)),
  'rubbish-bags': along((b, F, bars, r) => D.bags(b, F, 5, r), KERB),
  'cardboard': along((b, F, bars, r) => D.boxes(b, F, 5, r), KERB),
  'work-barrel': alone((b) => D.barrel(b, 0, 0)), 'work-cone': alone((b) => D.cone(b, 0, 0)), 'work-barrier': along((b, F) => D.barrier(b, F, 5, 1)),
  'food-cart': along((b, F, bars, r) => D.foodCart(b, F, 5, r), KERB),
  'subway-stairs': along((b, F) => D.subway(b, F, 5, '1'), KERB),
  'fire-hydrant': alone((b, bars, r) => D.hydrant(b, bars, [0, 0, 0], r, 0, -1)), 'news-box': alone((b, bars, r) => D.newsBox(b, bars, [0, 0, 0], r, 0, -1)),
  'parking-meter': along((b, F) => D.parkingMeter(b, F, 5), KERB), mailbox: along((b, F) => D.mailbox(b, F, 5), KERB), bollard: alone((b) => D.bollard(b, [0, 0, 0])),
  'kerb-sign': along((b, F) => D.kerbSign(b, F, 5), KERB), 'steam-stack': alone((b) => D.steamStack(b, [0, 0, 0])),
  flag: along((b, F) => D.flag(b, F, 5, 0)),
};
