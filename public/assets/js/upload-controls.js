(() => {
  'use strict';

  function enhance(input) {
    if (input.closest('.riwaq-upload') || input.dataset.nativeOnly !== undefined) return;
    const zone = document.createElement('span');
    zone.className = 'riwaq-upload';
    const status = document.createElement('small');
    status.setAttribute('role', 'status');
    status.textContent = 'تقدر تسحب الملفات هنا أو تختارها بالضغط.';
    input.before(zone);
    zone.append(input, status);

    const dragFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
    function matches(file) {
      const accept = input.accept.toLowerCase().split(',').map((item) => item.trim()).filter(Boolean);
      const mime = file.type.toLowerCase();
      const name = file.name.toLowerCase();
      return !accept.length || accept.some((item) => item.startsWith('.') ? name.endsWith(item)
        : item.endsWith('/*') ? mime.startsWith(item.slice(0, -1)) : mime === item);
    }
    zone.addEventListener('dragover', (event) => {
      if (!dragFiles(event) || input.disabled) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      zone.dataset.dropActive = '';
    });
    zone.addEventListener('dragleave', (event) => {
      if (!zone.contains(event.relatedTarget)) delete zone.dataset.dropActive;
    });
    zone.addEventListener('drop', (event) => {
      if (!dragFiles(event)) return;
      event.preventDefault();
      delete zone.dataset.dropActive;
      if (input.disabled) return;
      const files = event.dataTransfer.files;
      if (!files.length || (!input.multiple && files.length > 1) || !Array.from(files).every(matches)) {
        status.dataset.invalid = '';
        status.textContent = !input.multiple && files.length > 1
          ? 'اختر ملفًا واحدًا.' : 'اختر ملفات من النوع المطلوب.';
        return;
      }
      try {
        input.files = files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } catch {
        status.dataset.invalid = '';
        status.textContent = 'اختر الملفات من زر الاختيار في هذا المتصفح.';
      }
    });
    input.addEventListener('change', () => {
      delete status.dataset.invalid;
      status.textContent = input.files.length ? 'الملفات جاهزة.' : 'تقدر تسحب الملفات هنا أو تختارها بالضغط.';
    });
    input.form?.addEventListener('reset', () => {
      delete status.dataset.invalid;
      status.textContent = 'تقدر تسحب الملفات هنا أو تختارها بالضغط.';
    });
  }

  function scan(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches('input[type="file"]')) enhance(node);
    for (const input of node.querySelectorAll('input[type="file"]')) enhance(input);
  }
  scan(document.body);
  new MutationObserver((entries) => {
    for (const entry of entries) for (const node of entry.addedNodes) scan(node);
  }).observe(document.body, { childList: true, subtree: true });
})();
