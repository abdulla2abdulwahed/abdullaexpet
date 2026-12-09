// Cities and their areas/neighborhoods, used as dropdowns in the admin forms
// so that the public search can match them exactly. Seeded with the four
// governorate capitals of the Kurdistan Region; the admin adds areas (and
// more cities) from the panel.
const { cleanLine, slugify, ValidationError } = require('./validate');

const DEFAULT_LOCATIONS = [
  { id: 'erbil', name: { ku: 'هەولێر', ar: 'أربيل', en: 'Erbil' }, areas: [] },
  { id: 'sulaymaniyah', name: { ku: 'سلێمانی', ar: 'السليمانية', en: 'Sulaymaniyah' }, areas: [] },
  { id: 'duhok', name: { ku: 'دهۆک', ar: 'دهوك', en: 'Duhok' }, areas: [] },
  { id: 'halabja', name: { ku: 'هەڵەبجە', ar: 'حلبجة', en: 'Halabja' }, areas: [] }
];

function createLocations(file) {
  function all() {
    const list = file.get();
    return Array.isArray(list) ? list : [];
  }
  function city(id) {
    return all().find((c) => c.id === id) || null;
  }
  function area(cityId, areaId) {
    const c = city(cityId);
    return (c && (c.areas || []).find((a) => a.id === areaId)) || null;
  }
  function names(cityId, areaId) {
    const c = cityId ? city(cityId) : null;
    const a = c && areaId ? area(cityId, areaId) : null;
    return { city: c ? c.name : null, area: a ? a.name : null };
  }
  function assertCity(id, field = 'city') {
    if (!id) return '';
    if (!city(id)) throw new ValidationError(`Unknown city "${id}"`, field);
    return id;
  }
  function assertArea(cityId, areaId, field = 'area') {
    if (!areaId) return '';
    if (!cityId) throw new ValidationError('Choose a city before choosing an area', field);
    if (!area(cityId, areaId)) throw new ValidationError(`Unknown area "${areaId}" for this city`, field);
    return areaId;
  }
  // Used by the admin Settings > Locations editor (phase 2).
  function normalizeName(input) {
    const name = {
      ku: cleanLine(input && input.ku, 80),
      ar: cleanLine(input && input.ar, 80),
      en: cleanLine(input && input.en, 80)
    };
    if (!name.ku && !name.ar && !name.en) throw new ValidationError('A location needs a name in at least one language');
    return name;
  }
  function makeId(name, taken) {
    let base = slugify(name.en) || `loc-${Date.now().toString(36)}`;
    let id = base;
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
    return id;
  }
  return { all, city, area, names, assertCity, assertArea, normalizeName, makeId };
}

module.exports = { DEFAULT_LOCATIONS, createLocations };
