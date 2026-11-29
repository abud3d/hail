'use strict';
const HailData = (() => {
  const format = 'hail-preview-v1';
  const maxSize = 25_000_000;
  const normalize = text => text.normalize('NFKC').toLowerCase()
    .replace(/[أإآٱ]/gu, 'ا').replace(/ى/gu, 'ي').replace(/[ـ\p{M}]/gu, '')
    .trim().replace(/\s+/gu, ' ');

  function point(lon, lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      throw new Error('إحداثيات غير صالحة.');
    }
    return [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
  }

  function parseCoordinates(text) {
    return text.trim().split(/\s+/u).map(tuple => {
      const [lon, lat] = tuple.split(',');
      if (!lon?.trim() || !lat?.trim()) throw new Error('إحداثيات ناقصة.');
      return point(Number(lon), Number(lat));
    });
  }

  function unique(records) {
    const names = new Map(), geometries = new Map(), entries = new Map();
    let merged = 0;
    for (const place of records) {
      const name = normalize(place.name);
      const geometry = JSON.stringify([place.type, place.coordinates]);
      names.set(name, (names.get(name) ?? 0) + 1);
      geometries.set(geometry, (geometries.get(geometry) ?? 0) + 1);
      const key = JSON.stringify([name, geometry]);
      const old = entries.get(key);
      if (old) {
        old.categories = [...new Set([...old.categories, ...place.categories])];
        if (place.description.length > old.description.length) old.description = place.description;
        merged++;
      } else {
        entries.set(key, place);
      }
    }
    return {format, places: [...entries.values()], merged,
      matchingNames: [...names.values()].filter(n => n > 1).length,
      matchingGeometry: [...geometries.values()].filter(n => n > 1).length};
  }

  function readKml(text) {
    if (/<!DOCTYPE/i.test(text)) throw new Error('تعريفات XML الخارجية غير مدعومة.');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.documentElement.localName !== 'kml' || doc.querySelector('parsererror')) {
      throw new Error('ملف KML غير صالح.');
    }
    const children = (node, type) => [...node.children].filter(child => child.localName === type);
    const value = (node, type) => children(node, type)[0]?.textContent.trim() ?? '';
    const records = [];
    let skipped = 0;
    for (const item of doc.getElementsByTagNameNS('*', 'Placemark')) {
      try {
        const shapes = [...children(item, 'Point'), ...children(item, 'LineString')];
        if (shapes.length !== 1 || children(item, 'MultiGeometry').length || children(item, 'Polygon').length) throw new Error();
        const shape = shapes[0];
        const coordinates = parseCoordinates(value(shape, 'coordinates'));
        if (shape.localName === 'Point' ? coordinates.length !== 1 : coordinates.length < 2) throw new Error();
        const folders = [];
        for (let node = item.parentElement; node; node = node.parentElement) {
          if (node.localName === 'Folder') folders.unshift(value(node, 'name') || 'عام');
        }
        const raw = value(item, 'description');
        const plain = raw.replace(/<[^>]*>/gu, ' ').trim();
        records.push({
          name: value(item, 'name').slice(0, 190) || 'موقع بلا اسم',
          type: shape.localName,
          coordinates,
          categories: [folders.join(' › ') || 'عام'],
          description: plain.slice(0, 10000),
        });
      } catch {
        skipped++;
      }
    }
    return {...unique(records), skipped};
  }

  function readJson(text) {
    const data = JSON.parse(text);
    if (data?.format !== format || !Array.isArray(data.places) || data.places.length > 50000) {
      throw new Error('استخدم JSON المصدر من معاينة دليل حائل.');
    }
    const records = data.places.map(place => {
      if (!place || typeof place.name !== 'string' || !place.name.trim() || place.name.length > 190 ||
          typeof place.description !== 'string' || place.description.length > 10000 ||
          !Array.isArray(place.categories) || !place.categories.length ||
          !place.categories.every(category => typeof category === 'string' && category.trim()) ||
          !Array.isArray(place.coordinates) ||
          !(place.type === 'Point' && place.coordinates.length === 1 ||
            place.type === 'LineString' && place.coordinates.length >= 2)) {
        throw new Error('بيانات أحد المواقع غير صالحة.');
      }
      const coordinates = place.coordinates.map(tuple => {
        if (!Array.isArray(tuple) || tuple.length !== 2) throw new Error('إحداثيات غير صالحة.');
        return point(...tuple);
      });
      return {name: place.name, description: place.description, categories: place.categories, type: place.type, coordinates};
    });
    return {...unique(records), skipped: 0};
  }

  return {format, maxSize, normalize, readKml, readJson};
})();
