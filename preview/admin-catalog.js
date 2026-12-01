'use strict';

(() => {
  const get = id => document.getElementById(id);
  const collator = new Intl.Collator('ar',{numeric:true});
  const source = 'https://www.google.com/maps/d/kml?mid=18fBeGiAoVbLTGNcJoXR2NQUpuaInXepi&forcekml=1';
  const params = new URLSearchParams(location.search);
  const editor = get('catalog-editor');
  const form = editor.querySelector('form');
  const category = get('catalog-category');
  const search = get('catalog-search');
  const sorting = get('catalog-sort');
  const pageSize = 30;
  let base = [], catalog = [], managed = [], edits = {}, configuredCategories = [];
  let page = 0, fileChosen = false, selectedId = params.get('place');

  function showEditor(place, focus) {
    if (!place) return;
    selectedId = place.id;
    editor.hidden = false;
    form.elements.place.value = place.id;
    form.elements.name.value = place.name;
    form.elements.categories.value = place.categories.join('\n');
    form.elements.description.value = place.description || '';
    const point = place.type === 'Point';
    get('catalog-coordinates').hidden = !point;
    for (const field of [form.elements.lon,form.elements.lat]) {
      field.disabled = !point;
      field.required = point;
    }
    if (point) [form.elements.lon.value,form.elements.lat.value] = place.coordinates[0];
    get('catalog-map-link').href = './#place/' + encodeURIComponent(place.id);
    if (focus) {
      editor.scrollIntoView({block:'start'});
      form.elements.name.focus({preventScroll:true});
    }
  }

  function render() {
    const query = HailData.normalize(search.value);
    const rows = catalog.filter(place =>
      (!category.value || place.categories.includes(category.value)) &&
      (!query || [place.name,place.aliases || '',place.description || ''].some(text=>HailData.normalize(text).includes(query))));
    if (sorting.value === 'reverse') rows.reverse();
    if (sorting.value === 'category') rows.sort((a,b)=>collator.compare(a.categories[0] || '',b.categories[0] || ''));
    const pages = Math.max(1,Math.ceil(rows.length/pageSize));
    page = Math.min(page,pages-1);
    get('catalog-count').textContent = rows.length + ' مكانًا · الصفحة ' + (page+1) + ' من ' + pages;
    get('catalog-prev').disabled = page === 0;
    get('catalog-next').disabled = page+1 >= pages;
    get('catalog-rows').replaceChildren(...rows.slice(page*pageSize,(page+1)*pageSize).map(place=>{
      const row = document.createElement('tr');
      for (const value of [place.name,place.categories.join(' · ') || '—',place.type === 'Point' ? 'نقطة' : 'مسار']) {
        const field = document.createElement('td');
        field.textContent = value;
        row.append(field);
      }
      const action = document.createElement('td');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = 'تعديل';
      edit.setAttribute('aria-label','تعديل ' + place.name);
      edit.addEventListener('click',()=>showEditor(place,true));
      action.append(edit);
      row.append(action);
      return row;
    }));
  }

  function reload() {
    catalog = HailCatalog.prepare(base,managed,edits);
    const active = category.value;
    const names = [...new Set([...catalog.flatMap(place=>place.categories),...configuredCategories])].sort(collator.compare);
    category.replaceChildren(new Option('جميع التصنيفات',''),...names.map(name=>new Option(name,name)));
    category.value = names.includes(active) ? active : '';
    render();
    if (editor.hidden || document.activeElement === document.body) {
      showEditor(catalog.find(place=>place.id === selectedId),false);
    }
  }

  function read(text, name) {
    return (name.endsWith('.json') ? HailData.readJson(text) : HailData.readKml(text)).places;
  }

  for (const field of [category,search,sorting]) {
    field.addEventListener('input',()=>{ page=0; render(); });
  }
  get('catalog-prev').addEventListener('click',()=>{ page--; render(); });
  get('catalog-next').addEventListener('click',()=>{ page++; render(); });
  get('catalog-file').addEventListener('change',async event=>{
    const file = event.currentTarget.files[0];
    if (!file) return;
    fileChosen = true;
    try {
      if (file.size > HailData.maxSize) throw new Error('الحد الأقصى ٢٥ ميغابايت.');
      base = read(await file.text(),file.name.toLowerCase());
      reload();
      get('catalog-status').textContent = 'تمت قراءة الملف المحلي في المتصفح.';
    } catch (error) {
      get('catalog-status').textContent = error.message || 'تعذّر قراءة الملف.';
    }
  });
  reload();
  void fetch('./api.php?action=community',{signal:AbortSignal.timeout(9000)}).then(async response=>{
    if (!response.ok) throw new Error();
    const data = await response.json();
    managed = data.places || [];
    edits = data.placeEdits || {};
    configuredCategories = data.categories || [];
    reload();
  }).catch(()=>{ get('catalog-count').textContent += ' · تعذّر تحميل تعديلات الخادم.'; });
  get('catalog-status').textContent = 'يجري تحميل الخريطة المصدر…';
  void fetch(source,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)}).then(async response=>{
    if (!response.ok) throw new Error();
    const file = await response.blob();
    if (file.size > HailData.maxSize) throw new Error();
    const places = read(await file.text(),'map.kml');
    if (fileChosen) return;
    base = places;
    reload();
    get('catalog-status').textContent = 'تم تحميل الأماكن من الخريطة المصدر والبيانات المدمجة.';
  }).catch(()=>{
    if (!fileChosen) get('catalog-status').textContent = 'تعذّر جلب الخريطة المصدر. تظهر البيانات المدمجة، ويمكنك فتح نسخة KML محلية لعرض البقية.';
  });
})();
