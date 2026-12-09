// wear.js: how it will feel and what to wear, from the forecast for one stretch of hours.
// Pure functions (no page access), so the rules can be read and tested on their own.
//
// The idea: the thermometer alone misleads. 70 °F with sun and a 70 °F dew point in August
// feels hot and sticky; 70 °F under cloud with a 10 °F dew point in December feels crisp
// and dry. So the clothing level comes from how it feels in the shade (the apparent
// temperature, which counts wind and humidity, less a few degrees for raw damp chill), the
// sun's warmth (its height and the cloud cover) is added as its own note and number (fSun),
// and the dew point adds its own advice. Dressing from the shade value means nobody
// underdresses for a shaded seat, passing cloud or sunset.
(function (root) {
  'use strict';
  var RAD = Math.PI / 180;

  // Sun elevation in degrees at a UTC time (NOAA low-precision algorithm, ~0.1 degree).
  function sunElevation(date, lat, lon) {
    var jd = date.getTime() / 86400000 + 2440587.5, n = jd - 2451545.0;
    var L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * RAD;
    var lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    var eps = (23.439 - 0.0000004 * n) * RAD;
    var dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    var ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
    var gmst = (18.697374558 + 24.06570982441908 * n) % 24;
    var ha = ((gmst * 15 + lon) * RAD) - ra;
    var el = Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha));
    return el / RAD;
  }

  // Sun azimuth in degrees clockwise from north at a UTC time (same algorithm).
  function sunAzimuth(date, lat, lon) {
    var jd = date.getTime() / 86400000 + 2440587.5, n = jd - 2451545.0;
    var L = (280.46 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * RAD;
    var lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    var eps = (23.439 - 0.0000004 * n) * RAD;
    var dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    var ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
    var gmst = (18.697374558 + 24.06570982441908 * n) % 24;
    var ha = ((gmst * 15 + lon) * RAD) - ra, la = lat * RAD;
    var az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha)) / RAD;
    return (az + 360) % 360;
  }
  function compass8(deg) { return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(deg / 45) % 8]; }

  // Times (ms, UTC) on the local day starting at dayStartMs when the sun crosses each
  // elevation in `levels`, scanning by minute. Returns {rise: {lvl: t}, set: {lvl: t}, noon: {t, el}}.
  function sunDay(dayStartMs, lat, lon, levels) {
    var out = { rise: {}, set: {}, noon: { t: null, el: -90 } };
    var prev = sunElevation(new Date(dayStartMs), lat, lon);
    for (var m = 1; m <= 1440; m++) {
      var t = dayStartMs + m * 60000, el = sunElevation(new Date(t), lat, lon);
      if (el > out.noon.el) out.noon = { t: t, el: el };
      levels.forEach(function (lv) {
        if (prev < lv && el >= lv && out.rise[lv] == null) out.rise[lv] = t;
        if (prev >= lv && el < lv && out.set[lv] == null) out.set[lv] = t;
      });
      prev = el;
    }
    return out;
  }

  // Extra warmth from sunshine on a person, °F. Close to +14 °F with a high clear sun, a few
  // degrees with a low winter sun, nothing under thick overcast or at night.
  function sunBonus(elev, cloudPct) {
    if (elev <= 0) return 0;
    var s = Math.pow(Math.sin(Math.min(elev, 90) * RAD), 0.8);
    return 14 * s * (1 - 0.85 * Math.min(1, (cloudPct || 0) / 100));
  }

  function rh(t, td) { // °F in, %
    var c = (t - 32) / 1.8, dc = (td - 32) / 1.8;
    return 100 * Math.exp(17.625 * dc / (243.04 + dc)) / Math.exp(17.625 * c / (243.04 + c));
  }

  function dewComfort(td, t) {
    if (td >= 70) return { label: 'Oppressive', tone: 'hot', note: 'Oppressive humidity (dew point ' + Math.round(td) + '°). Wear loose, moisture-wicking fabric and drink plenty of water.' };
    if (td >= 65) return { label: 'Muggy', tone: 'warm', note: 'Muggy air (dew point ' + Math.round(td) + '°): loose, breathable clothing; it feels warmer than the temperature.' };
    if (td >= 60) return { label: 'Sticky', tone: 'warm', note: 'Noticeably humid (dew point ' + Math.round(td) + '°).' };
    if (td >= 45) return { label: 'Comfortable', tone: 'ok', note: null };
    if (td >= 25) return { label: t >= 60 ? 'Dry, pleasant' : 'Crisp', tone: 'ok', note: null };
    return { label: 'Very dry', tone: 'cold', note: 'Very dry air (dew point ' + Math.round(td) + '°): lip balm and hand lotion help, and expect static.' };
  }

  // Clothing level from how-it-feels temperature (°F).
  var LEVELS = [
    { min: 85, title: 'Hot', wear: 'Light, loose, breathable clothes; shorts are fine', items: ['Shorts', 'Breathable top', 'Water'] },
    { min: 75, title: 'Warm', wear: 'Short sleeves', items: ['Short sleeves', 'Light pants or shorts'] },
    { min: 65, title: 'Mild', wear: 'Short sleeves, with a light layer for shade or later', items: ['T-shirt', 'Light layer'] },
    { min: 55, title: 'Cool', wear: 'Long sleeves or a light sweater', items: ['Long sleeves', 'Light sweater', 'Long pants'] },
    { min: 45, title: 'Chilly', wear: 'A light jacket or fleece and long pants', items: ['Jacket or fleece', 'Long pants', 'Closed shoes'] },
    { min: 35, title: 'Cold', wear: 'A warm jacket; a hat is a good idea', items: ['Warm jacket', 'Hat', 'Layers'] },
    { min: 25, title: 'Very cold', wear: 'Winter coat, hat and gloves', items: ['Winter coat', 'Hat', 'Gloves', 'Warm socks'] },
    { min: 10, title: 'Bitter', wear: 'Heavy winter coat over layers, hat, gloves and scarf', items: ['Heavy coat', 'Base layer', 'Hat', 'Gloves', 'Scarf'] },
    { min: -99, title: 'Dangerous cold', wear: 'Full winter gear; cover every bit of skin', items: ['Heavy coat', 'Base layers', 'Insulated boots', 'Face cover', 'Mittens'] }
  ];

  function level(f) { for (var i = 0; i < LEVELS.length; i++) if (f >= LEVELS[i].min) return LEVELS[i]; return LEVELS[LEVELS.length - 1]; }

  // hours: [{t (°F), td, at (apparent), cloud (%), gust (mph), elev (deg), uv, pop (0-1), rain (in), snow (in)}]
  // opts: {kind: 'stadium'|'wedding'|'outdoor'|..., pop: chance of rain over the whole stretch,
  //        rain: middle-forecast total (in, liquid), snow: middle-forecast snow (in),
  //        phase: 'rain' | 'snow' | 'mix' (what falls), next: summary of the following block or null}
  function advise(hours, opts) {
    opts = opts || {};
    if (!hours.length) return null;
    var feel = hours.map(function (h) {
      var f = (h.at != null ? h.at : h.t);
      var r = rh(h.t, h.td);
      if (h.t < 50 && r > 85 && (h.cloud > 70 || h.pop > 0.4)) f -= 3;   // raw, damp chill
      return f;
    });
    var avg = function (a) { return a.reduce(function (s, x) { return s + x; }, 0) / a.length; };
    var max = function (a) { return Math.max.apply(null, a); }, min = function (a) { return Math.min.apply(null, a); };
    var fLo = min(feel), fHi = max(feel), fAvg = avg(feel);
    var fSun = avg(feel.map(function (f, i) { return f + sunBonus(hours[i].elev, hours[i].cloud); }));
    var td = avg(hours.map(function (h) { return h.td; })), t = avg(hours.map(function (h) { return h.t; }));
    var pop = opts.pop != null ? opts.pop : max(hours.map(function (h) { return h.pop || 0; }));
    var rain = opts.rain != null ? opts.rain : hours.reduce(function (s, h) { return s + (h.rain || 0); }, 0);
    var snow = opts.snow != null ? opts.snow : hours.reduce(function (s, h) { return s + (h.snow || 0); }, 0);
    var phase = opts.phase || 'rain';
    var gust = max(hours.map(function (h) { return h.gust || 0; }));
    var uv = max(hours.map(function (h) { return h.uv || 0; }));
    var sunUp = hours.filter(function (h) { return h.elev > 0; });
    var clearSun = sunUp.filter(function (h) { return h.cloud < 50; });
    var lowSun = clearSun.filter(function (h) { return h.elev < 20; });

    var lv = level(fAvg - 0.25 * (fHi - fLo)); // dress a little toward the cold end
    var items = lv.items.slice(), notes = [];
    var dew = dewComfort(td, t);
    if (dew.note) notes.push(dew.note);

    var venue = opts.kind === 'stadium' ? ' Many stadiums do not allow umbrellas in the seats; check the venue policy.' : '';
    if (snow >= 0.1) { items.push('Waterproof boots'); notes.push('Snow is possible (about ' + snow.toFixed(1) + ' in in the middle forecast): waterproof boots and gloves.'); }
    if (phase === 'snow') {
      // snow, not rain: no rain jacket or umbrella; boots once it can pile up
      if (snow < 0.1 && pop >= 0.25) { items.push('Water-resistant outer layer'); notes.push('Flurries possible (' + Math.round(pop * 100) + '% chance): a hat and a water-resistant outer layer.'); }
    } else if (phase === 'mix' && pop >= 0.25) {
      items.push('Waterproof jacket');
      notes.push('Rain or wet snow ' + (pop >= 0.55 ? 'likely' : 'possible') + ' (' + Math.round(pop * 100) + '% chance): a hooded waterproof jacket and waterproof shoes or boots.');
    } else if (pop >= 0.55) {
      items.push('Rain jacket');
      notes.push('Rain likely (' + Math.round(pop * 100) + '% chance): a hooded waterproof jacket and water-resistant shoes' + (opts.kind === 'stadium' ? ' or a poncho.' + venue : ', or an umbrella if the wind allows.'));
    } else if (pop >= 0.25) {
      items.push('Rain layer');
      notes.push('Chance of rain (' + Math.round(pop * 100) + '%): pack a light rain layer' + (opts.kind === 'stadium' ? ' or poncho.' + venue : ' or umbrella.'));
    }
    if (gust >= 30) { items.push('Windproof shell'); notes.push('Gusts to about ' + Math.round(gust) + ' mph: a windproof outer layer; umbrellas and hats will struggle.'); }
    else if (gust >= 20 && fAvg < 55) notes.push('A breeze (gusts near ' + Math.round(gust) + ' mph) makes it feel colder; a wind-resistant layer helps.');

    if (uv >= 6) { items.push('Sunscreen', 'Brimmed hat'); notes.push('Strong sun (UV ' + Math.round(uv) + '): sunscreen and a brimmed hat.'); }
    else if (uv >= 3 && sunUp.length >= 2) { items.push('Sunscreen'); notes.push('Moderate sun (UV ' + Math.round(uv) + '): sunscreen for long stretches outside.'); }
    if (lowSun.length) {
      items.push('Sunglasses');
      var az = lowSun.map(function (h) { return h.az; }).filter(function (x) { return x != null; });
      notes.push('Low sun (under 20° high) brings glare: sunglasses help' + (az.length ? ', especially facing ' + compass8(az[az.length >> 1]) : '') + '.');
    }
    var bonus = clearSun.length ? avg(clearSun.map(function (h) { return sunBonus(h.elev, h.cloud); })) : 0;
    if (bonus >= 4) notes.push(fAvg >= 80 ? 'Direct sun adds about ' + Math.round(bonus) + '° of heat: shade and water make a real difference.'
      : 'In direct sun it feels about ' + Math.round(bonus) + '° warmer than the shade values shown here.');
    if (fHi >= 103) { items.push('Water'); notes.push('Dangerous heat (feels like ' + Math.round(fHi) + '°): limit time in the sun, drink water often and know the signs of heat illness.'); }
    else if (fHi >= 90) { items.push('Water'); notes.push('Hot (feels like ' + Math.round(fHi) + '°): drink water regularly and take breaks in the shade.'); }
    if (fLo <= 0) notes.push('Wind chill near ' + Math.round(fLo) + '°: frostbite is possible on exposed skin within 30 minutes; cover up fully.');
    if (fHi - fLo >= 15) notes.push('Feels like ' + Math.round(fLo) + '° to ' + Math.round(fHi) + '° over these hours: wear layers that come off easily.');

    if (opts.kind === 'stadium' && fAvg < 45) { items.push('Seat cushion or blanket'); notes.push('Stadium seats pull heat away for hours: a cushion or blanket and warm socks make a big difference.'); }
    if (opts.next && opts.next.fAvg < fAvg - 8) notes.push('It turns colder afterward (feels like ' + Math.round(opts.next.fLo) + '° later): bring the next layer up.');

    var seen = {};
    items = items.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; });
    return { title: lv.title, wear: lv.wear, items: items, notes: notes, comfort: dew, fLo: fLo, fHi: fHi, fAvg: fAvg, fSun: fSun, pop: pop, rain: rain, snow: snow, gust: gust, uv: uv };
  }

  // ---------- packing list for a trip ----------
  // What to pack for the whole stay, from the day parts that dayParts() in event.js builds
  // (each with .day, .ph and .wear from advise()). Types and layers only, never counts:
  // how many shirts depends on laundry and taste, which the weather cannot tell.
  // sea (optional): {sst: °F, hiFt: highest open-water wave of the trip, roughDays: days with 5 ft or more}.
  // Returns {line, groups: [{name, items: [{label, why}]}]}.
  var PACK_BY_LEVEL = {
    'Hot': ['Shorts', 'Light, breathable tops'],
    'Warm': ['Short-sleeve tops', 'Light pants or shorts'],
    'Mild': ['Short-sleeve tops', 'A light layer for evenings and shade'],
    'Cool': ['Long pants', 'Long sleeves or a light sweater'],
    'Chilly': ['Long pants', 'Light jacket or fleece', 'Closed shoes'],
    'Cold': ['Warm jacket', 'Sweater or fleece to layer', 'Long pants', 'Hat'],
    'Very cold': ['Winter coat', 'Sweater or fleece to layer', 'Warm long pants', 'Hat and gloves', 'Warm socks'],
    'Bitter': ['Heavy winter coat', 'Thermal base layers', 'Warm long pants', 'Hat, gloves and scarf', 'Warm socks'],
    'Dangerous cold': ['Heavy winter coat', 'Thermal base layers', 'Insulated boots', 'Face cover', 'Mittens']
  };
  // a heavier item makes the lighter one redundant
  var SUPERSEDES = {
    'Heavy winter coat': ['Winter coat', 'Warm jacket', 'Light jacket or fleece'],
    'Winter coat': ['Warm jacket', 'Light jacket or fleece'],
    'Warm jacket': ['Light jacket or fleece'],
    'Hat, gloves and scarf': ['Hat and gloves', 'Hat'],
    'Hat and gloves': ['Hat'],
    'Mittens': ['Hat and gloves'],
    'Shorts': ['Light pants or shorts'],
    'Warm long pants': ['Long pants'],
    'Light, breathable tops': ['Short-sleeve tops']
  };
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function pack(parts, sea) {
    parts = (parts || []).filter(function (p) { return p && p.wear; });
    if (!parts.length) return null;
    var days = [], byDay = {};
    parts.forEach(function (p) { if (!byDay[p.day]) { byDay[p.day] = []; days.push(p.day); } byDay[p.day].push(p); });
    var nd = days.length, of = function (n) { return n + ' of ' + nd + ' day' + (nd === 1 ? '' : 's'); };
    var W = parts.map(function (p) { return p.wear; });
    var fLo = Math.min.apply(null, W.map(function (w) { return w.fLo; })), fHi = Math.max.apply(null, W.map(function (w) { return w.fHi; }));
    var r = Math.round;

    // clothing: every level the trip reaches, from the warmest down
    var clothes = [], why = {}, lvSeen = {};
    LEVELS.forEach(function (lv) {
      var ps = parts.filter(function (p) { return p.wear.title === lv.title; });
      if (!ps.length) return;
      lvSeen[lv.title] = 1;
      var lo = Math.min.apply(null, ps.map(function (p) { return p.wear.fLo; })), hi = Math.max.apply(null, ps.map(function (p) { return p.wear.fHi; }));
      var dn = {}; ps.forEach(function (p) { dn[p.day] = 1; });
      var nights = ps.every(function (p) { return p.night || /Overnight|Evening/.test(p.label || ''); });
      var reason = (nights ? 'Evenings and nights feel ' : 'Feels ') + (r(lo) === r(hi) ? 'about ' + r(lo) : r(lo) + '–' + r(hi)) + '°F at times, on ' + of(Object.keys(dn).length);
      PACK_BY_LEVEL[lv.title].forEach(function (x) { if (clothes.indexOf(x) < 0) { clothes.push(x); why[x] = reason; } });
    });
    clothes = clothes.filter(function (x) { return !clothes.some(function (y) { return (SUPERSEDES[y] || []).indexOf(x) >= 0; }); });
    if (W.some(function (w) { return w.comfort && /Oppressive|Muggy/.test(w.comfort.label); })) { clothes.push('Moisture-wicking fabric'); why['Moisture-wicking fabric'] = 'Humid air makes it feel warmer than the temperature'; }
    var levels = Object.keys(lvSeen).length;
    if (levels >= 3 || fHi - fLo >= 20) { clothes.push('Layers that come off easily'); why['Layers that come off easily'] = 'Feels ' + r(fLo) + '°F to ' + r(fHi) + '°F over the trip'; }

    // rain, snow, wind and sun
    var gear = [], gwhy = {};
    var add = function (list, map, label, reason) { if (list.indexOf(label) < 0) { list.push(label); map[label] = reason; } };
    var dayMax = function (d, f) { return Math.max.apply(null, byDay[d].map(f)); };
    var dayRain = function (d) { return byDay[d].reduce(function (s, p) { return s + (p.ph !== 'snow' ? (p.wear.rain || 0) : 0); }, 0); };
    var rainLikely = days.filter(function (d) { return byDay[d].some(function (p) { return p.ph !== 'snow' && p.wear.pop >= 0.55; }); });
    var showerDays = rainLikely.filter(function (d) { return dayRain(d) < 0.1; });   // likely, but brief: passing showers
    rainLikely = rainLikely.filter(function (d) { return dayRain(d) >= 0.1; });
    var rainChance = days.filter(function (d) { return byDay[d].some(function (p) { return p.ph !== 'snow' && p.wear.pop >= 0.25; }); });
    var wetDays = days.filter(function (d) { return dayRain(d) >= 0.5; });
    var snowDays = days.filter(function (d) { return byDay[d].some(function (p) { return p.ph !== 'rain' && (p.wear.snow >= 0.1 || (p.ph === 'snow' && p.wear.pop >= 0.25)); }); });
    var snowTot = parts.reduce(function (s, p) { return s + (p.ph !== 'rain' ? (p.wear.snow || 0) : 0); }, 0);
    var mixDays = days.filter(function (d) { return byDay[d].some(function (p) { return p.ph === 'mix' && p.wear.pop >= 0.25; }); });
    if (rainLikely.length || mixDays.length) add(gear, gwhy, 'Hooded rain jacket', (mixDays.length ? 'Rain or wet snow' : 'Rain') + ' likely on ' + of(Math.max(rainLikely.length, mixDays.length)));
    else if (showerDays.length) add(gear, gwhy, 'Light rain layer or travel umbrella', 'Brief passing showers likely on ' + of(showerDays.length));
    else if (rainChance.length) add(gear, gwhy, 'Light rain layer or travel umbrella', 'A chance of rain on ' + of(rainChance.length));
    if (lvSeen['Cold'] || lvSeen['Very cold'] || lvSeen['Bitter']) { if (rainLikely.length && !snowDays.length) add(gear, gwhy, 'Warm, waterproof shoes or boots', 'Cold rain on ' + of(rainLikely.length)); }
    if (wetDays.length || mixDays.length) add(gear, gwhy, 'Waterproof shoes', wetDays.length ? 'Half an inch of rain or more on ' + of(wetDays.length) : 'Slush is possible with wet snow');
    if (snowDays.length) {
      var ib = clothes.indexOf('Insulated boots');
      if (ib >= 0) { clothes[ib] = 'Insulated waterproof boots'; why[clothes[ib]] = why['Insulated boots'] + ', with snow on ' + of(snowDays.length); }
      else add(gear, gwhy, 'Waterproof boots', 'Snow possible on ' + of(snowDays.length) + (snowTot >= 0.5 ? ', about ' + snowTot.toFixed(snowTot >= 10 ? 0 : 1) + ' in in all in the middle forecast' : ''));
      var tLo = Math.min.apply(null, parts.map(function (p) { return p.lo != null ? p.lo : p.wear.fLo; })), tHi = Math.max.apply(null, parts.map(function (p) { return p.hi != null ? p.hi : p.wear.fHi; }));
      if (tLo < 36 && tHi > 28) add(gear, gwhy, 'Ice grips for shoes', 'Snow with temperatures near freezing can leave icy paths');
      add(gear, gwhy, 'Waterproof gloves', 'For snow');
    }
    var gmax = Math.max.apply(null, W.map(function (w) { return w.gust || 0; }));
    var windy = days.filter(function (d) { return dayMax(d, function (p) { return p.wear.gust || 0; }) >= 30; });
    if (windy.length) add(gear, gwhy, 'Windproof outer layer', 'Gusts to ' + r(gmax) + ' mph on ' + of(windy.length) + '; umbrellas will struggle');
    else if (gmax >= 20 && fLo < 55) add(gear, gwhy, 'Wind-resistant layer', 'Gusts near ' + r(gmax) + ' mph make it feel colder');
    var uv = Math.max.apply(null, W.map(function (w) { return w.uv || 0; }));
    var strong = days.filter(function (d) { return dayMax(d, function (p) { return p.wear.uv || 0; }) >= 6; });
    if (uv >= 6) {
      add(gear, gwhy, 'Sunscreen, SPF 30 or higher', 'UV up to ' + r(uv) + (uv >= 8 ? ' (very strong)' : '') + ' on ' + of(strong.length));
      add(gear, gwhy, 'Brimmed hat', 'Strong sun');
      add(gear, gwhy, 'Sunglasses', 'Strong sun');
    } else if (uv >= 3) add(gear, gwhy, 'Sunscreen', 'UV up to ' + r(uv));
    if (snowDays.length && uv >= 2) add(gear, gwhy, 'Sunglasses', 'Glare off snow');
    else if (W.some(function (w) { return w.notes.some(function (n) { return /^Low sun/.test(n); }); })) add(gear, gwhy, 'Sunglasses', 'Low sun brings glare in the mornings and evenings');

    // beach and water, when the event carries sea data
    var beach = [], bwhy = {};
    if (sea && sea.sst != null) {
      var sst = r(sea.sst);
      if (sst >= 75) { add(beach, bwhy, 'Swimsuit', 'Sea about ' + sst + '°F, warm for swimming'); add(beach, bwhy, 'Cover-up or quick-dry shirt', 'For the walk from the beach'); }
      else if (sst >= 65) add(beach, bwhy, 'Swimsuit', 'Sea about ' + sst + '°F, cool for a long swim');
      else if (sst >= 55) add(beach, bwhy, 'Wetsuit if swimming', 'Sea about ' + sst + '°F, cold for swimming');
      if (sst >= 70 && uv >= 8) add(beach, bwhy, 'Rash guard', 'Very strong sun on the water (UV ' + r(uv) + ')');
      if (sst >= 70 && uv >= 6) add(beach, bwhy, 'Reef-safe sunscreen', 'For swimming and snorkeling');
      if (sst >= 65) add(beach, bwhy, 'Water shoes', 'For rocky or coral entries');
    }
    else if (sea && fLo >= 70) add(beach, bwhy, 'Swimsuit', 'Warm beach weather, feels ' + r(fLo) + '°F or warmer');
    if (sea && sea.roughDays) add(beach, bwhy, 'Motion-sickness remedy for boat trips', 'Open water 5 ft or higher off some coasts on ' + of(sea.roughDays));

    // extras
    var extra = [], ewhy = {};
    if (fHi >= 90) add(extra, ewhy, 'Refillable water bottle', 'Feels up to ' + r(fHi) + '°F');
    if (fLo <= 20) add(extra, ewhy, 'Hand warmers', 'Feels as cold as ' + r(fLo) + '°F');
    if (W.some(function (w) { return w.comfort && w.comfort.label === 'Very dry'; }) || (fLo < 35 && gmax >= 20)) add(extra, ewhy, 'Lip balm and hand lotion', W.some(function (w) { return w.comfort && w.comfort.label === 'Very dry'; }) ? 'Very dry air' : 'Cold, windy air dries skin');

    var groups = [
      { name: 'Clothing', items: clothes.map(function (x) { return { label: x, why: why[x] }; }) },
      { name: 'Rain, snow, wind and sun', items: gear.map(function (x) { return { label: x, why: gwhy[x] }; }) },
      { name: 'Beach and water', items: beach.map(function (x) { return { label: x, why: bwhy[x] }; }) },
      { name: 'Extras', items: extra.map(function (x) { return { label: x, why: ewhy[x] }; }) }
    ].filter(function (g) { return g.items.length; });

    // one plain line for the whole trip
    var wet = snowDays.length ? 'snow possible on ' + of(snowDays.length) : rainLikely.length ? 'rain likely on ' + of(rainLikely.length)
      : showerDays.length ? 'brief passing showers on ' + of(showerDays.length) : rainChance.length ? 'a chance of rain on ' + of(rainChance.length) : 'mostly dry';
    var line = 'Feels ' + r(fLo) + '°F to ' + r(fHi) + '°F over ' + plural(nd, 'day') + ', ' + wet +
      (gmax >= 30 ? ', gusts to ' + r(gmax) + ' mph' : '') + (uv >= 6 ? ', strong sun (UV up to ' + r(uv) + ')' : '') +
      (sea && sea.sst != null ? ', sea about ' + r(sea.sst) + '°F' : '') + '.';
    return { line: line, groups: groups, days: nd };
  }

  root.Wear = { sunElevation: sunElevation, sunAzimuth: sunAzimuth, sunDay: sunDay, sunBonus: sunBonus, advise: advise, dewComfort: dewComfort, rh: rh, pack: pack };
})(typeof window !== 'undefined' ? window : globalThis);
