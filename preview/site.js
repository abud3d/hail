'use strict';
const $ = id => document.getElementById(id);
const pageSize = 24;
const labels = {Point: 'نقطة', LineString: 'مسار'};
const collator = new Intl.Collator('ar', {numeric: true});
let places = [], page = 1, selected, fileRequest = 0;
const atlasMap = createAtlas(showDetails);

function button(text, handler) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = text;
  node.addEventListener('click', handler);
  return node;
}

function render() {
  const search = HailData.normalize($('search').value);
  const category = $('category').value;
  const type = $('type').value;
  const rows = places.filter(place => (!search || place.search.includes(search)) &&
    (!category || place.categories.includes(category)) && (!type || type === place.type));
  atlasMap.setResults(rows);
  if ($('sort').value === 'desc') rows.reverse();
  const total = Math.max(1, Math.ceil(rows.length / pageSize));
  page = Math.min(page, total);
  const cards = document.createDocumentFragment();
  for (const place of rows.slice((page - 1) * pageSize, page * pageSize)) {
    const article = document.createElement('article');
    const typeLabel = document.createElement('p');
    typeLabel.className = 'type';
    typeLabel.textContent = labels[place.type];
    const heading = document.createElement('h3');
    heading.append(button(place.name, () => showDetails(place)));
    const categoryList = document.createElement('p');
    categoryList.textContent = place.categories.join(' · ');
    article.append(typeLabel, heading, categoryList, button('أظهر على الخريطة', () => focusPlace(place)));
    cards.append(article);
  }
  $('cards').replaceChildren(cards);
  $('count').textContent = places.length ? `${rows.length.toLocaleString('ar-SA-u-nu-arab')} نتيجة من ${places.length.toLocaleString('ar-SA-u-nu-arab')}` : '';
  $('pages').hidden = total === 1;
  $('prev').disabled = page === 1;
  $('next').disabled = page === total;
  $('page').textContent = `${page.toLocaleString('ar-SA-u-nu-arab')} من ${total.toLocaleString('ar-SA-u-nu-arab')}`;
}

function load(data) {
  places = data.places.map(place => ({...place, search: HailData.normalize(place.name)}))
    .sort((a, b) => collator.compare(a.name, b.name));
  const categories = [...new Set(places.flatMap(place => place.categories))].sort(collator.compare);
  $('category').replaceChildren(new Option('جميع الأقسام', ''), ...categories.map(name => new Option(name, name)));
  $('search').value = '';
  $('type').value = '';
  $('export').disabled = !places.length;
  page = 1;
  render();
}

