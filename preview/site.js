'use strict';
const $ = id => document.getElementById(id);
const pageSize = 24;
const labels = {Point: 'نقطة', LineString: 'مسار'};
const collator = new Intl.Collator('ar', {numeric: true});
let places = [], page = 1, selected, fileRequest = 0;
let initialized = false, loading = false, route = 'home';
let placesById = new Map();
const sections = {home:'home', atlas:'atlas', listing:'catalog', trails:'catalog', place:'detail'};
const titles = {home:document.title, atlas:'خريطة ' + HailRegions.name + ' · دليل السياحة', listing:'أماكن ' + HailRegions.name + ' · دليل السياحة', trails:'مسارات ' + HailRegions.name + ' · دليل السياحة'};
let mapTab = 'search', mapCategory = '';
const mapTabTitles = {search: titles.atlas, saved: 'المحفوظات · دليل السياحة',
  contribute: 'المساهمات · دليل السياحة', more: 'المزيد · دليل السياحة'};
const {cityCategories,naturalCategoryLabels,mapWords} = HailCatalog;
const mapCategories = {
  parks: /^(?:ال)?(?:حديقه|حديقة|حدائق|منتزه|منتزة|منتزهات|متنزه|متنزهات)$/u,
  landmarks: /^(?:ال)?(?:معالم|معلم|اثار|قلعه|قلعة|قصر|متحف|متاحف)$/u,
  lodging: /^(?:ال)?(?:سكن|فندق|فنادق|شقق|منتجع|منتجعات)$/u,
  health: /^(?:ال)?(?:صحه|صحة|مستشفي|مستشفيات|عيادة|عياده|عيادات|صيدلية|صيدليه)$/u,
  shopping: /^(?:ال)?(?:تسوق|سوق|اسواق|مول|متجر|متاجر)$/u,
  restaurants: /^(?:ال)?(?:مطعم|مطاعم)$/u,
  cafes: /^(?:ال)?(?:مقهي|مقاهي|كافيه|كافيهات)$/u,
  dunes: /^(?:ال)?(?:نفود|نفذ|نفد|كثيب|كثبان|رمال|رملي[هة])$/u,
  valleys: /^(?:ال)?(?:شعيب|شعيبه|شعبان|شعاب|وادي|واد|اوديه|اودية)$/u,
  faydat: /^(?:ال)?(?:فيضة|فيضه|فياض)$/u,
  springs: /^(?:ال)?(?:عين|عيون)$/u,
  mountains: /^(?:ال)?(?:جبل|جبال|قمه|قمة)$/u,
  hills: /^(?:ال)?(?:تل|تلال|مرتفع|مرتفعات)$/u,
  natural: /^(?:ال)?(?:طبيعه|طبيعة)$/u,
  trails: /^(?:ال)?(?:مسار|مسارات)$/u
};
const savedPlaces = new Set(readLocalList('hail-saved').filter(item => typeof item === 'string'));
const notes = readLocalList('hail-map-notes').filter(item => typeof item === 'string' ||
  item && typeof item.text === 'string' && Array.isArray(item.point) && item.point.length === 2 &&
  item.point.every(Number.isFinite) && Number.isFinite(item.time));
let notePoint, pickingNote = false;
const atlasMap = createAtlas({initialCenter:HailRegions.point,
  viewKey:HailRegions.key === 'hail' ? 'hail-map-view' : 'hail-map-view-' + HailRegions.key, isSaved: id => savedPlaces.has(id), toggleSaved, nearbyPlaces: () => places, onSelect: renderSelectedCard, onMapPoint(point) {
  if (!pickingNote) return false;
  pickingNote = false;
  setNotePoint(point);
  showMapTab('contribute');
  return true;
}});
const terrainMap = createAtlas({prefix: 'terrain-', terrainLayer: true});

function readLocalList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

function writeLocalList(key, values) {
  try { localStorage.setItem(key, JSON.stringify(values)); return true; }
  catch { return false; }
}

const searchHistoryKey = 'hail-search-history';
let recentSearches = readLocalList(searchHistoryKey)
  .filter(value=>typeof value === 'string' && value.trim()).slice(0,5);

const mapSearchInput = $('map-search');
const mapSearchHistory = $('map-search-history');
const mapSearchBox = mapSearchInput.closest('.map-search');

function hideMapSearchHistory() {
  mapSearchHistory.hidden = true;
}

function openMapSearchHistory() {
  mapSearchHistory.hidden = recentSearches.length === 0;
}

