'use strict';

const el = id => document.getElementById(id);
const colors = ['#1757e6', '#b23b18', '#7850b1', '#08795e', '#a42f72', '#7a6320', '#285963', '#4c1680'];
const format = new Intl.NumberFormat('ar-SA', {maximumFractionDigits: 1});
const draft = [];
const stopSource = 'https://www.google.com/maps/d/kml?mid=18fBeGiAoVbLTGNcJoXR2NQUpuaInXepi&forcekml=1';
const previousLocations = new Map();
let stopCandidate, catalogRequest, searchVersion = 0;
let ownPosition, liveView = false, pickingOrigin = false, manualOrigin = null;
let pendingCreation, savingTrip = false, savedParticipantName = false;
let connecting = false, presenceTimer;
let followWatch, followingRoute = false, ownHeading = 0, routeChoices = [], selectedRoute = 0;
let invite = location.hash.slice(1);
let account, trip, sharingTimer, sending, sharingGeneration = 0, locating = false, meetingMode = false;
let routePoints = [], routedDestination, routeRequest = 0;
const map = createAtlas({prefix: 'trip-', onMapPoint: selectPoint, onRouteSelect: applyRoute});
map.setVisible(true);
el('trip-pick-stop').addEventListener('click', () => {
  el('trip-atlas-view').scrollIntoView({block: 'center', behavior: 'smooth'});
  el('trip-atlas-points').focus({preventScroll: true});
});
el('trip-join-link').addEventListener('submit', event => {
  event.preventDefault();
  const value = el('trip-invite-entry').value.trim();
  const code = value.includes('#') ? value.slice(value.lastIndexOf('#') + 1) : value;
  if (!/^[a-f0-9]{64}$/.test(code)) { status('ألصق رابط دعوة صالحًا.'); return; }
  const url = new URL(location.href);
  url.hash = code;
  history.replaceState(null, "", url);
  location.reload();
});

function status(message) {
  el('trip-status').textContent = message;
}

async function request(action, data, token = account?.credential, signal) {
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch('./api.php?action=' + action, {
    method: data ? 'POST' : 'GET', headers, body: data ? JSON.stringify(data) : undefined, signal,
    cache: 'no-store'
  });
  if (action === 'stream' && response.ok) return response;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || 'خدمة الرحلات تحتاج نسخة HAIL المتصلة بخادم SQLite.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

function button(label, click) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.addEventListener('click', click);
  return node;
}

function selectCandidate(point, label) {
  searchVersion++;
  el('trip-stop-results').hidden = true;
  stopCandidate = point;
  if (label) el('trip-stop-name').value = label;
  el('trip-add-stop').disabled = draft.length >= 12;
  el('trip-clear-stop').hidden = false;
  el('trip-stop-status').textContent = 'تم تحديد الموقع. اضغط + لإضافة المحطة ' + format.format(draft.length + 1) + '.';
  drawMap(draft);
}

function selectPoint(point) {
  if (!trip && !account && !invite) {
    if (draft.length >= 12) { status('الحد الأقصى ١٢ محطة.'); return; }
    selectCandidate(point);
    el('trip-add-stop').scrollIntoView({block: 'nearest'});
  } else if (pickingOrigin && trip) {
    setOriginPicker(false);
    stopRouteFollow();
    manualOrigin = point;
    ownPosition = point;
    el('trip-map-center').hidden = false;
    map.centerAt(point);
    void calculateRoute(true, point);
  } else if (meetingMode && account?.role === 'owner') {
    setMeetingMode(false);
    changeTrip('meeting', {meeting: {name: 'نقطة الالتقاء', point}});
  }
}

function loadCatalog() {
  if (!catalogRequest) {
    catalogRequest = fetch(stopSource, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000)})
      .then(async response => {
        if (!response.ok) throw new Error('catalog');
        const file = await response.blob();
        if (file.size > HailData.maxSize) throw new Error('catalog');
        return HailData.readKml(await file.text()).places.map(place => ({
          name: place.name, point: place.coordinates[0], search: HailData.normalize(place.name)
        }));
      }).catch(error => { catalogRequest = null; throw error; });
  }
  return catalogRequest;
}

