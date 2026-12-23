// Manhattan written down by hand: shoreline, streets, neighbourhoods, landmarks.
// Units are metres on axes turned to the street grid. u runs crosstown to the east
// with Fifth Avenue at 0; v runs uptown with Houston Street at 0.
// World space is x = u, z = -v.

export const BLOCK = 81;
export const S = (street) => street * BLOCK;
const TILT = (28.6 * Math.PI) / 180;
export const NORTH = -TILT; // heading of true north, where 0 is uptown

export function fromLatLon(lat, lon) {
  const n = (lat - 40.7312) * 111200, e = (lon + 73.997) * 84250;
  return [e * Math.cos(TILT) - n * Math.sin(TILT), e * Math.sin(TILT) + n * Math.cos(TILT) + 572];
}
const LL = (...flat) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(fromLatLon(flat[i], flat[i + 1]));
  return out;
};

// Clockwise from the Battery: up the Hudson, round Inwood, down the East River.
export const SHORE = LL(
  40.7007, -74.0145, 40.7045, -74.0185, 40.7120, -74.0178, 40.7178, -74.0158, 40.7258, -74.0117,
  40.7333, -74.0106, 40.7395, -74.0100, 40.7480, -74.0085, 40.7570, -74.0050, 40.7625, -74.0010,
  40.7715, -73.9945, 40.7805, -73.9880, 40.7965, -73.9765, 40.8185, -73.9605, 40.8300, -73.9520,
  40.8365, -73.9490, 40.8500, -73.9465, 40.8690, -73.9330, 40.8775, -73.9270, 40.8735, -73.9110,
  40.8635, -73.9150, 40.8430, -73.9300, 40.8305, -73.9345, 40.8195, -73.9335, 40.8110, -73.9335,
  40.8030, -73.9285, 40.7945, -73.9295, 40.7885, -73.9365, 40.7825, -73.9430, 40.7755, -73.9425,
  40.7690, -73.9480, 40.7600, -73.9560, 40.7520, -73.9635, 40.7475, -73.9680, 40.7430, -73.9710,
  40.7355, -73.9745, 40.7275, -73.9715, 40.7195, -73.9735, 40.7110, -73.9775, 40.7095, -73.9905,
  40.7075, -73.9990, 40.7035, -74.0065, 40.7010, -74.0125);