function renderSearchHistory() {
  for (const panel of document.querySelectorAll('[data-search-history]')) {
    const home = panel.closest('.home-search');
    if (home) {
      panel.hidden = !recentSearches.length;
      if (panel.hidden) panel.open = false;
    } else if (!recentSearches.length) hideMapSearchHistory();
    panel.querySelector('ul').replaceChildren(...recentSearches.map(value=>{
      const row = document.createElement('li');
      row.append(button(value,()=>{
        if (home) {
          panel.open = false;
          $('home-search').value = value;
          home.requestSubmit();
        } else {
          hideMapSearchHistory();
          mapSearchInput.value = value;
          rememberSearch(value);
          applyMapSearch();
        }
      }));
      return row;
    }));
  }
}

function rememberSearch(value) {
  const text = value.trim().slice(0,190);
  if (!text || recentSearches[0] === text) return;
  const key = HailData.normalize(text);
  recentSearches = [text,...recentSearches.filter(term=>HailData.normalize(term) !== key)].slice(0,5);
  writeLocalList(searchHistoryKey,recentSearches);
  renderSearchHistory();
}

for (const clear of document.querySelectorAll('[data-clear-history]')) {
  clear.addEventListener('click',()=>{
    recentSearches = [];
    writeLocalList(searchHistoryKey,recentSearches);
    renderSearchHistory();
  });
}
mapSearchInput.addEventListener('focus',openMapSearchHistory);
mapSearchInput.addEventListener('click',openMapSearchHistory);
mapSearchBox.addEventListener('focusout',event=>{
  if (!mapSearchBox.contains(event.relatedTarget)) hideMapSearchHistory();
});
mapSearchBox.addEventListener('keydown',event=>{
  if (event.key === 'Escape' && !mapSearchHistory.hidden) {
    event.preventDefault();
    mapSearchInput.focus();
    hideMapSearchHistory();
  }
});
mapSearchBox.querySelector('[data-region-picker]').addEventListener('focus',hideMapSearchHistory);
mapSearchBox.querySelector('[data-map-region-icon]').addEventListener('pointerdown',hideMapSearchHistory);
document.addEventListener('pointerdown',event=>{
  if (!mapSearchBox.contains(event.target)) hideMapSearchHistory();
});
document.querySelector('.home-search').addEventListener('submit',()=>rememberSearch($('home-search').value));
renderSearchHistory();

const contributionContactKey = 'hail-contribution-contact';
const contactFields = ['displayName','email'];
let savedContact = readLocalList(contributionContactKey);

function fillContributionContact(form) {
  contactFields.forEach((field,index) => {
    form.elements[field].value = typeof savedContact[index] === 'string' ? savedContact[index] : '';
  });
}

function rememberContributionContact(contact) {
  const previous = savedContact;
  savedContact = contactFields.map(field => contact[field]);
  writeLocalList(contributionContactKey,savedContact);
  for (const form of document.querySelectorAll('.place-review-form, #map-note-form')) {
    contactFields.forEach((field,index) => {
      const input = form.elements[field];
      if (input.value === (previous[index] ?? '')) input.value = savedContact[index];
    });
  }
}

function toggleSaved(place) {
  if (savedPlaces.has(place.id)) savedPlaces.delete(place.id);
  else savedPlaces.add(place.id);
  const persisted = writeLocalList('hail-saved', [...savedPlaces]);
  if (!persisted) {
    $('atlas-location').hidden = false;
    $('atlas-location').textContent = 'التخزين في هذا المتصفح غير متاح. التغيير مؤقت.';
  }
}

function renderSaved() {
  const list = $('map-saved-places');
  list.replaceChildren();
  const markers = [];
  for (const id of savedPlaces) {
    const place = placesById.get(id);
    if (!place) continue;
    const row = document.createElement('li');
    markers.push(place);
    row.append(button(place.name, () => atlasMap.focusPlace(place)), ' ', button('إزالة', () => {
      toggleSaved(place);
      atlasMap.refreshSaved();
      renderSaved();
    }));
    list.append(row);
  }
  atlasMap.setSavedView(markers);
  $('map-saved-status').textContent = list.children.length ? 'محفوظة في هذا المتصفح.'
    : savedPlaces.size ? 'الأماكن المحفوظة غير متاحة في البيانات المحمّلة حاليًا.'
      : 'اضغط النجمة بجوار مكان لحفظه هنا.';
}

function pointLabel([lon, lat]) {
  return lat.toFixed(5) + ', ' + lon.toFixed(5);
}

function setNotePoint(point) {
  notePoint = point;
  $('map-note-place').textContent = 'الموقع المحدد: ' + pointLabel(point);
  $('map-note-status').textContent = '';
}

