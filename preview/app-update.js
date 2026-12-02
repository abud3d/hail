'use strict';

(() => {
  const notice = document.getElementById('app-update-notice');
  const current = document.documentElement.dataset.appVersion;
  if (!notice || !current || !/^https?:$/.test(location.protocol)) return;
  let newer;
  let checkedAt = 0;
  let checking = false;

  function isNewer(version) {
    if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
    const old = current.split('.').map(Number);
    const next = version.split('.').map(Number);
    const index = next.findIndex((part,i)=>part !== old[i]);
    return index !== -1 && next[index] > old[index];
  }

  async function check() {
    if (document.hidden || checking || Date.now()-checkedAt < 15000) return;
    checking = true;
    checkedAt = Date.now();
    try {
      const response = await fetch('./release.json',{cache:'no-store',signal:AbortSignal.timeout(7000)});
      if (!response.ok) return;
      const {version} = await response.json();
      if (typeof version !== 'string' || !isNewer(version) || newer === version) return;
      newer = version;
      notice.querySelector('strong').textContent = 'يتوفر تحديث جديد (' + version + ')';
      notice.hidden = false;
    } catch {} finally {
      checking = false;
    }
  }

  document.getElementById('app-update-apply').addEventListener('click', () => {
    if (!newer) return;
    const url = new URL(location.href);
    url.searchParams.set('app-build',newer);
    location.replace(url.href);
  });
  document.getElementById('app-update-dismiss').addEventListener('click',()=>{ notice.hidden = true; });
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('focus',check);
  void check();
})();