el('trip-stop-name').addEventListener('input', async event => {
  const query = HailData.normalize(event.currentTarget.value);
  const version = ++searchVersion;
  const results = el('trip-stop-results');
  results.hidden = true;
  if (query.length < 2 || draft.length >= 12) return;
  if (!stopCandidate) el('trip-stop-status').textContent = 'يجري البحث عن أماكن…';
  try {
    const catalog = await loadCatalog();
    if (version !== searchVersion) return;
    const matches = catalog.filter(place => place.search.includes(query)).sort((a, b) =>
      Number(b.search === query) - Number(a.search === query)).slice(0, 8);
    results.replaceChildren(...matches.map(place => {
      const row = document.createElement('li');
      row.append(button(place.name, () => {
        selectCandidate(place.point, place.name);
        map.centerAt(place.point);
      }));
      return row;
    }));
    results.hidden = !matches.length;
    if (!stopCandidate) el('trip-stop-status').textContent = matches.length ? 'اختر مكانًا من نتائج البحث.'
      : 'لم يظهر المكان. يمكنك تحديده على الخريطة.';
  } catch {
    if (version === searchVersion && !stopCandidate) el('trip-stop-status').textContent =
      'تعذّر تحميل البحث. يمكنك تحديد المحطة على الخريطة.';
  }
});

el('trip-clear-stop').addEventListener('click', () => {
  stopCandidate = null;
  searchVersion++;
  el('trip-stop-name').value = '';
  el('trip-stop-results').hidden = true;
  el('trip-stop-status').textContent = '';
  renderDraft();
});

el('trip-add-stop').addEventListener('click', () => {
  if (!stopCandidate || draft.length >= 12 || account || invite) return;
  const name = el('trip-stop-name');
  draft.push({point: stopCandidate, name: name.value.trim() || 'المحطة ' + format.format(draft.length + 1)});
  name.value = '';
  stopCandidate = null;
  searchVersion++;
  el('trip-stop-status').textContent = 'أُضيفت المحطة ' + format.format(draft.length) + '.';
  el('trip-stop-results').hidden = true;
  renderDraft();
  name.focus();
});

function renderDraft() {
  el('draft-stops').replaceChildren(...draft.map((stop, index) => {
    const item = document.createElement('li');
    item.append(document.createTextNode(stop.name + ' '),
      button('حذف', () => { draft.splice(index, 1); renderDraft(); }));
    return item;
  }));
  el('trip-clear-stop').hidden = !stopCandidate;
  el('trip-add-stop').disabled = !stopCandidate || draft.length >= 12;
  el('trip-pick-stop').disabled = draft.length >= 12;
  el('trip-pick-stop').textContent = draft.length >= 12 ? 'اكتمل عدد المحطات'
    : 'حدد المحطة ' + format.format(draft.length + 1) + ' على الخريطة';
  drawMap(draft);
}

