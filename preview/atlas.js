'use strict';

function createAtlas({prefix = '', terrainLayer = false, initialCenter = [41.69,27.52], viewKey = "hail-map-view", isSaved, toggleSaved, nearbyPlaces, onSelect, onMapPoint, onRouteSelect} = {}) {
  const element = id => document.getElementById(prefix + id);
  const view = element('atlas-view');
  const canvas = element('atlas-points');
  const tiles = element('atlas-tiles');
  const surface = view.querySelector('.map-driving-surface');
  const ctx = canvas.getContext('2d');
  const size = 256;
  const images = new Map();
  const presenceMarkers = new Map();
  let results = [], visible = false, zoom = terrainLayer ? 8 : 13, hits = [];
  const list = element('atlas-places');
  const more = element('atlas-more');
  const status = element('atlas-location');
  const locate = element('locate-atlas');
  const pointers = new Map();
  let drag, pinch;
  const directions = element('map-place-directions');
  const compass = element('map-navigation-north');
  const credit = element('atlas-credit');
  let layer = terrainLayer ? 'terrain' : 'auto';
  // Esri Wayback release IDs, not local capture dates.
  const wayback = {
    'wayback-recent': ['3692', '83b1b21c156f4c62a6dc0d90b088879c'],
    'wayback-older': ['16453', '356472a9dc3942a28c6c0ad2294d0751']
  };
  let viewportOnly = false, searching = false, searchText = '', categoryLabel = '', priority = new Map();
  const format = new Intl.NumberFormat('ar-SA', {maximumFractionDigits: 1});
  const listPage = 30;
  let position, selected, inView = [], shown = 0;
  let center = project(initialCenter);
  let routePoints = [], routeAlternatives = [], routeHits = [], primaryPixels = [], routeProfile, routes = [], routeRequest = 0, savedView = '';
  let savedMarkers = null, searchView, watchId, following = false, heading = 0, rotation = 0, northUp = false;
  let compassActive = false, compassRequest = 0;
  const resultsFor = places => places.map(place => ({place, points: place.coordinates.map(project)}));
  if (!prefix) {
    try {
      const last = JSON.parse(localStorage.getItem(viewKey));
      if (last?.center?.length === 2 && last.center.every(n => Number.isFinite(n) && n >= 0 && n <= 1) &&
          Number.isInteger(last.zoom) && last.zoom >= 1 && last.zoom <= 19) {
        center = last.center;
        zoom = Math.max(12, last.zoom);
      }
    } catch {}
  }

  function saveView() {
    if (prefix || !visible || savedMarkers || watchId != null) return;
    const view = JSON.stringify({center, zoom});
    if (view === savedView) return;
    savedView = view;
    try { localStorage.setItem(viewKey, view); } catch {}
  }

  function project([lon, lat]) {
    const rad = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2];
  }

  let needsFit = terrainLayer;

  function fit(points = results.flatMap(item => item.points)) {
    if (!visible) { needsFit = true; return; }
    needsFit = false;
    if (points.length) {
      let left = 1, right = 0, top = 1, bottom = 0;
      for (const [x, y] of points) {
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      center = [(left + right) / 2, (top + bottom) / 2];
      const ratio = Math.min(Math.max(1, view.clientWidth - 80) / Math.max(right - left, 1e-9),
        Math.max(1, view.clientHeight * (terrainLayer ? .85 : .55)) / Math.max(bottom - top, 1e-9));
      zoom = Math.max(1, Math.min(15, Math.floor(Math.log2(ratio / size))));
    }
    draw();
  }

  function drawTiles(width, height, left, top, count) {
    const source = layer === 'auto' ? (zoom <= 10 ? 'terrain' : 'street') : layer;
    if (credit && credit.dataset.layer !== source) {
      credit.dataset.layer = source;
      const credits = {
        street: ['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
        terrain: ['© OpenTopoMap · OpenStreetMap · SRTM', 'https://opentopomap.org/about'],
        satellite: ['© Esri, Maxar, Earthstar Geographics, GIS User Community', 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9']
      };
      const imagery = wayback[source];
      [credit.textContent, credit.href] = imagery
        ? [credits.satellite[0] + ' · Wayback', 'https://www.arcgis.com/home/item.html?id=' + imagery[1]]
        : credits[source];
      const dataCredit = element('city-map-credit');
      if (dataCredit) dataCredit.hidden = source !== 'satellite' && !imagery;
    }
    const c = Math.abs(Math.cos(rotation)), s = Math.abs(Math.sin(rotation));
    const padX = Math.max(0, (width * c + height * s - width) / 2);
    const padY = Math.max(0, (width * s + height * c - height) / 2);
    tiles.style.transform = rotation ? `rotate(${rotation}rad)` : '';
    compass?.style.setProperty('--compass-bearing', `${rotation}rad`);
    const used = new Set();
    for (let y = Math.max(0, Math.floor((top - padY) / size)); y < count && y * size < top + height + padY; y++) {
      for (let x = Math.floor((left - padX) / size); x * size < left + width + padX; x++) {
        const key = `${source}/${zoom}/${x}/${y}`;
        let image = images.get(key);
        if (!image) {
          image = new Image(size,size);
          image.alt = '';
          const column = (x % count + count) % count;
          const archive = wayback[source];
          let url;
          if (archive) {
            url = `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${archive[0]}/${zoom}/${y}/${column}`;
          } else if (source === 'satellite') {
            url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${column}`;
          } else {
            url = `https://tile.${source === 'terrain' ? 'opentopomap' : 'openstreetmap'}.org/${zoom}/${column}/${y}.png`;
          }
          image.src = url;
          if (terrainLayer) image.addEventListener('error', () => {
            if (image.isConnected) element('tile-error').hidden = false;
          });
          tiles.append(image);
          images.set(key,image);
        }
        image.style.transform = `translate(${Math.round(x*size-left)}px,${Math.round(y*size-top)}px)`;
        used.add(key);
      }
    }
    for (const [key,image] of images) {
      if (!used.has(key)) {
        image.remove();
        images.delete(key);
      }
    }
  }

  function onScreen(points, width, height) {
    const inside = ([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height;
    if (points.some(inside)) return true;
    return points.slice(1).some(([x, y], i) => {
      const [startX, startY] = points[i];
      let enter = 0, leave = 1;
      for (const [start, delta, limit] of [[startX, x - startX, width], [startY, y - startY, height]]) {
        if (!delta) {
          if (start < 0 || start > limit) return false;
          continue;
        }
        const first = -start / delta, last = (limit - start) / delta;
        enter = Math.max(enter, Math.min(first, last));
        leave = Math.min(leave, Math.max(first, last));
      }
      return enter <= leave;
    });
  }

  function appendList() {
    for (const {place, meters} of inView.slice(shown, shown + listPage)) {
      const item = document.createElement('li');
      const name = document.createElement('button');
      name.className = 'map-result';
      name.type = 'button';
      name.textContent = place.name;
      if (place === selected) name.setAttribute('aria-current', 'true');
      const distanceLabel = document.createElement('small');
      distanceLabel.textContent = place === selected ? 'المكان المحدد' : formatDistance(meters);
      name.append(distanceLabel);
      name.addEventListener('click', () => focusPlace(place));
      const detail = document.createElement('button');
      detail.type = 'button';
      detail.textContent = 'التفاصيل';
      detail.setAttribute('aria-label', 'تفاصيل ' + place.name);
      detail.addEventListener('click', () => focusPlace(place));
      const save = document.createElement('button');
      save.type = 'button';
      save.setAttribute('aria-label', 'حفظ ' + place.name);
      function showSaved() {
        const saved = isSaved(place.id);
        save.textContent = saved ? '★' : '☆';
        save.setAttribute('aria-pressed', String(saved));
      }
      showSaved();
      save.addEventListener('click', () => { toggleSaved(place); showSaved(); });
      item.append(name, detail, save);
      list.append(item);
    }
    shown += listPage;
    more.hidden = shown >= inView.length;
  }

  function updateList() {
    if (!list || savedMarkers || watchId != null) return;
    const longitude = center[0] * 360 - 180;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * center[1]))) * 180 / Math.PI;
    const [selectedLon, selectedLat] = selected?.coordinates[0] || [];
    const origin = selected ? {longitude: selectedLon, latitude: selectedLat} : position || {longitude, latitude};
    let candidates = viewportOnly ? hits.map(({place}) => place)
      : selected ? nearbyPlaces() : results.map(({place}) => place);
    if (selected && !candidates.includes(selected)) candidates = [selected, ...candidates];
    const current = candidates.map(place => ({place, meters: metersTo(place, origin)}));
    current.sort((a, b) => {
      if (selected) return Number(b.place === selected) - Number(a.place === selected) || a.meters - b.meters;
      return (priority.get(a.place) ?? 0) - (priority.get(b.place) ?? 0) || a.meters - b.meters;
    });
    const heading = selected ? 'بالقرب من ' + selected.name
      : searching ? 'نتائج البحث' : 'الأماكن القريبة';
    element('atlas-list-title').textContent = selected ? heading :
      [heading, categoryLabel, searchText ? `عن «${searchText}»` : ''].filter(Boolean).join(' ');
    element('map-clear-place').hidden = !selected;
    element('map-place-directions').hidden = !selected;
    const reference = selected ? 'من المكان المحدد' : position ? 'من موقعك' : 'من مركز الخريطة';
    const message = current.length
      ? `${format.format(current.length)} نتيجة · المسافة ${reference}`
      : 'لا توجد أماكن مطابقة.';
    const count = element('atlas-count');
    if (message === count.textContent && current.length === inView.length &&
        current.every(({place, meters}, i) => place === inView[i].place &&
          Math.round(meters / 20) === Math.round(inView[i].meters / 20))) return;
    inView = current;
    shown = 0;
    list.replaceChildren();
    count.textContent = message;
    appendList();
  }

  function formatDistance(meters) {
    return meters < 1000 ? `${format.format(Math.round(meters))} م` : `${format.format(meters / 1000)} كم`;
  }

  function stopNavigation() {
    if (watchId == null) return;
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
    following = false;
    rotation = 0;
    surface?.classList.remove('driver-perspective');
    element('map-navigation').hidden = true;
    element('map-navigation-metrics').hidden = true;
    element('map-attribution').open = false;
    updateCompass(false);
    element('atlas').removeAttribute('data-navigating');
  }

  function headingBetween(start, end) {
    return Math.atan2(end[0] - start[0], start[1] - end[1]);
  }

  function rotateVector(x, y, angle) {
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    return [x * cosine - y * sine, x * sine + y * cosine];
  }

  function frameVehicle(point, bearing) {
    rotation = northUp ? 0 : -bearing;
    if (!pointers.size) surface?.classList.add('driver-perspective');
    const world = size * 2 ** zoom;
    const offset = Math.min(view.clientWidth, view.clientHeight) * .18 / world;
    center = [point[0] + Math.sin(bearing) * offset, point[1] - Math.cos(bearing) * offset];
  }

  function followVehicle() {
    frameVehicle(project([position.longitude, position.latitude]), heading);
  }

  function drawVehicle(x, y, color = '#1460d9', direction = heading) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(direction + rotation);
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(13, 12);
    ctx.lineTo(0, 6);
    ctx.lineTo(-13, 12);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.restore();
  }

  function strokeRoute(pixels, primary) {
    if (pixels.length < 2) return;
    ctx.save();
    ctx.beginPath();
    pixels.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = primary ? 12 : 8;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.lineWidth = primary ? 8 : 5;
    ctx.strokeStyle = primary ? '#1764e8' : '#92b7ed';
    ctx.stroke();
    ctx.restore();
  }

  function startNavigation() {
    if (!routePoints.length || watchId != null || !navigator.geolocation) return;
    following = true;
    const panel = element('map-navigation');
    const message = element('map-navigation-status');
    panel.hidden = false;
    element('map-navigation-metrics').hidden = false;
    element('map-attribution').open = false;
    stopDeviceCompass();
    northUp = false;
    updateCompass(true);
    element('atlas').setAttribute('data-navigating', '');
    labelControl('map-navigation-overview', 'عرض المسار كاملًا');
    message.textContent = 'متابعة المسار إلى ' + selected.name;
    const start = routePoints[0];
    const next = routePoints.find(point => Math.hypot(point[0] - start[0], point[1] - start[1]) > 1e-7);
    heading = Number.isFinite(position.heading) ? position.heading * Math.PI / 180
      : next ? headingBetween(start, next) : 0;
    zoom = limitZoom(18);
    watchId = navigator.geolocation.watchPosition(({coords}) => {
      if (watchId == null) return;
      const old = project([position.longitude, position.latitude]);
      const point = project([coords.longitude, coords.latitude]);
      if (Number.isFinite(coords.heading)) heading = coords.heading * Math.PI / 180;
      else if (Math.hypot(point[0] - old[0], point[1] - old[1]) > 2e-7) heading = headingBetween(old, point);
      position = coords;
      if (following) followVehicle();
      message.textContent = 'متابعة المسار إلى ' + selected.name;
      updateNavigationMetrics();
      draw(false);
    }, () => {
      if (watchId != null) message.textContent = 'تعذر تحديث موقعك حاليًا. المسار ما زال ظاهرًا.';
    }, {enableHighAccuracy: true, timeout: 15000, maximumAge: 2000});
    followVehicle();
    updateNavigationMetrics();
    draw(false);
  }

  function showRouteOverview() {
    if (!routePoints.length) return;
    rotation = 0;
    surface?.classList.remove('driver-perspective');
    fit([project([position.longitude, position.latitude]), ...routePoints,
      ...routeAlternatives.flatMap(alternative => alternative.points), project(selected.coordinates[0])]);
  }

  function buildRouteProfile(route) {
    let walked = 0;
    const lengths = routePoints.map((point, index) => {
      if (index) walked += Math.hypot(point[0] - routePoints[index - 1][0], point[1] - routePoints[index - 1][1]);
      return walked;
    });
    let threshold = 0;
    const steps = (route.legs || []).flatMap(leg => leg.steps || []).map(step => {
      threshold += step.distance || 0;
      return {until: threshold, name: step.name || step.ref || ''};
    });
    return {route, lengths, total: walked, steps};
  }

  function updateNavigationMetrics() {
    if (!routeProfile || !position || watchId == null) return;
    const {route, lengths, total, steps} = routeProfile;
    const [x, y] = project([position.longitude, position.latitude]);
    let best = Infinity, travelled = 0;
    for (let i = 1; i < routePoints.length; i++) {
      const [a, b] = routePoints[i - 1];
      const dx = routePoints[i][0] - a, dy = routePoints[i][1] - b;
      const fraction = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
      const gap = Math.hypot(x - a - dx * fraction, y - b - dy * fraction);
      if (gap < best) {
        best = gap;
        travelled = lengths[i - 1] + fraction * (lengths[i] - lengths[i - 1]);
      }
    }
    const portion = total ? Math.min(1, travelled / total) : 0;
    const currentStep = steps.find(step => step.until > route.distance * portion);
    element('map-navigation-street').textContent = currentStep?.name || 'الطريق إلى ' + selected.name;
    element('map-nav-remaining').textContent = formatDistance(route.distance * (1 - portion));
    element('map-nav-eta').textContent = format.format(Math.ceil(route.duration * (1 - portion) / 60)) + ' د';
    element('map-nav-speed').textContent = Number.isFinite(position.speed) && position.speed >= 0
      ? format.format(Math.round(position.speed * 3.6)) + ' كم/س' : '—';
  }

  function selectRoute(index) {
    const route = routes[index];
    if (!route) return;
    routePoints = route.geometry.coordinates.map(project);
    routeAlternatives = routes.flatMap((item, routeIndex) => routeIndex === index ? []
      : [{routeIndex, points: item.geometry.coordinates.map(project)}]);
    routeProfile = buildRouteProfile(route);
    element('map-route-choice').value = String(index);
    const message = element('map-route-status');
    message.textContent = `إلى ${selected.name} · ${formatDistance(route.distance)} · نحو ${format.format(Math.ceil(route.duration / 60))} دقيقة بالسيارة.`;
    if (route.snapped > 100) message.textContent += ` نهاية مسار الطريق تبعد ${formatDistance(route.snapped)} عن العلامة.`;
    if (watchId != null) updateNavigationMetrics();
    if (watchId != null && following) {
      followVehicle();
      draw(false);
    } else showRouteOverview();
  }

  function resetRoute() {
    stopNavigation();
    routeRequest++;
    routePoints = [];
    routeProfile = null;
    routeAlternatives = [];
    routes = [];
    const start = element('map-route-start');
    if (start) start.hidden = true;
    const options = element('map-route-options');
    if (options) options.hidden = true;
    const panel = element('map-route-panel');
    if (panel) panel.hidden = true;
  }

  function updateDirections() {
    if (!directions) return;
    directions.disabled = !selected;
    if (!selected) onSelect?.(null);
    directions.title = selected ? 'الاتجاهات إلى ' + selected.name : 'حدد مكانًا لعرض الاتجاهات';
  }

  async function showRoute() {
    const destination = selected;
    if (!destination) return;
    resetRoute();
    const request = routeRequest;
    onSelect?.(selected);
    const panel = element('map-route-panel');
    const message = element('map-route-status');
    const [lon, lat] = destination.coordinates[0];
    element('map-google-directions').href = 'https://www.google.com/maps/dir/?api=1&destination=' +
      encodeURIComponent(`${lat},${lon}`);
    panel.hidden = false;
    draw();
    try {
      if (!position) {
        message.textContent = 'اسمح بتحديد موقعك لحساب مسار بالسيارة.';
        if (!navigator.geolocation || !window.isSecureContext) throw new Error('location');
        position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
          ({coords}) => resolve(coords), () => reject(new Error('location')),
          {enableHighAccuracy: true, timeout: 12000}));
      }
      if (request !== routeRequest) return;
      message.textContent = 'يجري حساب مسار السيارة عبر OpenStreetMap…';
      const start = [position.longitude, position.latitude];
      const destinationPoint = [lon, lat];
      const waypoints = [start, destinationPoint].map(point => point.map(n => n.toFixed(6)).join(',')).join(';');
      const response = await fetch('https://routing.openstreetmap.de/routed-car/route/v1/driving/' +
        waypoints + '?overview=full&geometries=geojson&alternatives=true&steps=true', {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error('route');
      const data = await response.json();
      if (request !== routeRequest) return;
      routes = (data.routes ?? []).filter(route => route.geometry?.coordinates?.length)
        .map(route => ({...route, snapped: data.waypoints?.[1]?.distance}));
      if (data.code !== 'Ok' || !routes.length) throw new Error('route');
      const choice = element('map-route-choice');
      choice.replaceChildren(...routes.map((route, index) => new Option(
        `مسار ${format.format(index + 1)} · ${formatDistance(route.distance)} · ${format.format(Math.ceil(route.duration / 60))} د`, String(index))));
      element('map-route-options').hidden = routes.length < 2;
      element('map-route-start').hidden = false;
      selectRoute(0);
    } catch (error) {
      if (request !== routeRequest) return;
      message.textContent = error.message === 'location' ? 'تعذر تحديد موقع الانطلاق. يمكنك فتح الوجهة في Google Maps.'
        : 'تعذر حساب مسار بالسيارة إلى هذا المكان. يمكنك تجربة الرابط أدناه.';
    }
  }

  function focusPlace(place) {
    if (selected !== place) resetRoute();
    selected = place;
    inView = [];
    updateDirections();
    center = project(place.coordinates[0]);
    zoom = 15;
    draw();
    if (!savedMarkers) onSelect?.(selected);
  }

  function terrain(place) {
    const name = HailData.normalize([place.name, ...place.categories].join(' '));
    if (/(?:^|\s)(?:ال)?(?:جبل|جبال)(?:\s|$)/u.test(name)) return 'جبل';
    if (/(?:^|\s)(?:ال)?(?:نفود|نفذ|كثبان|رمال)(?:\s|$)/u.test(name)) return 'نفود / كثبان رملية';
    return 'غير محدد في بيانات الدليل';
  }

  function metersTo(place, {longitude, latitude}) {
    const meters = Math.PI * 6371008.8 / 180;
    const eastScale = Math.cos(latitude * Math.PI / 180) * meters;
    let previous, best = Infinity;
    for (const [lon, lat] of place.coordinates) {
      const point = [((lon - longitude + 540) % 360 - 180) * eastScale, (lat - latitude) * meters];
      best = Math.min(best, distance(0, 0, previous ?? point, point));
      previous = point;
    }
    return best;
  }

  function updateNearest() {
    if (!position) return;
    const accuracy = format.format(Math.ceil(position.accuracy));
    status.textContent = `دقة تحديد موقعك نحو ${accuracy} م.`;
    let nearest, best = Infinity;
    for (const {place} of results) {
      const meters = metersTo(place, position);
      if (meters < best) { nearest = place; best = meters; }
    }
    if (nearest) status.textContent += ` أقرب نتيجة تبعد نحو ${formatDistance(best)}. تصنيفها ${terrain(nearest)}.`;
  }

  function locateUser() {
    status.hidden = false;
    if (!navigator.geolocation || !window.isSecureContext) {
      status.textContent = 'تحديد الموقع يتطلب اتصال HTTPS ومتصفحًا يدعم خدمة الموقع.';
      return;
    }
    locate.disabled = true;
    status.textContent = 'يجري تحديد موقعك…';
    navigator.geolocation.getCurrentPosition(({coords}) => {
      locate.disabled = false;
      position = coords;
      resetRoute();
      selected = null;
      updateDirections();
      center = project([coords.longitude, coords.latitude]);
      zoom = 15;
      updateNearest();
      draw();
    }, error => {
      locate.disabled = false;
      status.textContent = error.code === 1 ? 'لم يُسمح بالوصول إلى موقعك. يمكنك السماح به من إعدادات المتصفح.'
        : 'تعذر تحديد موقعك حاليًا. حاول مجددًا.';
    }, {enableHighAccuracy: true, timeout: 12000, maximumAge: 0});
  }

  function draw(refreshList = true) {
    if (!visible) return;
    const width = view.clientWidth, height = view.clientHeight;
    const count = 2 ** zoom, world = size * count;
    const left = center[0]*world-width/2, top = center[1]*world-height/2;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width*scale;
    canvas.height = height*scale;
    ctx.scale(scale,scale);
    drawTiles(width,height,left,top,count);
    const pixel = ([x, y]) => {
      if (!rotation) return [x * world - left, y * world - top];
      const [dx, dy] = rotateVector((x - center[0]) * world, (y - center[1]) * world, rotation);
      return [dx + width / 2, dy + height / 2];
    };
    hits = [];
    routeHits = [];
    primaryPixels = [];
    const visiblePresence = new Set();
    const visibleResults = watchId == null ? savedMarkers ?? results : results.filter(item => item.place === selected);
    for (const {place,points} of visibleResults) {
      const pixels = points.map(pixel);
      if (!onScreen(pixels, width, height)) continue;
      if (place.route) {
        strokeRoute(pixels, place.route === 'primary');
        if (place.route === 'primary') primaryPixels = pixels;
        else if (Number.isInteger(place.routeIndex)) routeHits.push({pixels, index: place.routeIndex, external: true});
        continue;
      }
      if (pixels.length === 1) {
        const [[x,y]] = pixels;
        if (place.vehicle) {
          drawVehicle(x, y, place.color, place.heading);
          if (place.memberId) {
            visiblePresence.add(place.memberId);
            let badge = presenceMarkers.get(place.memberId);
            if (!badge) {
              badge = document.createElement('span');
              badge.setAttribute('aria-hidden', 'true');
              (surface || view).append(badge);
              presenceMarkers.set(place.memberId, badge);
            }
            badge.className = place.online ? 'trip-presence trip-presence-live' : 'trip-presence trip-presence-offline';
            badge.textContent = place.online ? '' : '×';
            badge.style.left = `${x}px`;
            badge.style.top = `${y}px`;
          }
          if (place.name) {
            ctx.save();
            ctx.font = '700 14px system-ui';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 4;
            ctx.strokeStyle = '#fff';
            ctx.fillStyle = '#18243b';
            ctx.strokeText(place.name, x, y - 22, 130);
            ctx.fillText(place.name, x, y - 22, 130);
            ctx.restore();
          }
          continue;
        }
        ctx.beginPath();
        ctx.arc(x,y,place.label ? 12 : place.color || place === selected ? 8 : 5,0,Math.PI*2);
        ctx.fillStyle = place.color || (place === selected ? '#a74c18' : '#146655');
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (place.label) {
          ctx.fillStyle = '#fff';
          ctx.font = '700 14px system-ui';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(place.label, x, y);
        }
      } else {
        ctx.beginPath();
        pixels.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
        ctx.strokeStyle = place.color || '#9c3919';
        ctx.lineWidth = place === selected ? 6 : 3;
        ctx.stroke();
      }
      hits.push({place,pixels});
    }
    for (const [id, badge] of presenceMarkers) {
      if (!visiblePresence.has(id)) { badge.remove(); presenceMarkers.delete(id); }
    }
    for (const alternative of routeAlternatives) {
      const pixels = alternative.points.map(pixel);
      routeHits.push({pixels, index: alternative.routeIndex, external: false});
      strokeRoute(pixels, false);
    }
    if (routePoints.length) {
      primaryPixels = routePoints.map(pixel);
      strokeRoute(primaryPixels, true);
    }
    if (position && !savedMarkers) {
      const [pixelX, pixelY] = pixel(project([position.longitude, position.latitude]));
      const radius = Math.min(Math.hypot(width, height) * 2,
        position.accuracy * world / (40075017 * Math.max(.08, Math.cos(position.latitude * Math.PI / 180))));
      ctx.beginPath();
      ctx.arc(pixelX, pixelY, Math.max(8, radius), 0, Math.PI * 2);
      ctx.fillStyle = '#1674d42e';
      ctx.fill();
      if (watchId != null) drawVehicle(pixelX, pixelY);
      else {
        ctx.beginPath();
        ctx.arc(pixelX, pixelY, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#176ac2';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    if (refreshList) { updateList(); saveView(); }
  }

  function move(dx, dy, refreshList) {
    [dx, dy] = rotateVector(dx, dy, -rotation);
    const world = size * 2 ** zoom;
    center = [Math.max(0,Math.min(1,center[0]-dx/world)),Math.max(0,Math.min(1,center[1]-dy/world))];
    draw(refreshList);
  }

  function limitZoom(level) {
    return Math.max(1, Math.min(layer === 'terrain' ? 17 : 19, level));
  }

  function changeZoom(delta) {
    zoom = limitZoom(zoom + delta);
    if (watchId != null && following) followVehicle();
    draw();
  }

  function distance(x,y,a,b) {
    const dx = b[0]-a[0], dy = b[1]-a[1];
    const t = Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1)));
    return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
  }

  function pinchGeometry() {
    const [a, b] = pointers.values();
    const {left, top} = canvas.getBoundingClientRect();
    const [x, y] = rotateVector((a.x + b.x) / 2 - left - view.clientWidth / 2,
      (a.y + b.y) / 2 - top - view.clientHeight / 2, -rotation);
    return {x, y,
      span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))};
  }

  canvas.addEventListener('pointerdown', event => {
    surface?.classList.remove('driver-perspective');
    if (event.button !== 0 || pointers.size >= 2) return;
    const point = {x: event.clientX, y: event.clientY};
    pointers.set(event.pointerId, point);
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 1) {
      drag = {...point, moved: false};
    } else {
      const {x, y, span} = pinchGeometry();
      const world = size * 2 ** zoom;
      pinch = {zoom, span, anchor: [center[0] + x / world, center[1] + y / world]};
      drag = null;
    }
  });
  canvas.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    const point = {x: event.clientX, y: event.clientY};
    pointers.set(event.pointerId, point);
    if (pinch) {
      const {x, y, span} = pinchGeometry();
      zoom = limitZoom(pinch.zoom + Math.round(Math.log2(span / pinch.span)));
      const world = size * 2 ** zoom;
      center = [Math.max(0, Math.min(1, pinch.anchor[0] - x / world)),
        Math.max(0, Math.min(1, pinch.anchor[1] - y / world))];
      draw(false);
      return;
    }
    if (!drag) return;
    const dx = point.x - drag.x, dy = point.y - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag = {...point, moved: true};
    move(dx, dy, false);
  });

  function finishPointer(event) {
    if (!pointers.delete(event.pointerId)) return;
    const click = event.type === 'pointerup' && drag && !drag.moved;
    pinch = null;
    const remaining = pointers.values().next().value;
    drag = remaining ? {...remaining, moved: true} : null;
    if (!click) { updateList(); saveView(); return; }
    const {left, top} = canvas.getBoundingClientRect();
    let alternative, routeDistance = 12;
    const pointerX = event.clientX - left, pointerY = event.clientY - top;
    function distanceToLine(pixels) {
      let gap = Infinity;
      for (let i = 1; i < pixels.length; i++) gap = Math.min(gap, distance(pointerX, pointerY, pixels[i - 1], pixels[i]));
      return gap;
    }
    for (const candidate of routeHits) {
      const gap = distanceToLine(candidate.pixels);
      if (gap < routeDistance) { alternative = candidate; routeDistance = gap; }
    }
    if (alternative && routeDistance + 2 < distanceToLine(primaryPixels)) {
      if (alternative.external) onRouteSelect?.(alternative.index);
      else selectRoute(alternative.index);
      return;
    }
    let nearest, best = 13;
    for (const {place, pixels} of hits) {
      for (let i = 0; i < pixels.length; i++) {
        const d = distance(event.clientX - left, event.clientY - top, pixels[i], pixels[i + 1] ?? pixels[i]);
        if (d < best) { nearest = place; best = d; }
      }
    }
    if (onMapPoint) {
      const world = size * 2 ** zoom;
      const [dx, dy] = rotateVector(event.clientX - left - view.clientWidth / 2,
        event.clientY - top - view.clientHeight / 2, -rotation);
      const x = center[0] + dx / world;
      const y = center[1] + dy / world;
      if (onMapPoint([Math.max(-180, Math.min(180, x * 360 - 180)),
        Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI])) return;
    }
    if (nearest && list && watchId == null) focusPlace(nearest);
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, finishPointer);
  }
  canvas.addEventListener('keydown', event => {
    const arrows = {ArrowLeft:[48,0],ArrowRight:[-48,0],ArrowUp:[0,48],ArrowDown:[0,-48]};
    if (arrows[event.key]) move(...arrows[event.key]);
    else if (event.key==='+' || event.key==='=') changeZoom(1);
    else if (event.key==='-') changeZoom(-1);
    else return;
    event.preventDefault();
  });
  element('zoom-in').addEventListener('click',() => changeZoom(1));
  element('zoom-out').addEventListener('click',() => changeZoom(-1));
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    if (event.deltaY) changeZoom(event.deltaY < 0 ? 1 : -1);
  }, {passive: false});
  locate?.addEventListener('click', locateUser);
  element('map-layer')?.addEventListener('change', event => {
    layer = event.target.value;
    if (layer === 'terrain') zoom = Math.min(17, zoom);
    draw(false);
  });
  element('map-viewport')?.addEventListener('click', event => {
    viewportOnly = !viewportOnly;
    event.currentTarget.setAttribute('aria-pressed', String(viewportOnly));
    updateList();
  });
  function clearSelection() {
    if (!selected) return;
    resetRoute();
    selected = null;
    updateDirections();
    draw();
  }

  directions?.addEventListener('click', showRoute);
  element('map-route-choice')?.addEventListener('change', event => selectRoute(Number(event.target.value)));
  element('map-route-start')?.addEventListener('click', startNavigation);
  element('map-navigation-center')?.addEventListener('click', () => {
    if (watchId == null || !position) return;
    following = true;
    updateCompass(!northUp);
    labelControl('map-navigation-overview', 'عرض المسار كاملًا');
    zoom = limitZoom(18);
    followVehicle();
    draw(false);
  });
  function labelControl(id, label) {
    const control = element(id);
    if (!control) return;
    control.setAttribute('aria-label', label);
    control.title = label;
  }

  function updateCompass(active) {
    if (!compass) return;
    compass.setAttribute('aria-pressed', String(active));
    labelControl('map-navigation-north', active ? 'محاذاة الخريطة مع الشمال' : 'عرض الخريطة باتجاه المستخدم');
  }

  function deviceHeading(event) {
    if (!compassActive || !visible || watchId != null) return;
    const bearing = Number.isFinite(event.webkitCompassHeading) ? event.webkitCompassHeading
      : event.absolute && Number.isFinite(event.alpha) ? (360 - event.alpha) % 360 : null;
    if (bearing === null) return;
    const next = -bearing * Math.PI / 180;
    if (Math.abs(Math.atan2(Math.sin(next - rotation), Math.cos(next - rotation))) < Math.PI / 36) return;
    rotation = next;
    draw(false);
  }

  function stopDeviceCompass() {
    if (!compassActive) return;
    compassRequest++;
    compassActive = false;
    window.removeEventListener('deviceorientationabsolute', deviceHeading);
    window.removeEventListener('deviceorientation', deviceHeading);
  }

  compass?.addEventListener('click', async () => {
    if (watchId != null) {
      if (!following) {
        following = true;
        northUp = false;
        zoom = limitZoom(18);
        labelControl('map-navigation-overview', 'عرض المسار كاملًا');
      } else northUp = !northUp;
      updateCompass(!northUp);
      if (position) followVehicle();
      draw(false);
      return;
    }
    if (compassActive) {
      stopDeviceCompass();
      updateCompass(false);
      rotation = 0;
      draw(false);
      return;
    }
    const request = ++compassRequest;
    compassActive = true;
    updateCompass(true);
    const sensor = window.DeviceOrientationEvent;
    let listening = Boolean(sensor), hasHeading = Number.isFinite(position?.heading);
    if (hasHeading) { rotation = -position.heading * Math.PI / 180; draw(false); }
    if (typeof sensor?.requestPermission === 'function') {
      try { listening = (await sensor.requestPermission()) === 'granted'; }
      catch { listening = false; }
    }
    if (!compassActive || request !== compassRequest || !visible || watchId != null) return;
    if (listening) {
      window.addEventListener('deviceorientationabsolute', deviceHeading);
      window.addEventListener('deviceorientation', deviceHeading);
    } else if (!hasHeading) {
      stopDeviceCompass();
      updateCompass(false);
      status.hidden = false;
      status.textContent = 'اتجاه الجهاز غير متاح. الخريطة متجهة للشمال.';
    }
  });
  element('map-navigation-stop')?.addEventListener('click', () => { stopNavigation(); draw(); });
  element('map-navigation-overview')?.addEventListener('click', event => {
    following = !following;
    labelControl('map-navigation-overview', following ? 'عرض المسار كاملًا' : 'متابعة موقعي');
    if (following) {
      updateCompass(!northUp);
      zoom = limitZoom(18);
      followVehicle();
      draw(false);
    } else {
      updateCompass(false);
      showRouteOverview();
    }
  });
  element('map-route-clear')?.addEventListener('click', () => { resetRoute(); draw(); });
  element('map-clear-place')?.addEventListener('click', clearSelection);
  more?.addEventListener('click', appendList);
  new ResizeObserver(() => draw()).observe(view);
  return {
    focusPlace,
    formatDistance,
    nearestPlaces(place, candidates, limit) {
      const [longitude,latitude] = place.coordinates[0];
      return candidates.filter(candidate=>candidate.id !== place.id && candidate.type === 'Point')
        .map(candidate=>({place:candidate,meters:metersTo(candidate,{longitude,latitude})}))
        .sort((a,b)=>a.meters-b.meters).slice(0,limit);
    },
    getView() {
      const longitude = center[0] * 360 - 180;
      const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * center[1]))) * 180 / Math.PI;
      return {latitude, longitude, zoom};
    },
    frameResults() {
      if (results.length) fit();
    },
    plot(places, frame = false) {
      results = resultsFor(places);
      if (frame && results.length) {
        rotation = 0;
        surface?.classList.remove('driver-perspective');
        fit();
      }
      else draw();
    },
    follow(point, bearing, initial = false) {
      if (initial) zoom = limitZoom(18);
      frameVehicle(project(point), bearing);
      draw(false);
    },
    centerAt(point) {
      rotation = 0;
      surface?.classList.remove('driver-perspective');
      center = project(point);
      zoom = 15;
      draw();
    },
    setSavedView(places) {
      if (places && !savedMarkers) {
        searchView = {center, zoom};
        clearSelection();
        savedMarkers = resultsFor(places);
        if (visible && savedMarkers.length) fit(savedMarkers.flatMap(item => item.points));
        else draw();
      } else if (places) {
        savedMarkers = resultsFor(places);
        if (selected && !places.includes(selected)) clearSelection();
        draw();
      } else if (savedMarkers) {
        savedMarkers = null;
        ({center, zoom} = searchView);
        clearSelection();
        draw();
      }
    },
    clearSelection,
    refreshSaved() {
      inView = [];
      updateList();
    },
    showTerrain(place) {
      element('tile-error').hidden = true;
      results = [{place, points:place.coordinates.map(project)}];
      selected = place;
      fit();
    },
    setVisible(value) {
      visible = value;
      if (!value) {
        stopNavigation();
        if (compassActive) {
          stopDeviceCompass();
          rotation = 0;
          updateCompass(false);
        }
      }
      if (visible && needsFit) fit();
      else if (visible) draw();
    },
    setResults(places, matchPriority = new Map(), hasSearch = false, query = '', category = '') {
      searching = hasSearch;
      searchText = query;
      categoryLabel = category;
      priority = matchPriority;
      if (places.length === results.length && places.every((place, i) => results[i].place === place)) {
        if (visible) updateList();
        return;
      }
      results = resultsFor(places);
      if (!savedMarkers && selected && !places.includes(selected)) { resetRoute(); selected = null; updateDirections(); }
      updateNearest();
      draw();
    }
  };
}
