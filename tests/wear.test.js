// node tests/wear.test.js : checks the what-to-wear rules in event/wear.js
const assert = require('assert');
require('../event/wear.js');
const W = globalThis.Wear;
// Same 70 °F on the thermometer, very different days (Jason's example).
const aug = W.advise([{ t: 70, td: 70, at: 76, cloud: 5, gust: 5, elev: 60, uv: 8, pop: 0 }]);
const dec = W.advise([{ t: 70, td: 10, at: 66, cloud: 95, gust: 5, elev: 22, uv: 1, pop: 0 }]);
assert(aug.fSun > dec.fSun + 15, 'sunny muggy August 70 should feel much warmer in the sun');
assert.notStrictEqual(aug.title, dec.title, 'and call for different clothes');
// the clothing level comes from the shade: strong sun is a note, not a lighter level
const shade = W.advise([{ t: 50, td: 30, at: 48, cloud: 0, gust: 5, elev: 30, uv: 3, pop: 0 }]);
assert.strictEqual(shade.title, 'Chilly');
assert(shade.notes.some(n => /direct sun/.test(n)));
assert.strictEqual(aug.comfort.label, 'Oppressive');
assert.strictEqual(dec.comfort.label, 'Very dry');
assert(aug.items.includes('Sunscreen') && !dec.items.includes('Sunscreen'));
// rain at a stadium asks for a poncho, not an umbrella
const wet = W.advise([{ t: 50, td: 48, at: 46, cloud: 100, gust: 10, elev: 10, uv: 0, pop: 0.8, rain: 0.3 }], { kind: 'stadium' });
assert(wet.notes.some(n => /poncho/.test(n)));
assert(wet.notes.some(n => /check the venue policy/.test(n)));
// the window chance passed in wins over hourly values
assert(W.advise([{ t: 60, td: 40, at: 60, cloud: 50, gust: 5, elev: 20, pop: 0.1 }], { pop: 0.7 }).notes.some(n => /Rain likely/.test(n)));
// snow is not rain: no rain jacket, boots once it piles up (Iceland, Dec 2026)
const snowy = W.advise([{ t: 25, td: 22, at: 12, cloud: 100, gust: 30, elev: 0, uv: 0, pop: 0.99, rain: 0.19 }], { pop: 0.99, rain: 0.19, snow: 1.3, phase: 'snow' });
assert(!snowy.items.includes('Rain jacket') && !snowy.notes.some(n => /Rain likely/.test(n)), 'no rain gear in snow');
assert(snowy.items.includes('Waterproof boots') && snowy.notes.some(n => /about 1\.3 in/.test(n)));
const mix = W.advise([{ t: 35, td: 33, at: 28, cloud: 100, gust: 15, elev: 0, uv: 0, pop: 0.7 }], { pop: 0.7, rain: 0.3, snow: 0.6, phase: 'mix' });
assert(mix.notes.some(n => /Rain or wet snow likely/.test(n)));
// azimuth: Philadelphia morning sun is in the southeast
const az = W.sunAzimuth(new Date(Date.UTC(2026, 10, 21, 14, 0)), 39.9, -75.17);
assert(az > 120 && az < 160, 'morning azimuth ' + az);
// sun elevation: Philadelphia, 21 Nov 2026 solar noon ~ 16:46 UTC, about 30 degrees
const el = W.sunElevation(new Date(Date.UTC(2026, 10, 21, 16, 46)), 39.9, -75.17);
assert(Math.abs(el - 30) < 1, 'noon elevation ' + el);
// packing list for a trip: types and layers over the whole stay, no counts
const part = (day, label, h, o, lo, hi) => Object.assign({ day, label, lo, hi, night: label === 'Overnight', ph: (o && o.ph) || 'rain' },
  { wear: W.advise([h], Object.assign({ pop: h.pop }, o || {})) });
const beachDay = d => [part(d, 'Afternoon', { t: 85, td: 72, at: 92, cloud: 30, gust: 18, elev: 60, uv: 10, pop: 0.4 }),
  part(d, 'Overnight', { t: 75, td: 70, at: 78, cloud: 30, gust: 12, elev: -30, uv: 0, pop: 0.3 })];
const trip = W.pack([].concat(beachDay('2026-12-11'), beachDay('2026-12-12'), beachDay('2026-12-13')), { sst: 81, roughDays: 1 });
const labels = trip.groups.flatMap(g => g.items.map(i => i.label));
assert(labels.includes('Swimsuit') && labels.includes('Sunscreen, SPF 30 or higher') && labels.includes('Light rain layer or travel umbrella'), labels.join('|'));
assert(!labels.some(l => /coat|jacket|gloves/i.test(l)), 'no cold gear in the tropics: ' + labels.join('|'));
assert(labels.includes('Motion-sickness remedy for boat trips'));
assert(trip.groups.every(g => g.items.every(i => i.why && !/\d+ (shirts|pairs|tops)/.test(i.label))), 'every item has a reason and no counts');
assert(/over 3 days/.test(trip.line) && /°F/.test(trip.line) && /sea about 81°F/.test(trip.line), trip.line);
// a cold snowy trip: coat supersedes lighter jackets, boots and ice grips, no swimsuit
const ice = W.pack([part('2026-12-20', 'Afternoon', { t: 34, td: 30, at: 26, cloud: 100, gust: 35, elev: 5, uv: 1, pop: 0.9 }, { ph: 'snow', snow: 2, rain: 0.2 }, 30, 35),
  part('2026-12-21', 'Overnight', { t: 20, td: 10, at: 8, cloud: 50, gust: 25, elev: -20, uv: 0, pop: 0.1 }, { ph: 'snow' })]);
const il = ice.groups.flatMap(g => g.items.map(i => i.label));
assert(il.includes('Heavy winter coat') && !il.includes('Winter coat') && !il.includes('Warm jacket'), il.join('|'));
assert(il.includes('Insulated waterproof boots') && !il.includes('Waterproof boots') && il.includes('Ice grips for shoes') && il.includes('Windproof outer layer'), il.join('|'));
assert(!il.includes('Hooded rain jacket') && !il.includes('Swimsuit'), il.join('|'));
assert(W.pack([]) === null);
console.log('wear rules: ok');
