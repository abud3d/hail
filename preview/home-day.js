'use strict';

(() => {
  const element = id => document.getElementById(id);
  const city = element('home-city');
  const zone = 'Asia/Riyadh';
  const gregorian = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {dateStyle:'full', timeZone:zone});
  const hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {dateStyle:'long', timeZone:zone});
  const clock = new Intl.DateTimeFormat('ar-SA', {hour:'numeric', minute:'2-digit', timeZone:zone});
  const number = new Intl.NumberFormat('ar-SA', {maximumFractionDigits:0});
  const prayers = Object.entries({Fajr:'الفجر', Dhuhr:'الظهر', Asr:'العصر', Maghrib:'المغرب', Isha:'العشاء'});
  const coordinates = {
    'hail':[27.52,41.69],
    'baqaa':[27.91,42.39],
    'ghazalah':[26.81,41.33],
    'riyadh':[24.71,46.67],
    'buraidah':[26.33,43.98],
    'madinah':[24.47,39.61],
    'makkah':[21.42,39.83],
    'jeddah':[21.54,39.17],
    'dammam':[26.42,50.09],
    'abha':[18.22,42.5],
    'tabuk':[28.38,36.57],
    'jazan':[16.8947,42.558],
    'sabya':[17.15023,42.6215],
    'abu-arish':[16.96887,42.83251],
    'samtah':[16.59601,42.94435],
    'najran':[17.49326,44.12766],
    'sharurah':[17.49083,47.11262],
    'khobar':[26.283,50.2],
    'dhahran':[26.267,50.15],
    'jubail':[27.0174,49.62251],
    'hofuf':[25.36467,49.58764],
    'hafar-al-batin':[28.43417,45.96361],
    'sakaka':[29.96974,40.20641],
    'dumat-al-jandal':[29.81,39.87],
    'qurayyat':[31.33176,37.34282],
    'al-bahah':[20.01288,41.46767],
    'baljurashi':[19.8294,41.62278],
    'khamis-mushait':[18.3,42.733333],
    'bisha':[19.98435,42.62088],
    'muhayil-asir':[18.54639,42.04889]
  };
  let dayKey = '', request, prayerTimer, alertsRequested = false;
  const pageCity = Object.hasOwn(coordinates, document.body.dataset.city) ? document.body.dataset.city : 'hail';
  const regionKey = document.body.dataset.region || 'hail';
  const regionLabels = {
    hail:'حائل', riyadh:'الرياض', qassim:'القصيم', makkah:'مكة المكرمة',
    northern:'الحدود الشمالية', madinah:'المدينة المنورة', asir:'عسير',
    bahah:'الباحة', tabuk:'تبوك', jawf:'الجوف', najran:'نجران',
    eastern:'الشرقية', jazan:'جازان'
  };
  const regionName = document.body.dataset.ncmRegionName || regionLabels[regionKey] || 'المنطقة المحددة';
  const cityPaths = {
    'hail':'/',
    'baqaa':'/cities/baqaa/',
    'ghazalah':'/cities/ghazalah/',
    'riyadh':'/cities/riyadh/',
    'buraidah':'/cities/buraidah/',
    'madinah':'/cities/madinah/',
    'makkah':'/cities/makkah/',
    'jeddah':'/cities/jeddah/',
    'dammam':'/cities/dammam/',
    'abha':'/cities/abha/',
    'tabuk':'/cities/tabuk/',
    'jazan':'/cities/jazan/',
    'sabya':'/cities/sabya/',
    'abu-arish':'/cities/abu-arish/',
    'samtah':'/cities/samtah/',
    'najran':'/cities/najran/',
    'sharurah':'/cities/sharurah/',
    'khobar':'/cities/khobar/',
    'dhahran':'/cities/dhahran/',
    'jubail':'/cities/jubail/',
    'hofuf':'/cities/hofuf/',
    'hafar-al-batin':'/cities/hafar-al-batin/',
    'sakaka':'/cities/sakaka/',
    'dumat-al-jandal':'/cities/dumat-al-jandal/',
    'qurayyat':'/cities/qurayyat/',
    'al-bahah':'/cities/al-bahah/',
    'baljurashi':'/cities/baljurashi/',
    'khamis-mushait':'/cities/khamis-mushait/',
    'bisha':'/cities/bisha/',
    'muhayil-asir':'/cities/muhayil-asir/'
  };
  if (city && cityPaths[pageCity]) city.value = pageCity;

  function dayOf(date) {
    return new Date(+date + 3 * 3600000).toISOString().slice(0,10);
  }

  async function json(url, signal) {
    const timeout = AbortSignal.timeout(9000);
    const response = await fetch(url, {signal:signal ? AbortSignal.any([signal, timeout]) : timeout});
    if (!response.ok) throw new Error('Data unavailable');
    return response.json();
  }

  function appendValue(list, label, value) {
    const box = document.createElement('div');
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    box.append(term, detail);
    list.append(box);
  }

  function prayerTime(day, time) {
    if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Invalid prayer time');
    const value = new Date(day + 'T' + time + ':00+03:00');
    if (Number.isNaN(+value)) throw new Error('Invalid prayer time');
    return value;
  }

  async function prayerSchedule(day, location, signal) {
    const params = new URLSearchParams({...location, method:'4'});
    const source = await json('https://api.aladhan.com/v1/timings/' +
      day.split('-').reverse().join('-') + '?' + params, signal);
    return prayers.map(([key, label]) => [label, prayerTime(day, source.data.timings[key])]);
  }

  async function showPrayers(day, location, signal) {
    const list = element('home-prayer-list');
    const status = element('home-prayer-next');
    try {
      const schedule = await prayerSchedule(day, location, signal);
      if (signal.aborted) return;
      list.replaceChildren();
      for (const [label, time] of schedule) appendValue(list, label, clock.format(time));

      async function showNext() {
        if (signal.aborted) return;
        if (day !== dayOf(new Date())) {
          if (['home','city'].includes(document.body.dataset.page)) refreshDay();
          return;
        }
        let next = schedule.find(([, time]) => +time > Date.now());
        const tomorrow = !next;
        try {
          if (tomorrow) {
            const nextDay = dayOf(new Date(Date.now() + 86400000));
            [next] = await prayerSchedule(nextDay, location, signal);
          }
          if (signal.aborted) return;
          const [label, time] = next;
          status.textContent = 'الصلاة القادمة: ' + label + (tomorrow ? ' غدًا' : '') + ' · ' + clock.format(time);
        } catch {
          if (!signal.aborted) status.textContent = 'تعذّر تحميل وقت الصلاة القادمة.';
        }
        if (signal.aborted) return;
        const midnight = +new Date(day + 'T00:00:00+03:00') + 86400000;
        prayerTimer = setTimeout(showNext, Math.max(1, Math.min(next ? +next[1] : midnight, midnight) - Date.now()));
      }
      await showNext();
    } catch {
      if (!signal.aborted) status.textContent = 'تعذّر تحميل مواقيت الصلاة.';
    }
  }

  function weatherName(code) {
    if (code === 0) return 'صحو';
    if (code === 1 || code === 2) return 'غائم جزئيًا';
    if (code === 3) return 'غائم';
    if (code === 45 || code === 48) return 'ضباب';
    if (code >= 51 && code <= 57) return 'رذاذ';
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'أمطار';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'ثلوج';
    if (code >= 95 && code <= 99) return 'عواصف رعدية';
    return 'الطقس غير متاح';
  }

  const temperature = value => number.format(value) + '°م';

  async function showWeather(location, signal) {
    const status = element('home-weather-summary');
    const params = new URLSearchParams({...location, timezone:zone, forecast_days:'1',
      current:'temperature_2m,weather_code', hourly:'temperature_2m,weather_code',
      daily:'temperature_2m_min,temperature_2m_max'});
    try {
      const data = await json('https://api.open-meteo.com/v1/forecast?' + params, signal);
      if (signal.aborted) return;
      const {current, daily, hourly} = data;
      if (![current.temperature_2m, daily.temperature_2m_min[0], daily.temperature_2m_max[0]].every(Number.isFinite)) {
        throw new Error('Invalid temperatures');
      }
      status.textContent = weatherName(current.weather_code) + ' · الآن ' + temperature(current.temperature_2m) +
        ' · الصغرى ' + temperature(daily.temperature_2m_min[0]) + ' · العظمى ' + temperature(daily.temperature_2m_max[0]);
      const list = element('home-weather-hours');
      for (const hour of [6, 10, 14, 18, 22]) {
        const value = hourly.temperature_2m[hour];
        if (Number.isFinite(value)) {
          const time = new Date(hourly.time[hour] + ':00+03:00');
          appendValue(list, clock.format(time), temperature(value) + ' · ' + weatherName(hourly.weather_code[hour]));
        }
      }
    } catch {
      if (!signal.aborted) status.textContent = 'تعذّر تحميل توقعات الطقس.';
    }
  }

  async function showAlerts() {
    const status = element('home-alert-status');
    const list = element('home-alert-list');
    try {
      const endpoint = new URL('/weather-alerts.php', location.origin);
      endpoint.searchParams.set('region', regionKey);
      const {alerts} = await json(endpoint.href);
      const items = alerts.map(alert => {
        if (!/^https:\/\/www\.ncm\.gov\.sa\/ar\/early-warning\/\d+$/.test(alert.url)) throw new Error('Invalid alert URL');
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = alert.url;
        link.textContent = alert.level + ' · ' + alert.event;
        item.append(link);
        return item;
      });
      list.replaceChildren(...items);
      list.hidden = !items.length;
      status.textContent = items.length ? '' : 'لا تظهر تنبيهات لمنطقة ' + regionName + ' في القائمة الرسمية الحالية.';
    } catch {
      status.textContent = 'تعذّر جلب التنبيهات. تحقق من صفحة الإنذار المبكر.';
    }
  }

  function refreshDay() {
    if (!['home','city'].includes(document.body.dataset.page) || !city) return;
    const date = new Date();
    const day = dayOf(date);
    const key = day + ':' + pageCity;
    if (key === dayKey) return;
    dayKey = key;
    request?.abort();
    clearTimeout(prayerTimer);
    request = new AbortController();
    const [latitude, longitude] = coordinates[pageCity];
    element('home-gregorian').dateTime = day;
    element('home-gregorian').textContent = gregorian.format(date);
    element('home-hijri').textContent = hijri.format(date);
    element('home-prayer-list').replaceChildren();
    element('home-weather-hours').replaceChildren();
    element('home-prayer-next').textContent = 'جارٍ تحميل المواقيت…';
    element('home-weather-summary').textContent = 'جارٍ تحميل الطقس…';
    void showPrayers(day, {latitude, longitude}, request.signal);
    void showWeather({latitude, longitude}, request.signal);
    if (!alertsRequested) {
      alertsRequested = true;
      void showAlerts();
    }
  }

  city.addEventListener('change', () => {
    const destination = cityPaths[city.value];
    if (destination) location.assign(destination);
  });
  window.addEventListener('hashchange', refreshDay);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshDay();
  });
  refreshDay();
})();
