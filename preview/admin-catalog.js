'use strict';

(() => {
  const get = id => document.getElementById(id);
  const collator = new Intl.Collator('ar',{numeric:true});
  const source = HailRegions.source;
  const params = new URLSearchParams(location.search);
  const editor = get('catalog-editor');
  const form = editor?.querySelector('form');
  const inventory = get('catalog-category-list');
  const onlySource = get('admin-catalog')?.dataset.sourceOnly === 'true';
  const category = get('catalog-category');
  const search = get('catalog-search');
  const sorting = get('catalog-sort');
  const pageSize = 30;
  let base = [], catalog = [], managed = [], edits = {}, configuredCategories = [];
  let page = 0, fileChosen = false, selectedId = params.get('place');
  let requestedCategory = params.get('category') || '';

  function showEditor(place, focus) {
    if (!place || !form) return;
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
    get('catalog-map-link').href = HailRegions.scoped('./#place/' + encodeURIComponent(place.id));
    if (focus) {
      editor.scrollIntoView({block:'start'});
      form.elements.name.focus({preventScroll:true});
    }
  }

  function render() {
    const query = HailData.normalize(search.value);
    const rows = catalog.filter(place =>
      (!onlySource || !place.managedId) &&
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
      const edit = document.createElement(form ? 'button' : 'a');
      edit.textContent = 'تعديل';
      edit.setAttribute('aria-label','تعديل ' + place.name);
      if (form) {
        edit.type = 'button';
        edit.addEventListener('click',()=>showEditor(place,true));
      } else {
        edit.href = HailRegions.scoped('?action=admin&view=catalog&place=' + encodeURIComponent(place.id));
      }
      action.append(edit);
      row.append(action);
      return row;
    }));
  }

  function reload() {
    catalog = HailCatalog.prepare(base,managed,edits,HailRegions.key === 'hail');
    const counts = new Map();
    for (const place of catalog) {
      if (onlySource && place.managedId) continue;
      for (const name of new Set(place.categories)) counts.set(name,(counts.get(name) || 0)+1);
    }
    const names = [...new Set([
      ...counts.keys(), ...configuredCategories,
      ...Object.values(HailCatalog.cityCategories), ...Object.values(HailCatalog.naturalCategoryLabels)
    ])].sort(collator.compare);
    if (inventory) {
      inventory.replaceChildren(...names.map(name=>{
        const row = document.createElement('li');
        const link = document.createElement('a');
        const count = document.createElement('span');
        link.href = HailRegions.scoped('?action=admin&view=catalog&category=' + encodeURIComponent(name));
        link.textContent = name;
        count.textContent = (counts.get(name) || 0) + ' مكان';
        row.append(link,count);
        return row;
      }));
      return;
    }
    const active = requestedCategory || category.value;
    category.replaceChildren(new Option('جميع التصنيفات',''),...names.map(name=>new Option(name,name)));
    category.value = names.includes(active) ? active : '';
    if (category.value) requestedCategory = '';
    render();
    if (editor && (editor.hidden || document.activeElement === document.body)) {
      showEditor(catalog.find(place=>place.id === selectedId),false);
    }
  }

  function read(text, name) {
    return (name.endsWith('.json') ? HailData.readJson(text) : HailData.readKml(text)).places;
  }

  for (const field of [category,search,sorting].filter(Boolean)) {
    field.addEventListener('input',()=>{ page=0; requestedCategory=''; render(); });
  }
  get('catalog-prev')?.addEventListener('click',()=>{ page--; render(); });
  get('catalog-next')?.addEventListener('click',()=>{ page++; render(); });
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
    managed = (data.places || []).filter(place=>(place.region || 'hail') === HailRegions.key);
    edits = data.placeEdits || {};
    configuredCategories = data.categories || [];
    reload();
  }).catch(()=>{ get('catalog-status').append(' تعذّر تحميل تعديلات الخادم.'); });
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