function renderNotes() {
  $('map-notes').replaceChildren(...notes.map(note => {
    const item = document.createElement('li');
    if (typeof note === 'string') {
      item.textContent = note;
      return item;
    }
    const meta = document.createElement('div');
    meta.className = 'map-note-meta';
    const pin = button(pointLabel(note.point), () => {
      showMapTab('search');
      setMapSheet(false);
      atlasMap.centerAt(note.point);
    });
    pin.setAttribute('aria-label', 'اعرض موقع المساهمة ' + pointLabel(note.point));
    const time = document.createElement('time');
    time.dateTime = new Date(note.time).toISOString();
    time.textContent = new Intl.DateTimeFormat('ar-SA', {dateStyle:'medium', timeStyle:'short'}).format(note.time);
    meta.append(pin, time);
    const text = document.createElement('p');
    text.textContent = note.text;
    item.append(meta, text);
    return item;
  }));
}

let communityItems = [], communityRequest = 0, managedPlaces = [], managedCategories = [], placeEdits = {}, baseData;
function renderCommunity() {
  const list = $('map-community-feed');
  const items = communityItems;
  list.replaceChildren(...items.map(item => {
    const place = placesById.get(item.place);
    const row = document.createElement('li');
    const link = document.createElement(place ? 'a' : 'strong');
    if (place) link.href = '#place/' + place.id;
    link.textContent = place?.name || item.name || 'مساهمة على موقع سابق';
    const detail = document.createElement('p');
    detail.textContent = item.kind === 'rating' ? '★ ' + Number(item.value).toLocaleString('ar-SA') + '/٥' : item.value;
    const author = document.createElement('small');
    const state = {pending:'قيد المراجعة', rejected:'مرفوض'}[item.status];
    author.textContent = [item.alias, state].filter(Boolean).join(' · ');
    row.append(link, detail, author);
    if (item.time > 0) {
      const date = new Date(item.time * 1000);
      const time = document.createElement('time');
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat('ar-SA', {dateStyle:'medium', timeStyle:'short'}).format(date);
      row.append(time);
    }
    return row;
  }));
  $('map-community-status').textContent = items.length ? '' : 'لا توجد مساهمات بعد.';
}

