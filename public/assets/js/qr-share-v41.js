(() => {
  'use strict';
  function makeSVG(url) {
    if (typeof window.RiwaqQRMatrix !== 'function') throw Error('QR unavailable');
    const rows = window.RiwaqQRMatrix(url);
    const size = rows.length,
      quiet = 4,
      view = size + quiet * 2;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${view} ${view}`);
    svg.setAttribute('xmlns', ns);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'رمز QR لمشاركة الرابط');
    svg.setAttribute('shape-rendering', 'crispEdges');
    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', view);
    bg.setAttribute('height', view);
    bg.setAttribute('fill', '#fff');
    svg.append(bg);
    const path = document.createElementNS(ns, 'path');
    let d = '';
    rows.forEach((r, y) =>
      r.forEach((black, x) => {
        if (black) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
      }),
    );
    path.setAttribute('d', d);
    path.setAttribute('fill', '#09101e');
    svg.append(path);
    return svg;
  }
  let dialog;
  function open(title, url) {
    try {
      const target = new URL(url, location.href);
      if (!['https:', 'http:'].includes(target.protocol)) throw Error('رابط غير صالح');
      if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.className = 'riwaq-qr-dialog';
        dialog.setAttribute('aria-label', 'مشاركة بواسطة رمز QR');
        dialog.innerHTML =
          '<div class="riwaq-qr-head"><strong>مشاركة برمز QR</strong><button type="button" data-qr-close aria-label="إغلاق">×</button></div><p id="riwaq-qr-title"></p><div class="riwaq-qr-graphic" id="riwaq-qr-graphic"></div><p class="riwaq-qr-caption">امسح الرمز بكاميرا هاتف آخر لفتح الرابط.</p><div class="riwaq-qr-actions"><button type="button" data-qr-copy>نسخ الرابط</button><button type="button" data-qr-download>حفظ الرمز</button><button type="button" data-qr-share-image>مشاركة الرمز كصورة</button></div>';
        document.body.append(dialog);
        dialog.querySelector('[data-qr-close]').onclick = () => dialog.close();
        dialog.addEventListener('click', (e) => {
          if (e.target === dialog) dialog.close();
        });
      }
      dialog.querySelector('#riwaq-qr-title').textContent = title || 'رابط رِواق';
      const graphic = dialog.querySelector('#riwaq-qr-graphic');
      graphic.replaceChildren(makeSVG(target.href));
      dialog.querySelector('[data-qr-copy]').onclick = async () => {
        try {
          await navigator.clipboard.writeText(target.href);
          alert('تم نسخ الرابط.');
        } catch {
          prompt('انسخ الرابط', target.href);
        }
      };
      dialog.querySelector('[data-qr-share-image]').onclick = async () => {
        try {
          const node = graphic.querySelector('svg').cloneNode(true);
          node.setAttribute('width', '480');
          node.setAttribute('height', '480');
          const svgText = new XMLSerializer().serializeToString(node);
          const svgBlob = new Blob([svgText], { type: 'image/svg+xml' }),
            objectUrl = URL.createObjectURL(svgBlob);
          const img = new Image();
          try {
            await new Promise((resolve, reject) => {
              img.onload = resolve;
              img.onerror = reject;
              img.src = objectUrl;
            });
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 480;
            canvas.getContext('2d').drawImage(img, 0, 0, 480, 480);
            const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (!png) throw Error('تعذر تحويل الرمز إلى صورة');
            const file = new File([png], 'riwaq-qr.png', { type: 'image/png' });
            if (navigator.canShare?.({ files: [file] })) {
              await navigator.share({ files: [file], title: title || 'رمز مشاركة رِواق' });
            } else {
              const u = URL.createObjectURL(png),
                a = document.createElement('a');
              a.href = u;
              a.download = 'riwaq-qr.png';
              a.click();
              setTimeout(() => URL.revokeObjectURL(u), 2000);
              alert('تم تجهيز صورة QR. يمكنك مشاركتها من معرض الصور.');
            }
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        } catch (err) {
          if (err.name !== 'AbortError') alert('تعذرت مشاركة QR: ' + err.message);
        }
      };
      dialog.querySelector('[data-qr-download]').onclick = () => {
        const svg = graphic.querySelector('svg').cloneNode(true);
        svg.setAttribute('width', '480');
        svg.setAttribute('height', '480');
        const file = new Blob([new XMLSerializer().serializeToString(svg)], {
          type: 'image/svg+xml;charset=utf-8',
        });
        const u = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = u;
        a.download = 'riwaq-qr.svg';
        a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
      };
      dialog.showModal();
    } catch (e) {
      alert('تعذر إنشاء رمز QR: ' + e.message);
    }
  }
  window.RiwaqQRShare = { open };
  // Material share: the actual subject ID is supplied by app.js on every open.
  document.addEventListener('riwaq:subject-open', (e) => {
    const btn = document.getElementById('riwaq-subject-qr');
    if (!btn) return;
    const { id, name } = e.detail || {};
    btn.onclick = () => {
      const u = new URL('index.html', location.href);
      u.searchParams.set('subject', String(id));
      open('المادة: ' + name, u.href);
    };
  });
  document
    .getElementById('reader-qr')
    ?.addEventListener('click', () =>
      open(document.getElementById('reader-title')?.textContent || 'ملزمة', location.href),
    );
})();
