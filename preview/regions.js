'use strict';

const HailRegions = (() => {
  const maps = {
    hail:['حائل','18fBeGiAoVbLTGNcJoXR2NQUpuaInXepi',[41.69,27.52]],
    riyadh:['الرياض','1zDvUx5fza1RvGTDpoDrx2YeMRrmvbNKe',[46.68,24.71]],
    qassim:['القصيم','1uife5mhtb6LyfjWfsSSEk6wuq-R1Nkcq',[43.98,26.36]],
    makkah:['مكة المكرمة','1RAERgQNPG6IWwKkK3svbmQNOh8moerCW',[39.83,21.42]],
    northern:['الحدود الشمالية','1Ca79X7Y82zn1FWqZlJlgtxaCc4VSD1_X',[41.04,30.99]],
    madinah:['المدينة المنورة','1nB9BEpJwKrBUpNZl0r81Nw8dbLfQhUiw',[39.61,24.47]],
    asir:['عسير','1Ph5YSXGpngGB61eOnlD-5u0LdtBsQN-N',[42.51,18.22]],
    bahah:['الباحة','1_Mwi6VATi5tWg-UoFsxnVEjdSbiHXNnU',[41.47,20.01]],
    tabuk:['تبوك','1ex2Fz9YoPgxm5W0WiEJ7GU6HYDhSnVdJ',[36.57,28.38]],
    jawf:['الجوف','1HqaIi2Hp02lQelti20ago_cgtA7fMUcs',[40.21,29.97]],
    najran:['نجران','1WsNswtQtjCouYxJC_7RsdIvwoM_5K30C',[44.13,17.49]],
    eastern:['الشرقية','1SPQZ7GkcngMUjwMhYqrw-ANgddZrY7y6',[50.10,26.42]],
    jazan:['جازان','12vYaqBx9aijU5r-cIR7NUwNv-xAHafaw',[42.55,16.89]]
  };
  const params = new URLSearchParams(location.search);
  const requested = params.get('region');
  const key = Object.hasOwn(maps,requested) ? requested : 'hail';
  const [name,mid,regionPoint] = maps[key];
  const cityCenters = {
    'baqaa':[42.39,27.91],
    'ghazalah':[41.33,26.81],
    'riyadh':[46.67,24.71],
    'buraidah':[43.98,26.33],
    'madinah':[39.61,24.47],
    'makkah':[39.83,21.42],
    'jeddah':[39.17,21.54],
    'dammam':[50.09,26.42],
    'abha':[42.5,18.22],
    'tabuk':[36.57,28.38],
    'jazan':[42.56111,16.88917],
    'sabya':[42.62537,17.1495],
    'abu-arish':[42.83251,16.96887],
    'samtah':[42.94435,16.59601],
    'najran':[44.12766,17.49326],
    'sharurah':[47.11262,17.49083],
    'khobar':[50.2,26.283],
    'dhahran':[50.11396,26.28864],
    'jubail':[49.62251,27.0174],
    'hofuf':[49.58764,25.36467],
    'hafar-al-batin':[45.966578,28.43609],
    'sakaka':[40.20641,29.96974],
    'dumat-al-jandal':[39.86673,29.80592],
    'qurayyat':[37.34282,31.33176],
    'al-bahah':[41.46767,20.01288],
    'baljurashi':[41.5572,19.8594],
    'khamis-mushait':[42.721975,18.310606],
    'bisha':[42.6,20],
    'muhayil-asir':[42.04889,18.54639],
    'qatif':[50.004439,26.564551],
    'ras-tanura':[50.05278,26.70639],
    'khafji':[48.49556,28.42111],
    'abqaiq':[49.6688,25.93402],
    'farasan':[41.98333,16.70583],
    'hubuna':[44.02316,17.85185],
    'al-aqiq':[41.65601,20.28364],
    'al-mandaq':[41.2333,20.1833],
    'rijal-almaa':[42.27361,18.2125],
    'sarat-abidah':[43.13264,18.0874],
    'tanomah':[42.17026,18.95353],
    'al-namas':[42.12009,19.14547]
  };
  const city = params.get('city');
  const point = Object.hasOwn(cityCenters,city) ? cityCenters[city] : regionPoint;
  const source = 'https://www.google.com/maps/d/kml?' + new URLSearchParams({mid,forcekml:'1'});

  function scoped(address) {
    const url = new URL(address,location.href);
    if (key !== 'hail') url.searchParams.set('region',key);
    return url.href;
  }

  for (const select of document.querySelectorAll('[data-region-picker]')) {
    select.replaceChildren(...Object.entries(maps).map(([id,[label]])=>new Option(label,id)));
    select.value = key;
    const pin = select.closest('[data-map-region-icon]');
    if (pin) {
      pin.title = 'اختيار المنطقة · ' + name;
      select.setAttribute('aria-label',pin.title);
    }
    select.addEventListener('change',()=>{
      const next = new URL(location.href);
      for (const filter of ['map-search','category','place','page','saved','view','city']) {
        if (filter !== 'view' || next.searchParams.get('action') !== 'admin') next.searchParams.delete(filter);
      }
      if (select.value === 'hail') next.searchParams.delete('region');
      else next.searchParams.set('region',select.value);
      if (next.hash.startsWith('#place/')) next.hash = '#atlas';
      location.assign(next);
    });
  }
  for (const link of document.querySelectorAll('[data-region-link], .home-category-grid a')) {
    link.href = scoped(link.href);
  }
  for (const nameField of document.querySelectorAll('[data-region-name]')) nameField.textContent = name;
  for (const input of document.querySelectorAll('[data-region-input]')) {
    input.value = key;
    input.disabled = key === 'hail';
  }
  return {key,name,source,point,scoped};
})();