const ord = (n) => {
  const t = n % 100;
  return `${n}${t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
};

const roads = [];
function road(name, kind, pts, { w, dir = 0, short } = {}) {
  const width = w || { street: 10, wide: 17, avenue: 20, narrow: 8 }[kind];
  roads.push({
    name, short: short || shorten(name), kind, w: width, dir,
    sw: kind === 'avenue' || kind === 'wide' ? 5.4 : kind === 'narrow' ? 3 : 4,
    pts,
  });
}
function shorten(name) {
  return name.replace(/^West /, 'W ').replace(/^East /, 'E ').replace(/(\d+)(st|nd|rd|th)/, '$1')
    .replace(' Street', ' St').replace(' Avenue', ' Ave').replace(' Place', ' Pl').replace(' Square', ' Sq')
    .replace('Boulevard', 'Blvd').replace(' Drive', ' Dr').replace(' Lane', ' La')
    .replace('First', '1').replace('Second', '2').replace('Third', '3').replace('Fourth', '4').replace('Fifth', '5')
    .replace('Sixth', '6').replace('Seventh', '7').replace('Eighth', '8').replace('Ninth', '9').replace('Tenth', '10')
    .replace('Eleventh', '11').replace('Twelfth', '12');
}

// Numbered streets, with the gaps where a park or a big building interrupts them.
const FAR = 3200;
const GAPS = {
  8: [[1290, 1500]], 9: [[1290, 1500]], 15: [[215, 312], [1085, 1700]], 16: [[215, 312], [1085, 1700]],
  17: [[1085, 1700]], 18: [[1085, 1700]], 19: [[1085, 1700]], 24: [[0, 155]], 25: [[0, 155]],
  31: [[-1685, -1135]], 32: [[-1685, -1135], [-860, -586]], 41: [[-311, 0]], 43: [[155, 470], [1085, FAR]],
  44: [[155, 470], [1085, FAR]], 45: [[1085, FAR]], 46: [[1085, FAR]], 47: [[1085, FAR]],
  63: [[-1410, -1135]], 64: [[-1410, -1135]],
  115: [[-1700, -1410]], 117: [[-1700, -1410]], 118: [[-1700, -1410]], 119: [[-1700, -1410]],
};
const WIDE = new Set([14, 23, 34, 42, 57, 72, 79, 86, 96, 106, 110, 116, 125, 135, 145, 155, 181, 207]);
for (let n = 1; n <= 214; n++) {
  let from = -FAR, to = FAR;
  if (n < 14) { from = n < 8 ? 575 : n === 8 ? -330 : n < 12 ? -330 : -700; }
  if (n === 1) to = 1150;
  if (n === 2) to = 1620;
  if (n === 4) from = -140;
  const cuts = [...(GAPS[n] || [])];
  if (n > 59 && n < 110) cuts.push([-860, 0]);
  cuts.sort((a, b) => a[0] - b[0]);
  const parts = [];
  for (const [a, b] of cuts) { parts.push([from, a]); from = b; }
  parts.push([from, to]);
  for (const [a, b] of parts) {
    if (b - a < 60) continue;
    const halves = n >= 8 && n <= 142 ? [['West', a, Math.min(b, 0)], ['East', Math.max(a, 0), b]] : [[n > 142 ? 'West' : 'East', a, b]];
    for (const [side, lo, hi] of halves) {
      if (hi - lo < 20) continue;
      let name = `${side} ${ord(n)} Street`;
      if (n === 8 && side === 'East' && lo < 1200) name = 'St Marks Place';
      if (n === 59 && lo < 0 && hi > -870) name = 'West 59th Street';
      if (n === 110 && side === 'West') name = 'Central Park North';
      road(name, WIDE.has(n) ? 'wide' : 'street', [[lo, S(n)], [hi, S(n)]], { dir: WIDE.has(n) ? 0 : n % 2 ? -1 : 1 });
    }
  }
}

const ave = (name, u, a, b, dir, extra) => road(name, 'avenue', [[u, S(a)], [u, S(b)]], { dir, ...extra });
ave('First Avenue', 1085, 0.4, 128, 1);
ave('Second Avenue', 856, 0.4, 130, -1);
ave('Lexington Avenue', 470, 21, 132, -1, { w: 16 });
ave('Park Avenue South', 312, 17, 32, 0);
ave('Park Avenue', 312, 32, 40, 0, { w: 26 });
ave('Park Avenue', 312, 46, 133, 0, { w: 30 });
ave('Madison Avenue', 155, 23, 139, 1, { w: 16 });
ave('Fifth Avenue', 0, 7.5, 143, -1);
ave('Lenox Avenue', -311, 110, 148, 0);
ave('Seventh Avenue', -586, 14, 59, -1);
ave('Adam Clayton Powell Jr. Boulevard', -586, 110, 155, 0, { short: 'A C Powell Blvd' });
ave('Eighth Avenue', -860, 14, 59, 1);
ave('Central Park West', -860, 59, 110, 0);
ave('Frederick Douglass Boulevard', -860, 110, 155, 0, { short: 'F Douglass Blvd' });
ave('Ninth Avenue', -1135, 14, 59, -1);
ave('Columbus Avenue', -1135, 59, 110, -1);
ave('Morningside Avenue', -1120, 110, 126, 0, { w: 14 });
ave('Tenth Avenue', -1410, 14.6, 59, 1);
ave('Amsterdam Avenue', -1410, 59, 191, 1);
ave('Eleventh Avenue', -1685, 21, 59, 0);
ave('West End Avenue', -1685, 59, 107, 0);
ave('York Avenue', 1290, 53, 92, 0);
ave('East End Avenue', 1480, 79, 90, 0, { w: 14 });
ave('Avenue A', 1290, 1, 14, 0, { w: 16 });
ave('Avenue B', 1500, 1, 14, 0, { w: 13 });
ave('Avenue C', 1700, 1, 20, 0, { w: 16 });
ave('Avenue D', 1890, 1, 13, 0, { w: 16 });
ave('Fort Washington Avenue', -1810, 159, 191, 0, { w: 14 });
ave('Haven Avenue', -2030, 168, 183, 0, { w: 10 });
ave('Convent Avenue', -1230, 127, 153, 0, { w: 11 });
road('Riverside Drive', 'avenue', [[-1840, S(72)], [-1860, S(110)], [-1830, S(125)], [-1700, S(145)], [-1700, S(158)]], { w: 14 });
road('St Nicholas Avenue', 'avenue', [[-311, S(110)], [-860, S(124)], [-1010, S(145)], [-1290, S(160)], [-1590, S(168)]], { w: 16 });
road('Broadway', 'avenue', [
  [169, -2692], [151, -2310], [166, -1845], [225, -1458], [311, -790], [303, 15], [388, 846], [270, S(14)], [215, S(17)],
  [0, S(23)], [-311, S(34)], [-586, S(45)], [-860, S(59)], [-1135, S(66)], [-1410, S(72)], [-1500, S(79)], [-1600, S(104)],
  [-1640, S(110)], [-1700, S(125)], [-1520, S(140)], [-1590, S(168)], [-1700, S(190)], [-1481, S(214)]], { w: 18, dir: 0 });

// Below 14th Street the names take over from the numbers.
road('Bowery', 'avenue', [[878, -1127], [883, -872], [814, -657], [685, 72], [583, 611]], { w: 18 });
road('Third Avenue', 'avenue', [[583, 611], [592, 806], [640, S(14)], [640, S(130)]], { dir: 1 });
road('Fourth Avenue', 'avenue', [[583, 611], [420, 790], [330, S(14)], [312, S(17)]], { w: 16 });
road('Lafayette Street', 'avenue', [[430, -1150], [455, -790], [455, 15], [480, 500], [470, 760]], { w: 14, dir: -1 });
road('Sixth Avenue', 'avenue', [[100, -1150], [-60, -689], [-270, 46], [-305, S(8)], [-311, S(14)], [-311, S(59)]], { dir: 1 });
road('Varick Street', 'avenue', [[-20, -1090], [-218, -611], [-467, -50], [-552, 423], [-586, S(11.5)], [-586, S(14)]], { w: 16, dir: -1 });
road('Hudson Street', 'avenue', [[-104, -1458], [-351, -721], [-610, -102], [-939, 832], [-1135, S(14)]], { w: 15, dir: 1 });
road('Eighth Avenue', 'avenue', [[-939, 832], [-880, S(12.4)], [-860, S(14)]], { w: 16, dir: 1 });
road('Greenwich Avenue', 'street', [[-290, 640], [-860, S(13.2)]], { w: 12 });
road('Greenwich Street', 'street', [[-60, -2400], [-190, -1700], [-300, -1250], [-560, -720], [-732, -233], [-1221, 983], [-1290, S(14)]]);
road('Washington Street', 'street', [[-700, -600], [-947, 284], [-1330, 1070], [-1345, S(14)]], { dir: -1 });
road('West Street', 'avenue', [[-12, -2753], [-325, -1911], [-471, -1293], [-745, -560]], { w: 26 });
road('West 4th Street', 'street', [[-125, 340], [-311, 350], [-554, 586], [-925, 1030]], { dir: 1 });
road('Bleecker Street', 'street', [[690, 110], [303, 130], [-290, 330], [-552, 423], [-945, 850]], { dir: -1 });
road('MacDougal Street', 'street', [[-235, -200], [-125, 330], [-125, S(8)]], { dir: -1 });
road('Sullivan Street', 'street', [[-165, -400], [-150, 345]], { dir: -1 });
road('Thompson Street', 'street', [[-85, -560], [-60, 345]], { dir: 1 });
road('West Broadway', 'street', [[-30, -1640], [-20, -1100], [0, -760], [-5, 20], [20, 345]], { w: 12 });
road('Wooster Street', 'street', [[85, -800], [85, 15]], { w: 8.5, dir: 1 });
road('Greene Street', 'street', [[160, -810], [160, 15]], { w: 8.5, dir: -1 });
road('Mercer Street', 'street', [[235, -800], [232, 600]], { w: 8.5, dir: -1 });
road('Crosby Street', 'narrow', [[385, -700], [378, 125]]);
road('Mulberry Street', 'street', [[640, -1150], [600, -790], [520, 25], [520, 125]], { dir: -1, w: 8.5 });
road('Mott Street', 'street', [[720, -1110], [715, -790], [575, 45], [570, 120]], { dir: -1, w: 8.5 });
road('Elizabeth Street', 'street', [[790, -965], [775, -790], [630, 60], [625, 115]], { dir: 1, w: 8.5 });
road('Baxter Street', 'narrow', [[560, -1160], [545, -630]]);
road('Centre Street', 'avenue', [[360, -1580], [420, -1150], [470, -869], [520, -500]], { w: 13 });
road('University Place', 'street', [[150, 324], [150, S(14)]], { w: 12 });
road('Waverly Place', 'street', [[-311, 607], [-125, 607], [360, 607]]);
road('West 3rd Street', 'street', [[-300, 225], [310, 225]], { dir: 1 });
road('Astor Place', 'street', [[360, 690], [600, 690]], { w: 12 });
road('Bond Street', 'street', [[304, 60], [690, 60]]);

road('Christopher Street', 'street', [[-1085, 320], [-690, 470], [-300, 640]], { dir: -1 });
road('West 10th Street', 'street', [[-1100, 400], [-700, 545], [-311, 800]], { dir: 1 });
road('Charles Street', 'street', [[-1130, 480], [-705, 625], [-440, 790]], { dir: -1 });
road('Perry Street', 'street', [[-1160, 560], [-715, 700], [-500, 850]], { dir: -1 });
road('West 11th Street', 'street', [[-1190, 640], [-760, 770], [-560, 900], [-311, 890]], { dir: 1 });
road('Bank Street', 'street', [[-1230, 725], [-800, 840], [-640, 965]], { dir: -1 });
road('West 12th Street', 'street', [[-1270, 805], [-900, 890], [-700, 990]], { dir: 1 });
road('Jane Street', 'street', [[-1310, 890], [-920, 960], [-760, 1050]], { dir: -1 });
road('Horatio Street', 'street', [[-1330, 960], [-890, 1030]], { dir: 1 });
road('Gansevoort Street', 'wide', [[-1360, 1040], [-1060, 1035], [-880, 1110]], { w: 13 });

road('Houston Street', 'wide', [[-930, -179], [-467, -50], [-270, 46], [303, 15], [690, 72], [1085, 130], [1503, 190], [2330, 338]], { w: 22 });
road('Prince Street', 'street', [[-240, -160], [320, -170], [745, -185]], { dir: 1, w: 8.5 });
road('Spring Street', 'street', [[-900, -340], [-200, -330], [320, -337], [765, -342]], { dir: -1, w: 9 });
road('Charlton Street', 'street', [[-800, -260], [-330, -190]]);
road('Broome Street', 'street', [[-300, -480], [300, -500], [835, -560], [1290, -480], [1740, -400]], { dir: -1 });
road('Grand Street', 'street', [[-130, -620], [305, -650], [814, -657], [1290, -590], [2330, -479]], { w: 12 });
road('Canal Street', 'wide', [[-760, -560], [-340, -600], [-60, -689], [311, -790], [883, -872], [1370, -796]]);
road('Hester Street', 'street', [[470, -740], [860, -760], [1290, -690]]);
road('Bayard Street', 'narrow', [[555, -965], [885, -965]]);
road('Delancey Street', 'wide', [[745, -300], [1290, -240], [1720, -190], [2420, -100]], { w: 28 });
road('Rivington Street', 'street', [[720, -170], [1720, -60]], { dir: 1 });
road('Stanton Street', 'street', [[700, -40], [1720, 80]], { dir: -1 });
road('Chrystie Street', 'street', [[856, 110], [950, -870]], { w: 12 });
road('Forsyth Street', 'street', [[930, 120], [1020, -860]]);
road('Allen Street', 'avenue', [[1085, 130], [1130, -800], [1250, -1400]], { w: 24 });
road('Orchard Street', 'street', [[1155, 140], [1205, -820]], { w: 8.5 });
road('Ludlow Street', 'street', [[1220, 150], [1250, -810]], { w: 8.5 });
road('Essex Street', 'avenue', [[1290, 90], [1300, -800], [1420, -1330]], { w: 15 });
road('Norfolk Street', 'street', [[1375, 175], [1375, -580]]);
road('Suffolk Street', 'street', [[1440, 180], [1440, -580]]);
road('Clinton Street', 'street', [[1500, 90], [1515, -580], [1690, -1200]]);
road('Pitt Street', 'street', [[1700, 90], [1720, -560]], { w: 12 });
road('Columbia Street', 'street', [[1890, 90], [1900, -530]], { w: 12 });
road('East Broadway', 'street', [[878, -1127], [1290, -960], [1900, -540]], { w: 13 });
road('Madison Street', 'street', [[840, -1400], [1420, -1120], [1950, -520]]);
road('Catherine Street', 'street', [[878, -1127], [1190, -1700]]);

for (const [name, v, a, b, w] of [
  ['White Street', -900, -20, 470], ['Franklin Street', -985, -420, 440], ['Leonard Street', -1065, -300, 440],
  ['Worth Street', -1150, -230, 860, 13], ['Duane Street', -1290, -480, 420], ['Reade Street', -1370, -470, 400],
  ['Chambers Street', -1458, -900, 390, 14], ['Warren Street', -1545, -900, 215], ['Murray Street', -1640, -900, 200],
  ['Barclay Street', -1745, -390, 185], ['Vesey Street', -1845, -900, 170]]) {
  road(name, w ? 'wide' : 'street', [[a, v], [b, v]], { w });
}
for (const [name, v, a, b] of [['Laight Street', -800, -640, -70], ['Beach Street', -880, -640, -130], ['North Moore Street', -945, -600, -60],
  ['Harrison Street', -1150, -540, -240], ['Spruce Street', -1720, 330, 700], ['Beekman Street', -1800, 200, 730]]) road(name, 'street', [[a, v], [b, v]]);
road('Gold Street', 'street', [[560, -1470], [560, -1960]]);
road('Morton Street', 'street', [[-1100, 130], [-520, 210]], { dir: 1 });
road('Barrow Street', 'street', [[-1100, 215], [-560, 320]], { dir: -1 });
road('Leroy Street', 'street', [[-1050, 50], [-500, 110]], { dir: -1 });
road('Clarkson Street', 'street', [[-1050, -50], [-480, 10]], { dir: 1 });
road('King Street', 'street', [[-460, -110], [-250, -85]]);
road('Attorney Street', 'street', [[1600, 180], [1610, -560]]);
road('Eldridge Street', 'street', [[1008, 125], [1075, -860]], { w: 8.5 });
road('Church Street', 'avenue', [[60, -2100], [80, -1458], [100, -1150]], { w: 13, dir: 1 });
road('Fulton Street', 'street', [[60, -1945], [170, -1945], [520, -1960], [940, -2130]]);
road('Liberty Street', 'street', [[-900, -2100], [165, -2085], [470, -2160]]);
road('Maiden Lane', 'street', [[160, -2030], [450, -2080], [880, -2330]], { w: 8 });
road('Wall Street', 'street', [[100, -2310], [151, -2310], [800, -2505]], { w: 8 });
road('Rector Street', 'street', [[-700, -2400], [155, -2400]]);
road('Beaver Street', 'street', [[165, -2590], [480, -2500], [520, -2400]], { w: 8 });
road('Battery Place', 'wide', [[-600, -2715], [200, -2715]], { w: 15 });
road('South End Avenue', 'street', [[-300, -2715], [-430, -2085], [-520, -1845]], { w: 12 });
road('River Terrace', 'street', [[-545, -1845], [-600, -1458]]);
road('Whitehall Street', 'wide', [[169, -2692], [330, -2980]], { w: 14 });
road('Broad Street', 'street', [[270, -2340], [360, -2980]], { w: 12 });
road('William Street', 'street', [[400, -1900], [420, -2440], [365, -2560]], { w: 8 });
road('Nassau Street', 'street', [[300, -1720], [285, -2360]], { w: 8 });
road('Pearl Street', 'street', [[330, -2700], [560, -2380], [760, -1900], [600, -1430], [440, -1290]], { w: 10 });
road('Water Street', 'street', [[330, -2800], [660, -2450], [890, -2010], [1010, -1700]], { w: 14 });
road('Park Row', 'wide', [[166, -1845], [360, -1600], [600, -1430], [878, -1127]], { w: 14 });

export const ROADS = roads.map((r) => ({ ...r, pts: r.pts.map(([u, v]) => [u, -v]) }));

// ---------------------------------------------------------------- neighbourhoods

/** Neighbourhood at a point, from the same boundaries people argue about. */
export function hood(x, z) {
  const u = x, v = -z, st = v / BLOCK;
  if (st >= 193) return 'Inwood';
  if (st >= 155) return 'Washington Heights';
  if (st >= 135 && u < -1050) return 'Hamilton Heights';
  if (st >= 110) {
    if (u < -1120) return st < 124 ? 'Morningside Heights' : 'Manhattanville';
    return u > 100 ? 'East Harlem' : 'Harlem';
  }
  if (st >= 59) {
    if (u < -860) return 'Upper West Side';
    if (u < 0) return 'Central Park';
    if (st >= 96) return 'East Harlem';
    return u > 750 && st > 78 ? 'Yorkville' : 'Upper East Side';
  }
  if (st >= 34) {
    if (u < -860) return st < 42 ? 'Hudson Yards' : "Hell's Kitchen";
    if (st >= 41.5 && st <= 49.5 && u < -300) return 'Times Square';
    if (st < 40 && u > 0) return 'Murray Hill';
    if (st < 42 && u < 0) return 'Garment District';
    return u > 520 ? 'Midtown East' : 'Midtown';
  }
  if (st >= 14) {
    if (u < -586) return st > 29 && u < -1135 ? 'Hudson Yards' : 'Chelsea';
    if (st >= 26 && u < 312) return 'NoMad';
    if (u < 240) return 'Flatiron';
    if (st >= 23) return 'Kips Bay';
    return u > 1000 ? 'Stuyvesant Town' : 'Gramercy';
  }
  if (u > 1720 && v < 150) return 'Two Bridges';
  if (v >= 60) {
    if (u < -1060 && st > 11) return 'Meatpacking District';
    if (u < -330) return 'West Village';
    if (u < 300) return 'Greenwich Village';
    return u < 600 ? 'NoHo' : 'East Village';
  }
  if (v > -800) {
    if (u < -330) return 'Hudson Square';
    if (u < 455) return v > -790 + (u - 311) * 0.1 ? 'SoHo' : 'Tribeca';
    if (u < 860) return v > -500 ? 'Nolita' : 'Little Italy';
    return 'Lower East Side';
  }
  if (v > -1430) {
    if (u < 330) return 'Tribeca';
    if (u < 540) return 'Civic Center';
    return u < 1000 ? 'Chinatown' : 'Two Bridges';
  }
  if (u < -330 && v < -1500) return 'Battery Park City';
  return v > -1800 && u > 200 && u < 800 ? 'Civic Center' : u > 800 && v > -2000 ? 'Two Bridges' : 'Financial District';
}

// Building styles, shared by number with the facade shader.
export const STYLE = { ROW: 0, TENEMENT: 1, IRON: 2, PREWAR: 3, DECO: 4, STRIP: 5, GLASS: 6, SLAB: 7, PLAIN: 8 };
const { ROW, TENEMENT, IRON, PREWAR, DECO, STRIP, GLASS, SLAB } = STYLE;

// w: lot frontage in metres, fl: floors, mix: style weights, tall: chance and floors of a tower,
// shop: chance of a shop on a side street, trees: street tree density.
const kinds = {
  village: { w: [6, 9], fl: [3, 6], mix: [[ROW, 6], [TENEMENT, 3], [PREWAR, 0.4]], tall: 0.012, tallFl: [9, 16], shop: 0.14, trees: 0.95 },
  brownstone: { w: [5.8, 7.5], fl: [4, 5], mix: [[ROW, 7], [TENEMENT, 2], [PREWAR, 1]], tall: 0.05, tallFl: [9, 17], shop: 0.05, trees: 0.85 },
  tenement: { w: [7, 10], fl: [4, 7], mix: [[TENEMENT, 8], [ROW, 1], [SLAB, 0.4]], tall: 0.02, tallFl: [9, 17], shop: 0.4, trees: 0.55 },
  loft: { w: [8, 16], fl: [5, 8], mix: [[IRON, 7], [TENEMENT, 2]], tall: 0.01, tallFl: [9, 13], shop: 0.85, trees: 0.22 },
  loftTall: { w: [12, 26], fl: [8, 16], mix: [[IRON, 2], [DECO, 5], [PREWAR, 3]], tall: 0.06, tallFl: [18, 34], shop: 0.7, trees: 0.4 },
  apartments: { w: [16, 34], fl: [9, 17], mix: [[PREWAR, 7], [SLAB, 3]], tall: 0.07, tallFl: [20, 36], shop: 0.2, trees: 0.8 },
  midtown: { w: [18, 42], fl: [12, 34], mix: [[DECO, 5], [STRIP, 3], [GLASS, 3]], tall: 0.3, tallFl: [32, 58], shop: 0.85, trees: 0.2 },
  downtown: { w: [18, 38], fl: [9, 30], mix: [[DECO, 6], [STRIP, 2], [GLASS, 2]], tall: 0.28, tallFl: [30, 58], shop: 0.55, trees: 0.2 },
  mixed: { w: [7, 18], fl: [4, 9], mix: [[TENEMENT, 5], [IRON, 1], [PREWAR, 2], [ROW, 1]], tall: 0.07, tallFl: [14, 34], shop: 0.35, trees: 0.6 },
  yards: { w: [30, 55], fl: [8, 30], mix: [[GLASS, 6], [STRIP, 1], [DECO, 1]], tall: 0.4, tallFl: [40, 72], shop: 0.5, trees: 0.4 },
  projects: { w: [26, 40], fl: [10, 15], mix: [[SLAB, 1]], tall: 0, tallFl: [14, 18], shop: 0, trees: 0.9, sparse: true },
};
const HOODS = {
  Inwood: 'apartmentsLow', 'Washington Heights': 'apartmentsLow', 'Hamilton Heights': 'brownstone', 'Morningside Heights': 'apartments',
  Manhattanville: 'tenement', Harlem: 'brownstone', 'East Harlem': 'tenement', 'Upper West Side': 'uws', 'Central Park': 'brownstone',
  'Upper East Side': 'uws', Yorkville: 'mixed', 'Hudson Yards': 'yards', "Hell's Kitchen": 'mixed', 'Times Square': 'midtown',
  'Murray Hill': 'loftTall', 'Garment District': 'loftTall', 'Midtown East': 'midtown', Midtown: 'midtown', Chelsea: 'mixed', NoMad: 'loftTall',
  Flatiron: 'loftTall', 'Kips Bay': 'mixed', 'Stuyvesant Town': 'projects', Gramercy: 'mixed', 'Meatpacking District': 'loft',
  'West Village': 'village', 'Greenwich Village': 'village', NoHo: 'loft', 'East Village': 'tenement', 'Hudson Square': 'loftTall', SoHo: 'loft',
  Tribeca: 'loft', Nolita: 'tenement', 'Little Italy': 'tenement', 'Lower East Side': 'tenement', 'Civic Center': 'downtown',
  Chinatown: 'tenement', 'Two Bridges': 'projects', 'Battery Park City': 'apartments', 'Financial District': 'downtown',
};
kinds.uws = { ...kinds.brownstone, mix: [[ROW, 6], [PREWAR, 3], [TENEMENT, 1]], tall: 0.1 };
kinds.apartmentsLow = { ...kinds.apartments, w: [16, 28], fl: [5, 7], mix: [[PREWAR, 6], [TENEMENT, 3]], tall: 0.02 };
export const districtOf = (name) => kinds[HOODS[name]] || kinds.mixed;

/** Extra height near the two business cores, 0 to 1. */
export function core(x, z) {
  const v = -z, g = (cu, cv, ru, rv) => Math.exp(-(((x - cu) / ru) ** 2) - ((v - cv) / rv) ** 2);
  return Math.min(1, g(-120, S(50), 620, 900) + 0.9 * g(330, -2300, 420, 480) + 0.5 * g(-1400, S(33), 260, 260));
}

// ---------------------------------------------------------------- parks and landmarks

// A block becomes a park when it contains the point.
export const PARKS = [
  { name: 'Central Park', at: [-430, S(80)], big: true }, { name: 'Washington Square Park', at: [0, 470] },
  { name: 'Union Square', at: [262, S(15.5)] }, { name: 'Madison Square Park', at: [75, S(24.6)] },
  { name: 'Bryant Park', at: [-155, S(41)] }, { name: 'Tompkins Square Park', at: [1395, S(8.5)] },
  { name: 'City Hall Park', at: [255, -1600] }, { name: 'The Battery', at: [150, -2790] },
  { name: 'Sara D. Roosevelt Park', at: [935, -250] }, { name: 'Sara D. Roosevelt Park', at: [905, -60] },
  { name: 'Sara D. Roosevelt Park', at: [955, -430] }, { name: 'Marcus Garvey Park', at: [0, S(121)] },
  { name: 'Columbus Park', at: [600, -1050] }, { name: 'Morningside Park', at: [-1000, S(112.5)] },
  { name: 'Lincoln Center', at: [-1270, S(63.5)], plaza: true },
];

// Boxes: [width along x, depth along z, bottom, top, style, colour, turn in degrees].
export const LANDMARKS = [
  { name: 'Empire State Building', at: [-75, S(33.5)], clear: 62, spire: [6, 381, 62],
    boxes: [[128, 58, 0, 24, DECO, 'c9bda6'], [92, 50, 24, 96, DECO, 'c9bda6'], [66, 42, 96, 286, DECO, 'c9bda6'], [50, 34, 286, 320, DECO, 'c9bda6'], [18, 18, 320, 373, DECO, 'b9b7b2']] },
  { name: 'Chrysler Building', at: [415, S(42.5)], clear: 40, crown: [27, 205, 77],
    boxes: [[60, 58, 0, 60, DECO, 'cfcac1'], [46, 46, 60, 110, DECO, 'd5d1c9'], [32, 32, 110, 212, DECO, 'd8d5ce']] },
  { name: 'One World Trade Center', at: [-160, -1905], clear: 60, prism: [61, 56, 417], spire: [3, 417, 124],
    boxes: [[61, 61, 0, 56, GLASS, 'a9bfcc']] },
  { name: 'MetLife Building', at: [312, S(44.7)], clear: 56, boxes: [[110, 90, 0, 38, DECO, 'c8bda8'], [96, 36, 38, 246, STRIP, 'b9b4aa']] },
  { name: 'Grand Central Terminal', at: [312, S(43)], clear: 62, boxes: [[100, 92, 0, 32, DECO, 'd6cbb4'], [84, 44, 32, 40, PREWAR, '6f8f80']] },
  { name: 'One Vanderbilt', at: [205, S(42.5)], clear: 36, spire: [3, 397, 30], boxes: [[58, 60, 0, 120, GLASS, 'b8c6cd'], [48, 50, 120, 260, GLASS, 'b8c6cd'], [36, 38, 260, 360, GLASS, 'c4d0d6'], [20, 22, 360, 397, GLASS, 'c4d0d6']] },
  { name: '30 Rockefeller Plaza', at: [-215, S(49.5)], clear: 44, boxes: [[100, 40, 0, 66, DECO, 'cdc2ad'], [92, 31, 66, 200, DECO, 'cdc2ad'], [78, 26, 200, 259, DECO, 'cdc2ad']] },
  { name: '432 Park Avenue', at: [265, S(56.5)], clear: 22, boxes: [[28.5, 28.5, 0, 426, SLAB, 'e6e4de']] },
  { name: 'Central Park Tower', at: [-690, S(57.5)], clear: 26, boxes: [[44, 40, 0, 90, GLASS, '9fb4c2'], [30, 30, 90, 472, GLASS, '9fb4c2']] },
  { name: 'Steinway Tower', at: [-440, S(57.5)], clear: 16, boxes: [[24, 18, 0, 330, GLASS, 'b7a98f'], [24, 12, 330, 400, GLASS, 'b7a98f'], [24, 6, 400, 435, GLASS, 'b7a98f']] },
  { name: 'Citigroup Center', at: [555, S(53.5)], clear: 34, boxes: [[48, 48, 0, 248, STRIP, 'd9dcdd'], [48, 30, 248, 264, STRIP, 'd9dcdd'], [48, 12, 264, 279, STRIP, 'd9dcdd']] },
  { name: 'Seagram Building', at: [390, S(52.5)], clear: 34, boxes: [[44, 28, 0, 157, GLASS, '4a3a2a']] },
  { name: '30 Hudson Yards', at: [-1180, S(33)], clear: 45, boxes: [[60, 52, 0, 180, GLASS, '9db3c1'], [48, 44, 180, 300, GLASS, '9db3c1'], [32, 36, 300, 387, GLASS, '9db3c1']] },
  { name: 'One Penn Plaza', at: [-820, S(33.5)], clear: 36, boxes: [[90, 40, 0, 229, STRIP, '55504a']] },
  { name: 'Madison Square Garden', at: [-740, S(32)], clear: 66, drum: [62, 0, 46, 'b7a488'], boxes: [] },
  { name: 'Woolworth Building', at: [130, -1700], clear: 30, spire: [7, 222, 20], boxes: [[46, 56, 0, 115, DECO, 'd8d0bd'], [27, 27, 115, 205, DECO, 'd8d0bd'], [17, 17, 205, 222, DECO, '6f9a8a']] },
  { name: 'Municipal Building', at: [455, -1480], clear: 34, spire: [4, 158, 20], boxes: [[62, 40, 0, 104, DECO, 'd2c8b2'], [20, 20, 104, 140, DECO, 'd2c8b2'], [11, 11, 140, 158, DECO, 'd2c8b2']] },
  { name: 'Metropolitan Life Tower', at: [195, S(24)], clear: 22, spire: [8, 180, 30], boxes: [[26, 24, 0, 165, DECO, 'd9d2c4'], [20, 18, 165, 180, DECO, 'd9d2c4']] },
  { name: 'New York Times Building', at: [-815, S(40.5)], clear: 30, spire: [1.2, 228, 90], boxes: [[56, 44, 0, 228, STRIP, 'c3c6c6']] },
  { name: 'Bank of America Tower', at: [-355, S(42.5)], clear: 34, spire: [2.4, 288, 78], boxes: [[56, 56, 0, 150, GLASS, 'aebfc6'], [44, 46, 150, 288, GLASS, 'aebfc6']] },
  { name: '8 Spruce Street', at: [400, -1800], clear: 26, boxes: [[36, 28, 0, 265, GLASS, 'c5cacb']] },
  { name: '56 Leonard', at: [40, -1040], clear: 18, boxes: [[24, 26, 0, 190, GLASS, 'aeb9bd'], [28, 20, 190, 215, GLASS, 'aeb9bd'], [22, 28, 215, 250, GLASS, 'aeb9bd']] },
  { name: 'Guggenheim Museum', at: [38, S(88.5)], clear: 24, drum: [14, 0, 28, 'e9e6de'], boxes: [[34, 20, 0, 9, STYLE.PLAIN, 'e9e6de']] },
  { name: 'Metropolitan Museum of Art', at: [-72, S(82)], clear: 0, boxes: [[70, 270, 0, 20, DECO, 'd8ceb9']] },
  { name: 'United Nations', at: [1210, S(43)], clear: 50, boxes: [[22, 87, 0, 155, GLASS, '8fb0ae'], [70, 60, 0, 22, STYLE.PLAIN, 'dcd8cd']] },
];

// Places to start from: the crossing of two streets, and the way to face.
export const PLACES = [
  { hood: 'West Village', a: 'Perry Street', b: 'Bleecker Street', face: 'east' },
  { hood: 'SoHo', a: 'Greene Street', b: 'Spring Street', face: 'north' },
  { hood: 'Times Square', a: 'Seventh Avenue', b: 'West 47th Street', face: 'south' },
  { hood: 'Brooklyn Bridge', a: 'Park Row', b: 'Centre Street', bridge: true },
  { hood: 'Central Park', a: 'Sixth Avenue', b: 'West 59th Street', face: 'west' },
  { hood: 'Harlem', a: 'Lenox Avenue', b: 'West 125th Street', face: 'north' },
  { hood: 'Chinatown', a: 'Mott Street', b: 'Canal Street', face: 'south' },
  { hood: 'East Village', a: 'St Marks Place', b: 'Second Avenue', face: 'east' },
  { hood: 'Upper West Side', a: 'West 76th Street', b: 'Columbus Avenue', face: 'west' },
  { hood: 'Financial District', a: 'Broadway', b: 'Wall Street', face: 'north' },
  { hood: 'Flatiron', a: 'Fifth Avenue', b: 'East 21st Street', face: 'north' },
  { hood: 'Midtown', a: 'Park Avenue', b: 'East 50th Street', face: 'south' },
  { hood: 'Upper East Side', a: 'Fifth Avenue', b: 'East 88th Street', face: 'south' },
  { hood: 'Lower East Side', a: 'Orchard Street', b: 'Rivington Street', face: 'south' },
  { hood: 'Washington Heights', a: 'Broadway', b: 'West 160th Street', face: 'north' },
  { hood: 'Hudson Yards', a: 'Tenth Avenue', b: 'West 30th Street', face: 'north' },
];

// ---------------------------------------------------------------- the land across the water

const land = (...flat) => LL(...flat).map(([u, v]) => ({ x: u, z: -v, t: -1 }));
const blob = (lat, lon, rx, rz, turn = 0) => {
  const [u, v] = fromLatLon(lat, lon), out = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, w = 1 + 0.08 * Math.sin(i * 2.3), px = Math.cos(a) * rx * w, pz = Math.sin(a) * rz * w;
    out.push({ x: u + px * Math.cos(turn) - pz * Math.sin(turn), z: -v + px * Math.sin(turn) + pz * Math.cos(turn), t: -1 });
  }
  return out;
};
export const LANDS = [
  { name: 'New Jersey', turn: 0.18, poly: land(40.6550, -74.0700, 40.6900, -74.0550, 40.7140, -74.0325, 40.7270, -74.0310, 40.7360, -74.0275, 40.7550, -74.0220,
    40.7650, -74.0170, 40.7870, -74.0020, 40.8150, -73.9790, 40.8510, -73.9620, 40.9100, -73.9300, 40.9100, -74.2000, 40.6550, -74.2000),
  towers: [[40.7170, -74.0370, 650, 48], [40.7280, -74.0360, 450, 38], [40.7450, -74.0290, 500, 14]] },
  { name: 'Brooklyn and Queens', turn: 0.35, poly: land(40.6750, -74.0190, 40.6870, -74.0080, 40.6990, -73.9990, 40.7045, -73.9890, 40.7050, -73.9760, 40.7000, -73.9720,
    40.7130, -73.9690, 40.7300, -73.9620, 40.7375, -73.9620, 40.7450, -73.9585, 40.7560, -73.9505, 40.7700, -73.9370, 40.7785, -73.9350,
    40.7870, -73.9150, 40.7850, -73.8800, 40.7800, -73.8300, 40.6400, -73.8300, 40.6400, -74.0300),
  towers: [[40.6920, -73.9860, 600, 46], [40.7470, -73.9480, 550, 48], [40.7180, -73.9630, 350, 28]] },
  { name: 'The Bronx', turn: -0.1, poly: land(40.8790, -73.9220, 40.8740, -73.9085, 40.8640, -73.9120, 40.8440, -73.9270, 40.8300, -73.9315, 40.8160, -73.9310,
    40.8060, -73.9290, 40.8010, -73.9150, 40.8040, -73.8950, 40.8100, -73.8600, 40.8150, -73.8000, 40.9100, -73.8000, 40.9100, -73.9140), towers: [] },
  { name: 'Roosevelt Island', turn: 0, poly: blob(40.7612, -73.9508, 105, 1500, 0.02), towers: [[40.7620, -73.9500, 300, 16]] },
  { name: 'Randalls Island', turn: 0, poly: blob(40.7930, -73.9215, 520, 900, 0.1), towers: [], green: true },
  { name: 'Governors Island', turn: 0, poly: blob(40.6895, -74.0168, 330, 560, 0.7), towers: [], green: true },
  { name: 'Liberty Island', turn: 0, poly: blob(40.6892, -74.0445, 95, 150, 0.6), towers: [], green: true, statue: true },
  { name: 'Ellis Island', turn: 0, poly: blob(40.6995, -74.0395, 130, 190, 0.6), towers: [], green: true },
];

const span = (name, a, b, style) => ({ name, style, a: fromLatLon(...a), b: fromLatLon(...b) });
export const BRIDGES = [
  span('Brooklyn Bridge', [40.7119, -74.0045], [40.7008, -73.9893], 'stone'),
  span('Manhattan Bridge', [40.7142, -73.9945], [40.7000, -73.9868], 'blue'),
  span('Williamsburg Bridge', [40.7160, -73.9800], [40.7112, -73.9620], 'steel'),
  span('Queensboro Bridge', [40.7600, -73.9640], [40.7535, -73.9480], 'truss'),
  span('George Washington Bridge', [40.8497, -73.9395], [40.8535, -73.9640], 'steel'),
];