function drawMap(stops, frame = false) {
  const shapes = stops.map((stop, index) => ({coordinates: [stop.point], color: '#9a5515', label: format.format(index + 1)}));
  if (stops.length > 1) shapes.unshift({coordinates: stops.map(stop => stop.point), color: '#cc945a'});
  routeChoices.forEach((path, index) => {
    if (index !== selectedRoute) shapes.push({coordinates: path.geometry.coordinates, route: 'alternative', routeIndex: index});
  });
  if (routePoints.length > 1) shapes.push({coordinates: routePoints, route: 'primary'});
  if (trip?.meeting) shapes.push({coordinates: [trip.meeting.point], color: '#1c1728'});
  if (stopCandidate && !trip) shapes.push({coordinates: [stopCandidate], color: '#2459d2'});
  trip?.members.forEach((person, index) => {
    const current = person.id === (account?.id || 'local') && ownPosition ? ownPosition : person.location;
    if (!current) { previousLocations.delete(person.id); return; }
    const previous = previousLocations.get(person.id);
    let heading = previous?.heading ?? 0;
    if (previous && Math.hypot(current[0] - previous.point[0], current[1] - previous.point[1]) > .00002) {
      heading = Math.atan2((current[0] - previous.point[0]) * Math.cos(current[1] * Math.PI / 180),
        current[1] - previous.point[1]);
    }
    previousLocations.set(person.id, {point: current, heading});
    shapes.push({coordinates: [current], color: colors[index % colors.length], vehicle: true,
      heading: person.id === (account?.id || 'local') && ownPosition ? ownHeading : heading, name: person.name,
      memberId: person.id, online: person.id === (account?.id || 'local') && (sharingTimer != null || followWatch != null) ||
        hasRecentLocation(person)});
  });
  map.plot(shapes, frame);
}

function setMeetingMode(value) {
  meetingMode = value;
  el('trip-meet').setAttribute('aria-pressed', String(value));
  el('trip-meet').textContent = value ? 'إلغاء اختيار النقطة' : 'حدد نقطة التقاء على الخريطة';
  if (value) status('اضغط على الخريطة لتثبيت نقطة الالتقاء.');
}

function waitingForGuests() {
  return account?.role === 'owner' && trip?.members.length === 1 && trip.members[0].id === account.id;
}

function hasRecentLocation(person) {
  return Number.isFinite(person.located_at) && Date.now() - person.located_at * 1000 < 90000;
}

function currentDestination() {
  return trip?.meeting || trip?.stops[trip.active];
}

