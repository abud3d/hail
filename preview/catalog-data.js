'use strict';

const HailCatalog = (() => {
  const cityCategories = {
    parks: 'الحدائق', landmarks: 'المعالم', lodging: 'السكن', health: 'الصحة',
    shopping: 'التسوق', restaurants: 'المطاعم', cafes: 'المقاهي'
  };
  const naturalCategoryLabels = {
    valleys: 'الشعبان والأودية', mountains: 'الجبال والقمم', faydat: 'فياض · تصنيف مبدئي',
    hills: 'التلال والمرتفعات', dunes: 'النفود والكثبان', springs: 'العيون والينابيع',
    natural: 'معالم طبيعية أخرى'
  };
  function mapWords(value) {
    return HailData.normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim().split(/\s+/u).filter(Boolean);
  }

  function placeId(place) {
    const key = JSON.stringify([place.search, place.type, place.coordinates]);
    let first = 2166136261, second = 5381;
    for (let i = 0; i < key.length; i++) {
      const code = key.charCodeAt(i);
      first = Math.imul(first ^ code, 16777619);
      second = Math.imul(second, 33) ^ code;
    }
    return (first >>> 0).toString(36) + '-' + (second >>> 0).toString(36);
  }

  function addCityPlaces(base, managedPlaces, includeHail) {
    const combined = base.map(place => ({...place, categories: [...place.categories]}));
    const byName = new Map();
    for (const place of combined) {
      if (place.type !== 'Point') continue;
      const key = HailData.normalize(place.name);
      const previous = byName.get(key) || [];
      previous.push(place);
      byName.set(key, previous);
    }
    const cityPoints = !includeHail || typeof hailCityPoints === 'undefined' ? [] : hailCityPoints;
    const verifiedPoints = !includeHail || typeof hailVerifiedPoints === 'undefined' ? [] : hailVerifiedPoints;
    for (const [category, name, lon, lat, aliases] of [...cityPoints, ...verifiedPoints]) {
      const key = HailData.normalize(name);
      const matches = byName.get(key) || [];
      const same = matches.find(place => Math.abs(place.coordinates[0][0] - lon) < .001 &&
        Math.abs(place.coordinates[0][1] - lat) < .001);
      const label = cityCategories[category];
      if (same) {
        if (!same.categories.includes(label)) same.categories.push(label);
        if (aliases) same.aliases = aliases;
        continue;
      }
      const place = {name, type: 'Point', coordinates: [[lon, lat]], categories: [label], description: '', aliases};
      combined.push(place);
      matches.push(place);
      byName.set(key, matches);
    }
    const existingNames = new Set(combined.map(place => mapWords(place.name).join(' ').replace(/ة/gu, 'ه')));
    if (includeHail && typeof hailNaturalPlaces !== 'undefined') {
      for (const [category, name, lon, lat, source] of hailNaturalPlaces) {
        const key = mapWords(name).join(' ').replace(/ة/gu, 'ه');
        if (existingNames.has(key)) continue;
        existingNames.add(key);
        const attribution = source === 'OSM' ? 'OpenStreetMap' : 'GeoNames';
        combined.push({
          name, type: 'Point', coordinates: [[lon, lat]], categories: [naturalCategoryLabels[category]],
          description: 'المصدر: ' + attribution + (category === 'faydat' ? ' · تصنيف مبدئي بحسب الاسم.' : '')
        });
      }
    }
    for (const item of managedPlaces) {
      combined.push({name:item.name, managedId:Number(item.id), type:'Point', coordinates:[item.point],
        categories:[item.category || 'أماكن مضافة'], description:item.note});
    }
    return combined;
  }


  const collator = new Intl.Collator('ar',{numeric:true});

  function prepare(base, managed, edits = {}, includeHail = true) {
    const places = addCityPlaces(base,managed,includeHail).sort((a,b)=>collator.compare(a.name,b.name));
    const seen = new Set();
    for (const place of places) {
      place.search = HailData.normalize(place.name);
      const id = place.managedId ? `managed-${place.managedId}` : placeId(place);
      place.id = id;
      for (let suffix = 2; seen.has(place.id); suffix++) place.id = id + '-' + suffix;
      seen.add(place.id);
      const edit = Object.hasOwn(edits,place.id) ? edits[place.id] : null;
      if (edit) {
        place.name = edit.name;
        place.description = edit.description;
        place.categories = edit.categories;
        if (edit.point && place.type === 'Point') place.coordinates = [edit.point];
        place.search = HailData.normalize(place.name);
      }
      place.aliasSearch = HailData.normalize(place.aliases || '');
      place.mapWords = mapWords([place.name,place.aliases,...place.categories].join(' '));
    }
    return places.sort((a,b)=>collator.compare(a.name,b.name));
  }

  return {cityCategories,naturalCategoryLabels,mapWords,prepare};
})();
