'use strict';

(() => {
  if (!window.isSecureContext) return;
  const standalone = window.matchMedia('(display-mode: standalone)');
  const buttons = [...document.querySelectorAll('[data-install-app]')];
  const help = document.getElementById('install-help');
  let installPrompt;
  let installed = false;

  function updateButtons() {
    for (const button of buttons) {
      button.hidden = installed || standalone.matches || navigator.standalone === true;
    }
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    updateButtons();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    installPrompt = undefined;
    if (help.open) help.close();
    updateButtons();
  });
  standalone.addEventListener('change', updateButtons);

  function showHelp() {
    const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    document.getElementById('install-instructions').textContent = appleMobile
      ? 'افتح الرابط في سفاري، ثم اضغط مشاركة واختر «إضافة إلى الشاشة الرئيسية»، وبعدها «إضافة».'
      : 'افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية» عند توفر الخيار.';
    if (!help.open) help.showModal();
  }

  for (const button of buttons) {
    button.addEventListener('click', async () => {
      if (!installPrompt) {
        showHelp();
        return;
      }
      const prompt = installPrompt;
      installPrompt = undefined;
      try {
        await prompt.prompt();
      } catch {
        showHelp();
      }
    });
  }
  updateButtons();
})();