function renderTrip(data, frame = false) {
  trip = data;
  const target = currentDestination();
  const signature = target ? JSON.stringify(target.point) : '';
  if (routedDestination !== signature) {
    if (routedDestination) el('trip-routing-status').textContent = target
      ? 'تغيّرت الوجهة. احسب الطريق إليها من جديد.' : '';
    routeRequest++;
    routedDestination = signature;
    routePoints = [];
    routeChoices = [];
    el('trip-route-options').hidden = true;
    stopRouteFollow();
    el('trip-route').disabled = !target;
  }
  if (!target && sharingTimer != null) void stopSharing();
  el('trip-title').textContent = data.title;
  el('trip-form').hidden = true;
  el('trip-join-link').hidden = true;
  el('trip-controls').hidden = false;
  el('trip-stops-panel').hidden = false;
  el('trip-members-panel').hidden = false;
  el('trip-owner').hidden = account?.role !== 'owner';
  el('trip-edit-name').hidden = !account;
  const member = data.members.find(person => person.id === account?.id);
  if (account?.role === 'member' && member && /^مشارك [a-f0-9]{4}$/.test(member.name) &&
      el('trip-name-form').hidden && !savedParticipantName) {
    openNameForm(member.name, false);
  }
  for (const id of ['trip-share', 'trip-copy', 'trip-whatsapp', 'trip-location']) el(id).hidden = !account;
  el('trip-meet-clear').hidden = !data.meeting;
  el('trip-meet').disabled = !target;
  el('trip-next').disabled = data.active >= data.stops.length;
  el('trip-next').textContent = data.active === data.stops.length - 1 ? 'إنهاء الرحلة' : 'المحطة التالية';
  el('trip-location').disabled = !target;
  el('trip-start').disabled = !target;
  el('trip-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent('انضم إلى رحلة ' + data.title + '\n' + location.href);
  el('trip-live-members').textContent = 'المشاركون (' + format.format(data.members.length) + ')';
  el('trip-destination').textContent = target ? 'الوجهة الحالية: ' + target.name : 'انتهت الرحلة.';
  el('trip-stops').replaceChildren(...data.stops.map((stop, index) => {
    const item = document.createElement('li');
    item.append(button(stop.name, () => map.centerAt(stop.point)));
    if (index === data.active) item.append(' · المحطة الحالية');
    return item;
  }));
  el('trip-members-empty').hidden = !waitingForGuests();
  el('trip-members').replaceChildren(...data.members.map((person, index) => {
    const item = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'trip-member-dot';
    dot.style.backgroundColor = colors[index % colors.length];
    const name = person.name + (person.role === 'owner' ? ' · المنظم' : '');
    item.append(dot);
    if (person.location) {
      item.append(button(name, () => map.centerAt(person.location)),
        (hasRecentLocation(person) ? ' · الموقع مباشر' : ' · آخر موقع معروف') + ' · ' + new Date(person.located_at * 1000).toLocaleTimeString('ar-SA', {hour: '2-digit', minute: '2-digit'}));
    } else item.append(name + ' · موقعه غير مشارك');
    return item;
  }));
  drawMap(data.stops, frame);
  if (!presenceTimer) {
    presenceTimer = setInterval(() => {
      if (!document.hidden && trip) drawMap(trip.stops);
    }, 30000);
  }
}

async function receiveEvents() {
  if (connecting || !account) return;
  connecting = true;
  try {
    while (account) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let reader;
      try {
        const response = await request('stream', undefined, account.credential, controller.signal);
        if (!response.headers.get('content-type')?.startsWith('text/event-stream') || !response.body) {
          const error = new Error('الخادم لا يرسل بث المواقع اللحظي.');
          error.status = 503;
          throw error;
        }
        reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let pending = '';
        while (true) {
          const {value, done} = await reader.read();
          if (done) break;
          pending += value;
          let boundary;
          while ((boundary = pending.indexOf('\n\n')) >= 0) {
            const event = pending.slice(0, boundary);
            pending = pending.slice(boundary + 2);
            if (!event.startsWith('data: ')) continue;
            renderTrip(JSON.parse(event.slice(6)), !trip);
            clearTimeout(timeout);
          }
        }
      } catch (error) {
        if ([401, 403, 404].includes(error.status)) {
          if (sharingTimer != null) void stopSharing();
          status(error.message);
          return;
        }
      } finally {
        clearTimeout(timeout);
        if (reader) {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
        controller.abort();
      }

      await new Promise(resolve => setTimeout(resolve, 30000));
    }
  } finally { connecting = false; }
}

async function changeTrip(action, input) {
  try {
    await request(action, input);
    status('');
  } catch (error) { status(error.message); }
}

function setLiveView(enabled) {
  liveView = enabled;
  if (!enabled) { stopRouteFollow(); if (trip) drawMap(trip.stops, true); }
  document.body.toggleAttribute('data-trip-live', enabled);
  el('trip-start').hidden = enabled;
  el('trip-menu').hidden = !enabled;
  el('trip-tools').hidden = enabled;
  el('trip-menu').setAttribute('aria-expanded', 'false');
  el('trip-guidance-start').hidden = !enabled || followWatch != null;
  el('trip-exit-live').hidden = !enabled;
  el('trip-live-members').hidden = !enabled;
  el('trip-show-all').hidden = !enabled;
  el('trip-members-panel').removeAttribute('data-trip-open');
  el('trip-live-members').setAttribute('aria-expanded', 'false');
  if (enabled && trip) {
    window.scrollTo(0, 0);
    requestAnimationFrame(() => { if (liveView && !followingRoute) drawMap(trip.stops, true); });
  }
}

function enterTrip(payload, enterLive = false) {
  const {trip: snapshot, ...membership} = payload;
  account = membership;
  invite = membership.invite;
  history.replaceState(null, '', '#' + invite);
  try { sessionStorage.setItem('hail-trip-' + invite, JSON.stringify(account)); } catch {}
  status('');
  renderTrip(snapshot, !trip);
  if (enterLive) setLiveView(true);
  void receiveEvents();
}

async function saveLocalTrip() {
  if (!pendingCreation || savingTrip) return;
  savingTrip = true;
  el('trip-save').hidden = false;
  el('trip-save-retry').hidden = true;
  const message = el('trip-save-status');
  message.textContent = 'يجري حفظ الرحلة للمشاركة…';
  try {
    const payload = await request('create', pendingCreation, undefined, AbortSignal.timeout(20000));
    enterTrip(payload);
    pendingCreation = null;
    el('trip-save').hidden = true;
    status('رابط الدعوة جاهز في قائمة ☰.');
  } catch {
    message.textContent = 'تعذّر حفظ الرحلة للمشاركة. يمكنك متابعة الملاحة على جهازك.';
    el('trip-save-retry').hidden = false;
  } finally { savingTrip = false; }
}

el('trip-save-retry').addEventListener('click', () => void saveLocalTrip());

el('trip-form').addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const message = el('trip-create-status');
  const submit = el('trip-submit');
  const name = String(data.get('name') || '').trim();
  const title = String(data.get('title') || '').trim() || 'رحلة جماعية';
  if (!name) {
    message.textContent = 'اكتب اسمك في الرحلة.';
    return;
  }
  if (!invite && draft.length < 2) {
    message.textContent = stopCandidate
      ? 'اضغط + لحفظ المحطة المحددة. يلزم إضافة محطتين على الأقل.'
      : 'أضف محطتين على الأقل بزر +، ثم أعد المحاولة.';
    return;
  }
  if (!invite && stopCandidate) {
    message.textContent = 'لديك محطة محددة. اضغط + لإضافتها قبل إنشاء الرحلة.';
    return;
  }
  if (!invite) {
    const stops = draft.map(stop => ({name: stop.name, point: stop.point.map(value => Number(value.toFixed(6)))}));
    const creation_key = Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('');
    pendingCreation = {name, title, stops, creation_key};
    renderTrip({title, stops: pendingCreation.stops, active: 0, meeting: null,
      members: [{id: 'local', name, role: 'owner', location: null}]}, true);
    setLiveView(true);
    void calculateRoute(true);
    void saveLocalTrip();
    return;
  }
  submit.disabled = true;
  message.textContent = invite ? 'يجري الانضمام…' : 'يجري إنشاء الرحلة…';
  try {
    const signal = AbortSignal.timeout(20000);
    const payload = await request('join', {invite, name}, undefined, signal);
    enterTrip(payload, true);
  } catch (error) {
    message.textContent = ['TimeoutError', 'AbortError', 'TypeError'].includes(error.name)
      ? 'لم يصل رد خادم الرحلات. محطاتك ما زالت هنا. تحقّق من الاتصال ثم أعد المحاولة.'
      : error.message;
  } finally { submit.disabled = false; }
});

