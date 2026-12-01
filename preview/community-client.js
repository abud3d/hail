'use strict';

const HailCommunity = (() => {
  let state;
  let loadedAt = 0;
  let previousSection;
  const endpoint = './api.php?action=';
  const get = () => {
    if (!state || Date.now() - loadedAt > 3600000) {
      loadedAt = Date.now();
      state = fetch(endpoint + 'community', {signal:AbortSignal.timeout(9000)})
        .then(response => {
          if (!response.ok) throw new Error();
          return response.json();
        }).catch(() => {
          state = undefined;
          return null;
        });
    }
    return state;
  };

  function metric(name) {
    if (!/^https?:$/.test(location.protocol)) return;
    void fetch(endpoint + 'metrics', {method:'POST', keepalive:true,
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({metric:name})}).catch(() => {});
  }

  function section(name) {
    if (previousSection === name) return;
    previousSection = name;
    metric(name);
  }

  function applyContent(data) {
    if (!data?.content) return;
    for (const element of document.querySelectorAll('[data-site-content]')) {
      const value = data.content[element.dataset.siteContent];
      if (value) {
        element.textContent = value;
        element.hidden = false;
      }
    }
  }

  if (/^https?:$/.test(location.protocol)) {
    metric('visit');
    if (document.body.dataset.metricPage) section(document.body.dataset.metricPage);
    void get().then(applyContent);
    document.addEventListener('click', event => {
      const control = event.target.closest('[data-map-category], [data-install-app], #map-place-directions, a[href^="https://"]');
      if (!control) return;
      if (control.matches('[data-map-category]')) {
        metric('category');
        metric('category:' + (control.dataset.mapCategory || 'all'));
      } else if (control.matches('[data-install-app]')) metric('install');
      else if (control.id === 'map-place-directions') metric('directions');
      else metric('outbound');
    });
  }
  return {get, metric, section};
})();