async function loadCommunity() {
  const requestId = ++communityRequest;
  $('map-community-status').textContent = 'يجري تحميل المساهمات…';
  try {
    const response = await fetch('./api.php?action=contributions', {cache:'no-store', signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (requestId !== communityRequest) return;
    communityItems = Array.isArray(data.items) ? data.items : [];
    renderCommunity();
  } catch {
    if (requestId === communityRequest) $('map-community-status').textContent = 'تعذّر تحميل التقييمات والتعليقات.';
  }
}

function showMapTab(tab) {
  if (tab !== 'search') pickingNote = false;
  mapTab = tab;
  if (route === 'atlas' && tab !== 'search') HailCommunity.section(tab);
  if (route === 'atlas') document.title = mapTabTitles[tab];
  $('map-note-pick-banner').hidden = !pickingNote;
  for (const item of ['search', 'saved', 'contribute', 'more']) {
    $(`map-${item}-panel`).hidden = item !== tab;
  }
  for (const button of document.querySelectorAll('[data-map-tab]')) {
    if (button.dataset.mapTab === tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (tab === 'saved') renderSaved();
  else atlasMap.setSavedView(null);
  $('atlas').dataset.mapTab = tab;
  if (tab === 'contribute') {
    $('map-local-notes').hidden = !notes.length;
    renderNotes();
    void loadCommunity();
  }
  atlasMap.setVisible(route === 'atlas');
}

function similarWord(a, b) {
  a = a.replace(/^ال/u, '').replace(/ة$/u, 'ه');
  b = b.replace(/^ال/u, '').replace(/ة$/u, 'ه');
  if (a === b || (a.length > 2 && b.startsWith(a))) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, differences = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++differences > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return differences + a.length - i + b.length - j <= 1;
}

function matchesMapCategory(place, key) {
  if (!key) return true;
  if (key === 'trails') return place.type === 'LineString';
  if (key.startsWith('custom:')) return place.categories.includes(key.slice(7));
  if (place.categories.includes(naturalCategoryLabels[key])) return true;
  if (Object.hasOwn(cityCategories, key)) {
    return place.categories.includes(cityCategories[key]) ||
      (place.type === 'Point' && (key === 'parks' || key === 'landmarks') &&
        place.mapWords.some(word => mapCategories[key].test(word)));
  }
  return place.mapWords.some(word => mapCategories[key].test(word));
}

function updateGoogleSearch() {
  const link = $('map-google-search');
  const query = $('map-search').value.trim() ||
    document.querySelector('[data-map-category][aria-pressed="true"]:not([data-map-category=""])')?.textContent.trim();
  link.hidden = !query;
  if (!query) { link.removeAttribute('href'); return; }
  const {latitude, longitude, zoom} = atlasMap.getView();
  link.href = `https://www.google.com/maps/search/${encodeURIComponent(query)}/@${latitude.toFixed(5)},${longitude.toFixed(5)},${zoom}z`;
}
$('map-google-search').addEventListener('click', updateGoogleSearch);

function renderMapSearch() {
  const searchText = $('map-search').value.trim();
  $('atlas').toggleAttribute('data-results-filtered', Boolean(searchText || mapCategory));
  const query = mapWords(searchText);
  $('map-search-clear').hidden = !$('map-search').value;
  const category = Object.keys(mapCategories).find(key => mapCategories[key].test(query[0] || ''));
  const terms = category ? query.slice(1) : query;
  const exactName = query.join(' ');
  const partialName = terms.join(' ');
  const priority = new Map();
  const rows = [];
  for (const place of places) {
    if (!matchesMapCategory(place, mapCategory) || !matchesMapCategory(place, category)) continue;
    if (terms.length) {
      const direct = place.search.includes(partialName) || place.aliasSearch.includes(partialName);
      if (!direct && !terms.every(term => place.mapWords.some(word => similarWord(term, word)))) continue;
      priority.set(place, (place.search === exactName || place.aliasSearch === exactName) ? 0 : direct ? 1 : 2);
    }
    rows.push(place);
  }
  const activeCategory = document.querySelector('[data-map-category][aria-pressed="true"]:not([data-map-category=""])')?.textContent.trim();
  atlasMap.setResults(rows, priority, Boolean(searchText || mapCategory), searchText || '', activeCategory || '');
  updateGoogleSearch();
  const notice = $('atlas-data-status');
  notice.replaceChildren();
  if (!places.length) {
    const link = document.createElement('a');
    link.href = '#listing';
    link.textContent = 'أدوات بيانات الأماكن';
    notice.append(loading ? 'يجري تحميل الأماكن… ' : 'لا تتوفر بيانات الأماكن حاليًا. ', link);
  }
}

function navigate(hash) {
  if (location.hash !== hash) history.pushState(null, '', hash);
  renderRoute(true);
}

function renderRoute(scroll = false) {
  const [name, id] = location.hash.slice(1).split('/');
  const previousRoute = route;
  route = Object.hasOwn(sections, name) ? name : 'home';
  for (const section of new Set(Object.values(sections))) {
    $(section).hidden = section !== sections[route];
  }
  for (const link of document.querySelectorAll('.mobile-nav a, .desktop-nav a')) {
    if (link.hash === '#' + route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.body.dataset.page = route;
  HailCommunity.section(route === 'atlas' && mapTab !== 'search' && previousRoute === 'atlas' ? mapTab : route);
  if (route === 'atlas') showMapTab(previousRoute === 'atlas' ? mapTab : 'search');
  else atlasMap.setVisible(false);
  if (route !== 'place') terrainMap.setVisible(false);
  if (route !== 'atlas') document.title = titles[route] || 'تفاصيل المكان · دليل السياحة';
  if (route === 'listing' || route === 'trails') {
    $('type-filter').hidden = route === 'trails';
    render();
  }
  if (route === 'atlas') renderMapSearch();
  if (route === 'place') renderDetails(placesById.get(id), scroll);
  if (scroll) window.scrollTo(0, 0);
}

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
  const type = route === 'trails' ? 'LineString' : $('type').value;
  const rows = places.filter(place => (!search || place.search.includes(search) || place.aliasSearch.includes(search)) &&
    (!category || place.categories.includes(category)) && (!type || type === place.type));
  const trails = route === 'trails';
  $('listing').textContent = (trails ? 'مسارات ' : 'أماكن ') + HailRegions.name;
  $('catalog-intro').textContent = trails
    ? 'تصفّح المسارات، واعرض شكلها وطولها التقريبي.'
    : 'ابحث عن مكان بالاسم أو تصفّح الأماكن حسب القسم.';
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
    const link = document.createElement('a');
    link.href = '#place/' + place.id;
    link.textContent = place.name;
    heading.append(link);
    const categoryList = document.createElement('p');
    categoryList.textContent = place.categories.join(' · ');
    if (trails) {
      categoryList.append(document.createTextNode(' · ' + routeLength(place)));
    }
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
  baseData = data;
  places = HailCatalog.prepare(data.places,managedPlaces,placeEdits,HailRegions.key === 'hail');
  placesById = new Map(places.map(place=>[place.id,place]));
  atlasMap.setResults(places);
  const categories = [...new Set([...places.flatMap(place => place.categories), ...managedCategories])].sort(collator.compare);
  $('category').replaceChildren(new Option('جميع الأقسام', ''), ...categories.map(name => new Option(name, name)));
  $('search').value = '';
  $('type').value = '';
  $('export').disabled = !places.length;
  page = 1;
  renderRoute();
}

function renderSelectedCard(place) {
  const card = $('map-selected-card');
  card.hidden = !place;
  if (!place) {
    if ($('atlas').dataset.sheetMode === 'compact') setMapSheet(true);
    return;
  }
  showMapTab('search');
  setMapSheet('compact');
  $('map-sheet-content').scrollTop = 0;
  $('map-selected-name').textContent = place.name;
  $('map-selected-category').textContent = place.categories.join(' · ');
  const description = $('map-selected-description');
  description.textContent = place.description.length > 180 ? place.description.slice(0, 180) + '…' : place.description;
  description.hidden = !place.description;
  $('map-selected-more').href = '#place/' + place.id;
  renderReviews($('map-selected-reviews'), place);
}

function renderReviews(container, place, expanded = false) {
  const key = 'hail-review-' + place.id;
  const reviews = $('place-reviews-template').content.firstElementChild.cloneNode(true);
  const form = reviews.querySelector('form');
  fillContributionContact(form);
  const ratingInput = form.elements.rating;
  const commentInput = form.elements.comment;
  const status = reviews.querySelector('[role="status"]');
  const summary = reviews.querySelector('.review-summary');
  const list = reviews.querySelector('.place-comments');
  const count = new Intl.NumberFormat('ar-SA');
  reviews.open = expanded;
  function read() {
    const [rating, ...comments] = readLocalList(key);
    return {rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0,
      comments: comments.filter(comment => typeof comment === 'string')};
  }
  let server = location.protocol === 'file:' ? false : null;
  let shared = null;
  function render() {
    const {rating, comments, total, average, pending = [], commentAuthors = [], pendingAuthors = []} = shared || read();
    ratingInput.value = rating ? String(rating) : '';
    summary.textContent = rating || comments.length || pending.length || total
      ? `· ${average != null ? '★ ' + count.format(average) + '/٥ · ' : rating ? '★ ' + count.format(rating) + '/٥ · ' : ''}${count.format(comments.length)} تعليق` : '';
    list.replaceChildren(...comments.map((comment, index) => {
      const item = document.createElement('li');
      item.textContent = [commentAuthors[index], comment].filter(Boolean).join(' · ');
      return item;
    }), ...pending.map((comment,index) => {
      const item = document.createElement('li');
      item.textContent = ['قيد المراجعة',pendingAuthors[index],comment].filter(Boolean).join(' · ');
      return item;
    }));
  }

  async function reviewRequest(change) {
    const response = await fetch('./api.php?action=review&place=' + encodeURIComponent(place.id), change ? {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({place: place.id, name:place.name, ...change})
    } : {cache: 'no-store'});
    if (!change && response.status === 404) { server = false; return; }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر تحميل التقييمات.');
    server = true;
    shared = data;
    reviews.querySelector('.muted').textContent = 'التقييمات والتعليقات مشتركة في دليل السياحة.';
    render();
  }

  async function save(change) {
    const publish = form.querySelector('button[type="submit"]');
    publish.disabled = true;
    try {
      if (server === null) await reviewRequest();
      if (server) {
        const snapshot = await HailCommunity.get();
        await reviewRequest({...change, proof:snapshot?.proof, website:form.elements.website.value});
      }
      else {
        const {rating, comments} = read();
        const comment = [change.displayName,change.comment].filter(Boolean).join(' · ');
        const value = [change.rating ?? rating, ...(change.comment ? [comment] : []), ...comments];
        if (!writeLocalList(key, value)) throw new Error('تعذر الحفظ في هذا المتصفح.');
      }
      rememberContributionContact(change);
      if (change.comment) commentInput.value = '';
      status.textContent = change.comment
        ? server ? (change.rating ? 'حُفظ تقييمك وأُرسل تعليقك للمراجعة.' : 'أُرسل تعليقك للمراجعة.') : 'حُفظت مساهمتك على هذا الجهاز.'
        : 'حُفظ تقييمك.';
      render();
    } catch (error) { status.textContent = error.message; }
    finally { publish.disabled = false; }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const rating = Number(ratingInput.value);
    const comment = commentInput.value.trim();
    if (!rating && !comment) {
      status.textContent = 'اختر تقييمًا أو اكتب تعليقًا.';
      return;
    }
    void save({
      ...(rating ? {rating} : {}),
      ...(comment ? {comment} : {}),
      displayName:form.elements.displayName.value.trim(),
      email:form.elements.email.value.trim()
    });
  });
  reviews.addEventListener('toggle', () => {
    if (reviews.open && server === null) void reviewRequest().catch(error => { status.textContent = error.message; });
  });
  render();
  container.replaceChildren(reviews);
}

function routeLength(place) {
  const rad = Math.PI / 180;
  let km = 0;
  for (let i = 1; i < place.coordinates.length; i++) {
    const [lon, lat] = place.coordinates[i];
    const [prevLon, prevLat] = place.coordinates[i - 1];
    const h = Math.sin((lat - prevLat) * rad / 2) ** 2 +
      Math.cos(lat * rad) * Math.cos(prevLat * rad) * Math.sin((lon - prevLon) * rad / 2) ** 2;
    km += 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
  }
  return `${km.toLocaleString('ar-SA', {maximumFractionDigits: 1})} كم تقريبًا`;
}

function renderDetails(place, focus) {
  selected = place;
  $('detail-content').hidden = !place;
  $('detail-message').hidden = Boolean(place);
  if (!place) {
    terrainMap.setVisible(false);
    $('detail-name').textContent = 'تفاصيل المكان';
    $('detail-back').href = '#listing';
    $('detail-back').textContent = 'تصفّح الأماكن وأدوات البيانات';
    $('detail-message').textContent = loading || !initialized ? 'يجري تحميل تفاصيل المكان…'
      : 'لم يظهر المكان في البيانات الحالية. إذا كان من ملف محلي، افتح الملف من صفحة الأماكن.';
    return;
  }
  const trail = place.type === 'LineString';
  $('detail-back').href = trail ? '#trails' : '#listing';
  $('detail-back').textContent = trail ? 'جميع المسارات' : 'جميع الأماكن';
  document.title = place.name + ' · دليل السياحة';
  $('detail-name').textContent = place.name;
  $('detail-category').textContent = `${labels[place.type]} · ${place.categories.join(' · ')}`;
  $('detail-description').textContent = place.description;
  $('detail-description').hidden = !place.description;
  $('detail-length').hidden = !trail;
  $('detail-length').textContent = trail ? 'طول المسار: ' + routeLength(place) : '';
  const [lon, lat] = place.coordinates[0];
  $('detail-coordinates').textContent = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  $('external-map').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(`${lat},${lon}`);
  if (focus) $('detail-name').focus({preventScroll: true});
  const nearby = atlasMap.nearestPlaces(place,places,5);
  $('detail-nearby').hidden = !nearby.length;
  $('detail-nearby-more').hidden = nearby.length < 5;
  $('detail-nearby-list').replaceChildren(...nearby.slice(0,4).map(item=>{
    const row = document.createElement('li');
    const link = document.createElement('a');
    const distance = document.createElement('small');
    link.href = '#place/' + item.place.id;
    link.textContent = item.place.name;
    distance.textContent = atlasMap.formatDistance(item.meters);
    row.append(link,distance);
    return row;
  }));
  renderReviews($('detail-reviews'), place, true);
  setDetailView(true);
}

function setDetailView(terrain) {
  if (!selected || route !== 'place') return;
  $('terrain-panel').hidden = !terrain;
  $('map').hidden = terrain;
  $('show-terrain').setAttribute('aria-pressed', String(terrain));
  $('show-map').setAttribute('aria-pressed', String(!terrain));
  if (terrain) {
    terrainMap.showTerrain(selected);
    terrainMap.setVisible(true);
  } else {
    terrainMap.setVisible(false);
    drawMap();
  }
}

function drawMap() {
  const canvas = $('map');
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
  initialized = true;
  loading = false;
  load(data);
  $('atlas-region-status').textContent = '';
  if (route === 'atlas' && mapTab === 'contribute' && communityItems.length) renderCommunity();
  const format = number => number.toLocaleString('ar-SA-u-nu-arab');
  $('status').textContent = `تم تحميل ${format(data.places.length)} سجلًا · دُمج ${format(data.merged)} · تعذرت قراءة ${format(data.skipped)}.`;
}

async function loadSource() {
  const request = ++fileRequest;
  loading = true;
  if (route === 'atlas') renderMapSearch();
  const button = $('load-source');
  button.disabled = true;
  $('status').textContent = 'يجري جلب بيانات ' + HailRegions.name + ' من الخريطة الأصلية…';
  try {
    const source = HailRegions.source;
    const response = await fetch(source, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error();
    const file = await response.blob();
    if (file.size > HailData.maxSize) throw new Error();
    const contents = await file.text();
    if (request === fileRequest) showImport(HailData.readKml(contents));
  } catch {
    if (request === fileRequest) {
      loading = false;
      initialized = true;
      if (route === 'place' || route === 'atlas') renderRoute();
      $('atlas-region-status').textContent = 'تعذّر تحميل بيانات ' + HailRegions.name + '؛ حاول مجددًا من أدوات البيانات.';
      $('status').textContent = 'تعذر جلب بيانات الخريطة. افتح أدوات البيانات لإعادة المحاولة أو لاختيار الملف من جهازك.';
      document.querySelector('.data-tools').open = true;
    }
  } finally {
    button.disabled = false;
  }
}

$('source-download').href = HailRegions.source;
$('load-source').addEventListener('click', loadSource);
function focusPlace(place) {
  $('search').value = '';
  $('category').value = '';
  $('type').value = '';
  $('map-search').value = '';
  setMapCategory('');
  mapTab = 'search';
  navigate('#atlas');
  atlasMap.focusPlace(place);
}

$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  if (!file) return;
  const request = ++fileRequest;
  loading = false;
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
  const data = places.map(({search, id, mapWords, ...place}) => place);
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
$('focus-map').addEventListener('click', () => focusPlace(selected));
$('detail-nearby-more').addEventListener('click',()=>{
  if (!selected) return;
  if ($('map-viewport').getAttribute('aria-pressed') === 'true') $('map-viewport').click();
  focusPlace(selected);
  setMapSheet(true);
});
$('show-terrain').addEventListener('click', () => setDetailView(true));
$('show-map').addEventListener('click', () => setDetailView(false));
$('theme').addEventListener('click', () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
});
function setMapCategory(value) {
  mapCategory = value;
  for (const chip of document.querySelectorAll('[data-map-category]')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.mapCategory === value));
  }
}

function setMapSheet(state) {
  const mode = state === true ? 'expanded' : state === false ? 'collapsed' : state;
  const expanded = mode === 'expanded';
  const atlas = $('atlas');
  atlas.dataset.sheetMode = mode;
  atlas.toggleAttribute('data-sheet-expanded', expanded);
  $('map-sheet-content').hidden = mode === 'collapsed';
  $('map-sheet-results').hidden = !expanded;
  const toggle = $('map-sheet-toggle');
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.textContent = expanded ? 'طي القائمة' : 'عرض القائمة';
}

function lowerSheet() {
  const hasPlace = !$('map-selected-card').hidden;
  setMapSheet($('atlas').dataset.sheetMode === 'expanded' && hasPlace ? 'compact' : false);
}
$('map-sheet-toggle').addEventListener('click', () => {
  if ($('atlas').dataset.sheetMode === 'expanded') lowerSheet();
  else setMapSheet(true);
});

const sheet = $('map-sheet-content');
for (const area of [$('map-sheet-grip'), $('map-sheet-header'), sheet]) {
  let gesture;
  area.addEventListener('touchstart', event => {
    const touch = event.touches[0];
    gesture = event.touches.length === 1 && (area !== sheet || sheet.scrollTop <= 0)
      ? [touch.clientX, touch.clientY] : null;
  }, {passive: true});
  area.addEventListener('touchend', event => {
    const touch = event.changedTouches[0];
    if (!gesture || !touch) return;
    const dx = touch.clientX - gesture[0], dy = touch.clientY - gesture[1];
    gesture = null;
    if (Math.abs(dy) < 45 || Math.abs(dy) <= Math.abs(dx) * 1.2) return;
    if (dy < 0) setMapSheet(true);
    else lowerSheet();
  }, {passive: true});
  area.addEventListener('touchcancel', () => { gesture = null; });
}
setMapSheet(true);
function applyMapSearch() {
  setMapSheet(true);
  atlasMap.clearSelection();
  renderMapSearch();
}

mapSearchInput.addEventListener('input',()=>{
  hideMapSearchHistory();
  applyMapSearch();
});
$('map-search').addEventListener('change', () => {
  const value = $('map-search').value;
  rememberSearch(value);
  if (value.trim()) HailCommunity.metric('search');
});
$('map-search').addEventListener('keydown', event=>{
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    rememberSearch(event.currentTarget.value);
    hideMapSearchHistory();
  }
});
$('map-search-clear').addEventListener('click', () => {
  const search = $('map-search');
  search.value = '';
  search.focus();
  applyMapSearch();
});
$('locate-atlas').addEventListener('click', () => {
  showMapTab('search');
  setMapSheet(true);
});
document.querySelector('.map-categories').addEventListener('click', event => {
  const chip = event.target.closest('[data-map-category]');
  if (!chip) return;
  const key = chip.dataset.mapCategory === mapCategory ? '' : chip.dataset.mapCategory;
  setMapCategory(key);
  applyMapSearch();
  if (Object.hasOwn(cityCategories, key) || key.startsWith('custom:')) atlasMap.frameResults();
});
for (const service of document.querySelectorAll('[data-map-service]')) {
  service.addEventListener('click', () => showMapTab(service.dataset.mapService));
}
for (const item of document.querySelectorAll('[data-map-tab]')) {
  item.addEventListener('click', () => showMapTab(item.dataset.mapTab));
}
$('map-note-pick').addEventListener('click', () => {
  showMapTab('search');
  setMapSheet(false);
  pickingNote = true;
  $('map-note-pick-banner').hidden = false;
  $('atlas-points').focus({preventScroll: true});
});
$('map-note-pick-cancel').addEventListener('click', () => showMapTab('contribute'));
$('map-note-gps').addEventListener('click', () => {
  if (!navigator.geolocation || !isSecureContext) {
    $('map-note-status').textContent = 'تحديد الموقع يحتاج HTTPS. يمكنك اختيار المكان من الخريطة.';
    return;
  }
  $('map-note-gps').disabled = true;
  navigator.geolocation.getCurrentPosition(({coords}) => {
    $('map-note-gps').disabled = false;
    setNotePoint([coords.longitude, coords.latitude]);
  }, () => {
    $('map-note-gps').disabled = false;
    $('map-note-status').textContent = 'تعذر تحديد موقعك. حدد المكان على الخريطة.';
  }, {enableHighAccuracy: true, timeout: 12000});
});
$('map-add-place').addEventListener('click', () => {
  const panel = $('map-place-proposal');
  panel.hidden = !panel.hidden;
  $('map-add-place').setAttribute('aria-expanded', String(!panel.hidden));
  if (!panel.hidden) $('map-proposal-name').focus();
});
fillContributionContact($('map-note-form'));
$('map-note-form').addEventListener('submit', async event => {
  event.preventDefault();
  const name = $('map-proposal-name').value.trim();
  const note = $('map-note').value.trim();
  const message = $('map-note-status');
  if (!name) return;
  if (!notePoint) { message.textContent = 'حدد الموقع أولًا.'; return; }
  const form = event.currentTarget;
  const send = form.querySelector('button[type="submit"]');
  const contact = {displayName:form.elements.displayName.value.trim(), email:form.elements.email.value.trim()};
  send.disabled = true;
  try {
    const snapshot = await HailCommunity.get();
    const response = await fetch('./api.php?action=proposal', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name, note, point:notePoint, region:HailRegions.key, proof:snapshot?.proof,
        website:form.elements.website.value, ...contact}), signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error((await response.json()).error || 'تعذّر إرسال الاقتراح.');
    rememberContributionContact(contact);
    $('map-proposal-name').value = '';
    $('map-note').value = '';
    notePoint = undefined;
    $('map-note-place').textContent = '';
    message.textContent = 'أُرسل المكان للمراجعة.';
    void loadCommunity();
  } catch (error) { message.textContent = error.message || 'تعذّر إرسال الاقتراح.'; }
  finally { send.disabled = false; }
});