async function autoJoin() {
  el('trip-form').hidden = true;
  status('يجري الانضمام إلى الرحلة…');
  try {
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(2)), n => n.toString(16).padStart(2, '0')).join('');
    const payload = await request('join', {invite, name: 'مشارك ' + suffix});
    enterTrip(payload, true);
    el('trip-member-name').focus({preventScroll: true});
  } catch (error) {
    el('trip-form').hidden = false;
    status(error.message);
  }
}

el('trip-start').addEventListener('click', () => {
  setLiveView(true);
  void calculateRoute(true);
});
el('trip-menu').addEventListener('click', event => {
  const tools = el('trip-tools');
  tools.hidden = !tools.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!tools.hidden));
});
el('trip-show-all').addEventListener('click', () => {
  followingRoute = false;
  if (trip) drawMap(trip.stops, true);
});
el('trip-recenter').addEventListener('click', () => {
  followingRoute = true;
  if (ownPosition) map.follow(ownPosition, ownHeading, true);
});
el('trip-exit-live').addEventListener('click', () => setLiveView(false));
el('trip-live-members').addEventListener('click', event => {
  const open = el('trip-members-panel').toggleAttribute('data-trip-open');
  event.currentTarget.setAttribute('aria-expanded', String(open));
});

async function shareTrip(useSystemShare) {
  const link = el('invite-link');
  link.value = location.href;
  el('invite-label').hidden = false;
  try {
    if (useSystemShare && navigator.share) {
      await navigator.share({title: trip.title, url: link.value});
      return;
    }
    await navigator.clipboard.writeText(link.value);
    status('نُسخ رابط الدعوة. تنتهي الرحلة بعد ٢٤ ساعة من إنشائها.');
  } catch (error) { if (error.name !== 'AbortError') link.select(); }
}
el('trip-share').addEventListener('click', () => shareTrip(true));
el('trip-copy').addEventListener('click', () => shareTrip(false));