function showDetails(place) {
  selected = place;
  $('detail-name').textContent = place.name;
  $('detail-category').textContent = `${labels[place.type]} · ${place.categories.join(' · ')}`;
  $('detail-description').textContent = place.description;
  const [lon, lat] = place.coordinates[0];
  $('detail-coordinates').textContent = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  $('external-map').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${lat},${lon}`);
  $('map').hidden = true;
  $('show-map').textContent = 'عرض الرسم الجغرافي';
  $('detail').showModal();
}

function drawMap() {
  const canvas = $('map');
  canvas.hidden = !canvas.hidden;
  $('show-map').textContent = canvas.hidden ? 'عرض الرسم الجغرافي' : 'إخفاء الرسم الجغرافي';
  if (canvas.hidden) return;
  const ctx = canvas.getContext('2d');
  const {width, height} = canvas;
  ctx.clearRect(0, 0, width, height);
  const coordinates = selected.coordinates;
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const [lon, lat] of coordinates) {
    minLon = Math.min(lon, minLon); maxLon = Math.max(lon, maxLon);
    minLat = Math.min(lat, minLat); maxLat = Math.max(lat, maxLat);
  }
  const horizontal = Math.max(0.01, Math.cos((minLat + maxLat) * Math.PI / 360));
  const scale = Math.min((width - 64) / Math.max(1e-8, horizontal * (maxLon - minLon)),
    (height - 64) / Math.max(1e-8, maxLat - minLat));
  ctx.lineWidth = 4;
  ctx.strokeStyle = ctx.fillStyle = '#286b58';
  ctx.beginPath();
  for (const [i, [lon, lat]] of coordinates.entries()) {
    const x = width / 2 + (lon - (minLon + maxLon) / 2) * horizontal * scale;
    const y = height / 2 - (lat - (minLat + maxLat) / 2) * scale;
    if (coordinates.length === 1) ctx.arc(x, y, 9, 0, Math.PI * 2);
    else if (!i) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (coordinates.length === 1) ctx.fill();
  else ctx.stroke();
}

function showImport(data) {
  load(data);
  const format = number => number.toLocaleString('ar-SA-u-nu-arab');
  $('status').textContent = `تم تحميل ${format(data.places.length)} سجلًا · دُمج ${format(data.merged)} · تعذرت قراءة ${format(data.skipped)}.`;
}

async function loadSource() {
  const request = ++fileRequest;
  const button = $('load-source');
  button.disabled = true;
  $('status').textContent = 'يجري جلب بيانات حائل من الخريطة الأصلية…';
  try {
    const source = $('source-download').href;
    const response = await fetch(source, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error();
    const file = await response.blob();
    if (file.size > HailData.maxSize) throw new Error();
    const contents = await file.text();
    if (request === fileRequest) showImport(HailData.readKml(contents));
  } catch {
    if (request === fileRequest) {
      $('status').textContent = 'تعذر جلب بيانات الخريطة. افتح أدوات البيانات لإعادة المحاولة أو لاختيار الملف من جهازك.';
      document.querySelector('.data-tools').open = true;
    }
  } finally {
    button.disabled = false;
  }
}

$('load-source').addEventListener('click', loadSource);
$('open-atlas').addEventListener('click', () => {
  setAtlasOpen($('atlas').hidden);
});

function setAtlasOpen(open) {
  const atlas = $('atlas');
  const button = $('open-atlas');
  atlas.hidden = !open;
  button.setAttribute('aria-expanded', String(!atlas.hidden));
  button.textContent = atlas.hidden ? 'افتح الخريطة' : 'إخفاء الخريطة';
  atlasMap.setVisible(!atlas.hidden);
  if (atlas.hidden) return;
  atlas.scrollIntoView({block: 'start'});
}

function focusPlace(place) {
  if ($('atlas').hidden) setAtlasOpen(true);
  atlasMap.focusPlace(place);
  $('atlas-view').scrollIntoView({block: 'nearest'});
}

$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  if (!file) return;
  const request = ++fileRequest;
  $('status').textContent = 'تجري قراءة الملف محليًا…';
  try {
    if (file.size > HailData.maxSize) throw new Error('الحد الأقصى لحجم الملف 25 ميغابايت.');
    const contents = await file.text();
    if (request !== fileRequest) return;
    const data = /\.json$/i.test(file.name) ? HailData.readJson(contents) : HailData.readKml(contents);
    showImport(data);
  } catch (error) {
    if (request === fileRequest) $('status').textContent = error.message;
  } finally {
    if (request === fileRequest) $('file').value = '';
  }
});

$('export').addEventListener('click', () => {
  const data = places.map(({search, ...place}) => place);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify({format: HailData.format, places: data})], {type: 'application/json'}));
  link.download = 'hail-preview.json';
  link.click();
  const address = link.href;
  setTimeout(() => URL.revokeObjectURL(address), 1000);
});
for (const id of ['search', 'category', 'type', 'sort']) {
  $(id).addEventListener('input', () => { page = 1; render(); });
}
$('prev').addEventListener('click', () => { page--; render(); $('listing').scrollIntoView(); });
$('next').addEventListener('click', () => { page++; render(); $('listing').scrollIntoView(); });
$('close').addEventListener('click', () => $('detail').close());
$('focus-map').addEventListener('click', () => {
  $('detail').close();
  focusPlace(selected);
});
$('show-map').addEventListener('click', drawMap);
$('theme').addEventListener('click', () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
});
load({places: []});
if (/^https?:$/.test(location.protocol)) loadSource();
else {
  $('status').textContent = 'افتح أدوات البيانات واختر ملف KML أو JSON من جهازك.';
  document.querySelector('.data-tools').open = true;
}

if (location.hash === '#atlas') setAtlasOpen(true);
window.addEventListener('hashchange', () => {
  if (location.hash === '#atlas' && $('atlas').hidden) setAtlasOpen(true);
});