document.addEventListener('click', event => {
  const toggle = event.target.closest('.contact-toggle');
  if (toggle) toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded') !== 'true'));
});

const homeQuery = new URLSearchParams(location.search);
const linkedMapSearch = homeQuery.get('map-search');
const linkedCategory = homeQuery.get('category');
if (!location.hash && homeQuery.get('view') === 'atlas') {
  history.replaceState(null, '', location.pathname + location.search + '#atlas');
}
if (location.hash === '#atlas') {
  if (linkedMapSearch) $('map-search').value = linkedMapSearch.slice(0, 190);
  if (linkedCategory && Object.hasOwn(mapCategories, linkedCategory)) setMapCategory(linkedCategory);
}
window.addEventListener('hashchange', () => { page = 1; renderRoute(true); });
load({places: []});
if (/^https?:$/.test(location.protocol)) {
  void HailCommunity.get().then(data => {
    if (!data) return;
    placeEdits = data.placeEdits || {};
    managedPlaces = Array.isArray(data.places) ? data.places.filter(place=>(place.region || 'hail') === HailRegions.key) : [];
    managedCategories = Array.isArray(data.categories) ? data.categories : [];
    const chips = document.querySelector('.map-categories');
    for (const category of managedCategories) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.dataset.mapCategory = 'custom:' + category;
      chip.setAttribute('aria-pressed','false');
      chip.textContent = category;
      chips.append(chip);
      const link = document.createElement('a');
      const label = document.createElement('strong');
      link.href = HailRegions.scoped('./?' + new URLSearchParams({category:chip.dataset.mapCategory}) + '#atlas');
      label.textContent = category;
      link.append(label);
      document.querySelector('.home-category-grid').append(link);
    }
    if (location.hash === '#atlas' && linkedCategory?.startsWith('custom:') &&
        managedCategories.includes(linkedCategory.slice(7))) {
      setMapCategory(linkedCategory);
    }
    if (managedPlaces.length || managedCategories.length || Object.keys(placeEdits).length) load(baseData);
  });
}
if (/^https?:$/.test(location.protocol)) loadSource();
else {
  initialized = true;
  if (route === 'place') renderRoute();
  $('status').textContent = 'افتح أدوات البيانات واختر ملف KML أو JSON من جهازك.';
  document.querySelector('.data-tools').open = true;
}
