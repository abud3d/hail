'use strict';

function createAtlas(openPlace, {prefix = '', terrainLayer = false} = {}) {
  const element = id => document.getElementById(prefix + id);
  const view = element('atlas-view');
  const canvas = element('atlas-points');
  const tiles = element('atlas-tiles');
  const ctx = canvas.getContext('2d');
  const size = 256;
  const images = new Map();
  let results = [], visible = false, zoom = 8, drag, hits = [];
  const list = element('atlas-places');
  const more = element('atlas-more');
  const status = element('atlas-location');
  const locate = element('locate-atlas');
  const nearestButton = element('nearest-atlas');
  const format = new Intl.NumberFormat('ar-SA', {maximumFractionDigits: 1});
  const listPage = 30;
  let position, nearest, selected, inView = [], shown = 0;
  let center = project([41.7, 27.5]);

  function project([lon, lat]) {
    const rad = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2];
  }

  let needsFit = true;

  function fit() {
    if (!visible) { needsFit = true; return; }
    needsFit = false;
    if (results.length) {
      let left = 1, right = 0, top = 1, bottom = 0;
      for (const {points} of results) {
        for (const [x, y] of points) {
          left = Math.min(left,x); right = Math.max(right,x);
          top = Math.min(top,y); bottom = Math.max(bottom,y);
        }
      }
      center = [(left + right) / 2, (top + bottom) / 2];
      const ratio = Math.min(Math.max(1,view.clientWidth-40) / Math.max(right-left, 1e-9),
        Math.max(1,view.clientHeight-40) / Math.max(bottom-top, 1e-9));
      zoom = Math.max(1,Math.min(15,Math.floor(Math.log2(ratio / size))));
    }
    draw();
  }

  function drawTiles(width, height, left, top, count) {
    const used = new Set();
    for (let y = Math.max(0, Math.floor(top/size)); y < count && y*size < top+height; y++) {
      for (let x = Math.floor(left/size); x*size < left+width; x++) {
        const key = `${zoom}/${x}/${y}`;
        let image = images.get(key);
        if (!image) {
          image = new Image(size,size);
          image.alt = '';
          const host = terrainLayer ? 'tile.opentopomap.org' : 'tile.openstreetmap.org';
          image.src = `https://${host}/${zoom}/${(x%count+count)%count}/${y}.png`;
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
    for (const place of inView.slice(shown, shown + listPage)) {
      const item = document.createElement('li');
      const name = document.createElement('button');
      name.type = 'button';
      name.textContent = place.name;
      name.addEventListener('click', () => focusPlace(place));
      const detail = document.createElement('button');
      detail.type = 'button';
      detail.textContent = 'التفاصيل';
      detail.setAttribute('aria-label', 'تفاصيل ' + place.name);
      detail.addEventListener('click', () => openPlace(place));
      item.append(name, detail);
      list.append(item);
    }
    shown += listPage;
    more.hidden = shown >= inView.length;
  }

  function updateList() {
    if (!list) return;
    const current = hits.map(({place}) => place);
    if (current.length === inView.length && current.every((place, i) => place === inView[i]) &&
        element('atlas-count').textContent) return;
    inView = current;
    shown = 0;
    list.replaceChildren();
    element('atlas-count').textContent = inView.length
      ? `${format.format(inView.length)} ضمن النطاق الظاهر`
      : 'لا توجد نتائج ضمن النطاق الظاهر.';
    appendList();
  }

  function focusPlace(place) {
    selected = place;
    center = project(place.coordinates[0]);
    zoom = 15;
    draw();
  }

  function terrain(place) {
    const name = HailData.normalize([place.name, ...place.categories].join(' '));
    if (/(?:^|\s)(?:ال)?(?:جبل|جبال)(?:\s|$)/u.test(name)) return 'جبل';
    if (/(?:^|\s)(?:ال)?(?:نفود|نفذ|كثبان|رمال)(?:\s|$)/u.test(name)) return 'نفود / كثبان رملية';
    return 'غير محدد في بيانات الدليل';
  }

  function metersTo(place) {
    const {longitude, latitude} = position;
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
    nearest = null;
    let best = Infinity;
    for (const {place} of results) {
      const meters = metersTo(place);
      if (meters < best) { nearest = place; best = meters; }
    }
    const accuracy = format.format(Math.ceil(position.accuracy));
    status.textContent = `دقة GPS نحو ${accuracy} م. `;
    nearestButton.hidden = !nearest;
    if (!nearest) {
      status.textContent += 'لا توجد أماكن مطابقة في الدليل لحساب الأقرب.';
      return;
    }
    const separation = best < 1000 ? `${format.format(Math.round(best))} م` : `${format.format(best / 1000)} كم`;
    status.textContent += `أقرب نتيجة مطابقة تبعد نحو ${separation}. تصنيفها ${terrain(nearest)}.`;
    nearestButton.textContent = 'أظهر الأقرب على الخريطة: ' + nearest.name;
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
      selected = null;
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
    hits = [];
    for (const {place,points} of results) {
      const pixels = points.map(([x,y]) => [x*world-left,y*world-top]);
      if (!onScreen(pixels, width, height)) continue;
      if (pixels.length === 1) {
        const [[x,y]] = pixels;
        ctx.beginPath();
        ctx.arc(x,y,place === selected ? 8 : 5,0,Math.PI*2);
        ctx.fillStyle = place === selected ? '#a74c18' : '#146655';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.beginPath();
        pixels.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
        ctx.strokeStyle = '#9c3919';
        ctx.lineWidth = place === selected ? 6 : 3;
        ctx.stroke();
      }
      hits.push({place,pixels});
    }
    if (position) {
      const [x, y] = project([position.longitude, position.latitude]);
      const pixelX = x * world - left, pixelY = y * world - top;
      const radius = Math.min(Math.hypot(width, height) * 2,
        position.accuracy * world / (40075017 * Math.max(.08, Math.cos(position.latitude * Math.PI / 180))));
      ctx.beginPath();
      ctx.arc(pixelX, pixelY, Math.max(8, radius), 0, Math.PI * 2);
      ctx.fillStyle = '#1674d42e';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pixelX, pixelY, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#176ac2';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (refreshList) updateList();
  }

  function move(dx, dy, refreshList) {
    const world = size * 2 ** zoom;
    center = [Math.max(0,Math.min(1,center[0]-dx/world)),Math.max(0,Math.min(1,center[1]-dy/world))];
    draw(refreshList);
  }

  function changeZoom(delta) {
    zoom = Math.max(1,Math.min(terrainLayer ? 17 : 19,zoom+delta));
    draw();
  }

  function distance(x,y,a,b) {
    const dx = b[0]-a[0], dy = b[1]-a[1];
    const t = Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1)));
    return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    drag = {x:event.clientX,y:event.clientY,moved:false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag) return;
    const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<4) return;
    drag = {x:event.clientX,y:event.clientY,moved:true};
    move(dx,dy,false);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; updateList(); });
  canvas.addEventListener('pointerup', event => {
    const click = drag && !drag.moved;
    drag = null;
    if (!click) { updateList(); return; }
    const {left,top} = canvas.getBoundingClientRect();
    let nearest, best = 10;
    for (const {place,pixels} of hits) {
      for (let i=0;i<pixels.length;i++) {
        const d = distance(event.clientX-left,event.clientY-top,pixels[i],pixels[i+1] ?? pixels[i]);
        if (d < best) { nearest=place; best=d; }
      }
    }
    if (nearest) openPlace(nearest);
  });
  canvas.addEventListener('keydown', event => {
    const arrows = {ArrowLeft:[48,0],ArrowRight:[-48,0],ArrowUp:[0,48],ArrowDown:[0,-48]};
    if (arrows[event.key]) move(...arrows[event.key]);
    else if (event.key==='+' || event.key==='=') changeZoom(1);
    else if (event.key==='-') changeZoom(-1);
    else return;
    event.preventDefault();
  });
  element('fit-atlas')?.addEventListener('click',fit);
  element('zoom-in').addEventListener('click',() => changeZoom(1));
  element('zoom-out').addEventListener('click',() => changeZoom(-1));
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    if (event.deltaY) changeZoom(event.deltaY < 0 ? 1 : -1);
  }, {passive: false});
  locate?.addEventListener('click', locateUser);
  nearestButton?.addEventListener('click', () => { if (nearest) focusPlace(nearest); });
  more?.addEventListener('click', appendList);
  new ResizeObserver(() => draw()).observe(view);
  return {
    focusPlace,
    showTerrain(place) {
      element('tile-error').hidden = true;
      results = [{place, points:place.coordinates.map(project)}];
      selected = place;
      fit();
    },
    setVisible(value) {
      visible = value;
      if (visible && needsFit) fit();
      else if (visible) draw();
    },
    setResults(places) {
      if (places.length === results.length && places.every((place, i) => results[i].place === place)) return;
      const firstLoad = !results.length && !position;
      results = places.map(place => ({place,points:place.coordinates.map(project)}));
      if (!places.includes(selected)) selected = null;
      updateNearest();
      if (firstLoad) fit();
      else draw();
    }
  };
}