function openNameForm(currentName, focus = true) {
  const input = el('trip-member-name');
  el('trip-name-form').hidden = false;
  input.value = /^مشارك [a-f0-9]{4}$/.test(currentName || '') ? '' : currentName || '';
  if (focus) input.focus({preventScroll: true});
}

el('trip-edit-name').addEventListener('click', () => {
  openNameForm(trip?.members.find(person => person.id === account?.id)?.name);
});

el('trip-name-form').addEventListener('submit', async event => {
  event.preventDefault();
  const name = el('trip-member-name').value.trim();
  if (!name) return;
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  try {
    await request('rename', {name}, undefined, AbortSignal.timeout(12000));
    savedParticipantName = true;
    const person = trip.members.find(person => person.id === account.id);
    if (person) person.name = name;
    el('trip-name-status').textContent = '';
    el('trip-name-form').hidden = true;
    renderTrip(trip);
  } catch (error) { el('trip-name-status').textContent = error.message || 'تعذر حفظ الاسم.'; }
  finally { button.disabled = false; }
});

function disableSharingTimer() {
  clearInterval(sharingTimer);
  sharingTimer = null;
  sharingGeneration++;
  locating = false;
  el('trip-location').textContent = 'مشاركة موقعي';
}

async function stopSharing() {
  disableSharingTimer();
  if (followWatch == null) ownPosition = null;
  el('trip-location').disabled = true;
  await sending;
  await changeTrip('stop', {});
  el('trip-location').disabled = !currentDestination();
}

function refreshSharedLocation(generation) {
  if (sharingTimer == null || locating || sending) return;
  locating = true;
  navigator.geolocation.getCurrentPosition(({coords}) => {
    if (generation !== sharingGeneration) return;
    locating = false;
    updateOwnPosition(coords);
    if (trip) drawMap(trip.stops);
    sending = request('location', {point: [coords.longitude, coords.latitude]}, undefined, AbortSignal.timeout(12000))
      .catch(() => {}).finally(() => { sending = null; });
  }, error => {
    if (generation !== sharingGeneration) return;
    locating = false;
    if (error.code === 1) {
      void stopSharing().then(() => status('إذن الموقع مرفوض. فعّله من إعدادات المتصفح لتشارك موقعك.'));
    }
  }, {enableHighAccuracy: true, timeout: 12000, maximumAge: 0});
}

el('trip-location').addEventListener('click', async () => {
  if (sharingTimer != null) { await stopSharing(); return; }
  if (!navigator.geolocation || !isSecureContext) { status('تحديد الموقع يحتاج اتصال HTTPS.'); return; }
  const member = trip?.members.find(person => person.id === account?.id);
  if (account?.role === 'member' && !savedParticipantName && /^مشارك [a-f0-9]{4}$/.test(member?.name || '')) {
    openNameForm(member.name);
    return;
  }
  el('trip-location').textContent = 'إيقاف مشاركة موقعي';
  const generation = ++sharingGeneration;
  sharingTimer = setInterval(() => refreshSharedLocation(generation), 30000);
  refreshSharedLocation(generation);
});

el('trip-meet').addEventListener('click', () => setMeetingMode(!meetingMode));
el('trip-meet-clear').addEventListener('click', () => changeTrip('meeting', {meeting: null}));
el('trip-next').addEventListener('click', () => changeTrip('advance', {active: trip.active}));
function stopRouteFollow() {
  if (followWatch != null) navigator.geolocation.clearWatch(followWatch);
  followWatch = null;
  followingRoute = false;
  el('trip-recenter').hidden = true;
  el('trip-guidance-stop').hidden = true;
  el('trip-guidance-start').hidden = !liveView;
  document.body.removeAttribute('data-trip-guiding');
}

function updateOwnPosition(coords) {
  const point = [coords.longitude, coords.latitude];
  const previous = ownPosition;
  if (Number.isFinite(coords.heading)) ownHeading = coords.heading * Math.PI / 180;
  else if (previous && Math.hypot(point[0] - previous[0], point[1] - previous[1]) > .00002) {
    ownHeading = Math.atan2((point[0] - previous[0]) * Math.cos(point[1] * Math.PI / 180), point[1] - previous[1]);
  }
  ownPosition = point;
  el('trip-map-center').hidden = false;
}

function startRouteFollow() {
  if (!liveView || !ownPosition || followWatch != null || manualOrigin) return;
  followingRoute = true;
  document.body.setAttribute('data-trip-guiding', '');
  el('trip-tools').hidden = true;
  el('trip-menu').setAttribute('aria-expanded', 'false');
  el('trip-guidance-start').hidden = true;
  el('trip-guidance-stop').hidden = false;
  el('trip-recenter').hidden = false;
  map.follow(ownPosition, ownHeading, true);
  followWatch = navigator.geolocation.watchPosition(({coords}) => {
    if (followWatch == null) return;
    updateOwnPosition(coords);
    if (followingRoute) map.follow(ownPosition, ownHeading);
    drawMap(trip.stops);
  }, () => {
    el('trip-routing-status').textContent = 'تعذّر تحديث اتجاه السير حاليًا.';
  }, {enableHighAccuracy: true, timeout: 15000, maximumAge: 2000});
}

function applyRoute(index) {
  const route = routeChoices[index];
  if (!route) return;
  selectedRoute = index;
  routePoints = route.geometry.coordinates;
  el('trip-routing-status').textContent = format.format(route.distance / 1000) + ' كم · ' +
    format.format(Math.ceil(route.duration / 60)) + ' دقيقة تقريبًا';
  drawMap(trip.stops, !followingRoute);
}
el('trip-guidance-start').addEventListener('click', () => {
  if (routePoints.length && ownPosition && !manualOrigin) startRouteFollow();
  else void calculateRoute(true, manualOrigin);
});
el('trip-guidance-stop').addEventListener('click', () => {
  stopRouteFollow();
  drawMap(trip.stops, true);
});
el('trip-route-choice').addEventListener('change', event => applyRoute(Number(event.currentTarget.value)));

function setOriginPicker(enabled) {
  pickingOrigin = enabled;
  el('trip-pick-origin').setAttribute('aria-pressed', String(enabled));
  if (enabled) {
    el('trip-start-location').hidden = false;
    el('trip-routing-status').textContent = 'اضغط على الخريطة لتحديد نقطة الانطلاق.';
    el('trip-atlas-points').focus({preventScroll: true});
  }
}

function requestGpsRoute() {
  manualOrigin = null;
  setOriginPicker(false);
  void calculateRoute(true);
}

el('trip-request-location').addEventListener('click', requestGpsRoute);
el('trip-map-locate').addEventListener('click', requestGpsRoute);
el('trip-pick-origin').addEventListener('click', () => setOriginPicker(!pickingOrigin));
el('trip-map-center').addEventListener('click', () => {
  if (!ownPosition) { requestGpsRoute(); return; }
  followingRoute = followWatch != null;
  if (followingRoute) map.follow(ownPosition, ownHeading, true);
  else map.centerAt(ownPosition);
});

async function calculateRoute(startImmediately = false, origin = manualOrigin) {
  const target = currentDestination();
  if (!target) return;
  const locationActions = el('trip-start-location');
  if (!origin && (!navigator.geolocation || !isSecureContext)) {
    locationActions.hidden = false;
    el('trip-routing-status').textContent = 'تحديد الموقع المباشر يحتاج HTTPS. يمكنك تحديد نقطة البدء على الخريطة.';
    return;
  }
  const requestId = ++routeRequest;
  el('trip-guidance-start').hidden = true;
  const message = el('trip-routing-status');
  el('trip-route').disabled = true;
  locationActions.hidden = Boolean(origin);
  message.textContent = origin ? 'يجري حساب الطريق من نقطة البدء المحددة…' : 'يجري طلب موقعك لتحديد نقطة الانطلاق…';
  let foundPosition = false;
  try {
    const coords = origin ? {longitude: origin[0], latitude: origin[1]} : await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      result => resolve(result.coords), reject, {enableHighAccuracy: true, timeout: 12000}));
    if (requestId !== routeRequest) return;
    foundPosition = true;
    updateOwnPosition(coords);
    locationActions.hidden = true;
    if (!origin) {
      manualOrigin = null;
      if (liveView) map.centerAt(ownPosition);
    }
    message.textContent = 'يجري حساب طريق السيارة…';
    const destinations = trip.meeting ? [target.point] : trip.stops.slice(trip.active).map(stop => stop.point);
    const points = [[coords.longitude, coords.latitude], ...destinations]
      .map(point => point.map(value => value.toFixed(6)).join(',')).join(';');
    const result = await fetch('https://routing.openstreetmap.de/routed-car/route/v1/driving/' + points +
      '?overview=full&geometries=geojson&alternatives=true', {referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)});
    const data = await result.json();
    if (!result.ok || data.code !== 'Ok') throw new Error('route');
    if (requestId !== routeRequest) return;
    routeChoices = (data.routes ?? []).filter(path => path.geometry?.coordinates?.length > 1);
    if (!routeChoices.length) throw new Error('route');
    const choice = el('trip-route-choice');
    choice.replaceChildren(...routeChoices.map((path, index) => new Option(
      `مسار ${format.format(index + 1)} · ${format.format(path.distance / 1000)} كم`, String(index))));
    el('trip-route-options').hidden = routeChoices.length < 2;
    const [start, next] = routeChoices[0].geometry.coordinates;
    if (!Number.isFinite(coords.heading)) {
      ownHeading = Math.atan2((next[0] - start[0]) * Math.cos(start[1] * Math.PI / 180), next[1] - start[1]);
    }
    applyRoute(0);
    if (startImmediately && liveView) startRouteFollow();
    if (!liveView) el('trip-atlas-view').scrollIntoView({block: 'center'});
  } catch (error) {
    if (requestId === routeRequest) {
      locationActions.hidden = false;
      message.textContent = foundPosition
        ? 'تعذّر حساب طريق السيارة بين المحطات. تحقق من الاتصال ومن قرب المحطات إلى طرق معروفة.'
        : error.code === 1
          ? 'إذن الموقع مرفوض. فعّله من إعدادات الموقع بجوار عنوان الصفحة أو حدد نقطة البدء على الخريطة.'
          : 'لم يصل موقعك بعد. اضغط «سماح بتحديد موقعي» أو حدد نقطة البدء على الخريطة.';
    }
  } finally {
    if (requestId === routeRequest) {
      el('trip-route').disabled = false;
      el('trip-guidance-start').hidden = !liveView || followWatch != null;
    }
  }
}
el('trip-route').addEventListener('click', () => calculateRoute(liveView));

if (invite) {
  el('trip-join-link').hidden = true;
  el('trip-builder').hidden = true;
  el('trip-submit').textContent = 'انضمام';
  try { account = JSON.parse(sessionStorage.getItem('hail-trip-' + invite)); } catch {}
  if (account?.credential) {
    el('trip-form').hidden = true;
    if (account.role === 'member') setLiveView(true);
    void receiveEvents();
  } else if (/^[a-f0-9]{64}$/.test(invite)) void autoJoin();
  else status('رابط الدعوة غير صالح.');
}
