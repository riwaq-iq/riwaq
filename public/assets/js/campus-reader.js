/* عرض ملف PDF والتحكم في صفحاته. */
(() => {
  'use strict';

  const context = window.RiwaqReaderNote;
  const $ = (id) => document.getElementById(id);
  const canvas = $('campus-pdf-canvas');
  if (!context?.id || !canvas || window.RiwaqCampus?.preview) return;

  const vendor = new URL('../vendor/pdfjs/', document.currentScript.src);
  const status = $('campus-reader-status');
  const bar = $('campus-pdf-controls');
  const viewport = $('campus-pdf-viewport');
  const frame = $('reader-frame');
  const fullscreen = $('reader-fullscreen');
  let pdf;
  let page = context.page();
  let rotation = 0;
  let zoom = 1;
  let rendering;
  let version = 0;

  function failure(error) {
    if (error?.name !== 'RenderingCancelledException')
      status.textContent = 'تعذّر رسم الصفحة. جرّب فتح الملف الأصلي.';
  }

  async function render() {
    const current = ++version;
    if (rendering) {
      rendering.cancel();
      await rendering.promise.catch(() => {});
    }
    if (current !== version) return;
    const data = await pdf.getPage(page);
    if (current !== version) return;
    const base = data.getViewport({ scale: 1, rotation });
    const scale = Math.min(3, Math.max(.1, (viewport.clientWidth - 18) / base.width)) * zoom;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const view = data.getViewport({ scale: scale * ratio, rotation });
    canvas.width = Math.ceil(view.width);
    canvas.height = Math.ceil(view.height);
    canvas.style.width = view.width / ratio + 'px';
    canvas.style.height = view.height / ratio + 'px';
    rendering = data.render({ canvasContext: canvas.getContext('2d'), viewport: view });
    await rendering.promise;
    if (current !== version) return;
    $('campus-reader-page-count').textContent = 'صفحة ' + page + ' من ' + pdf.numPages;
    $('campus-pdf-prev').disabled = page <= 1;
    $('campus-pdf-next').disabled = page >= pdf.numPages;
  }

  function navigate(value) {
    page = Math.min(pdf.numPages, context.pageNumber(value));
    context.remember(page);
    render().catch(failure);
  }

  async function open(source, local = false) {
    status.textContent = 'جارٍ فتح قارئ الصفحات…';
    try {
      const library = await import(new URL('pdf.min.mjs', vendor).href);
      library.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
      const input = source instanceof Blob
        ? { data: new Uint8Array(await source.arrayBuffer()) } : { url: source };
      pdf = await library.getDocument({
        ...input, isEvalSupported: false, useWasm: false, withCredentials: false,
      }).promise;
      context.setPageCount?.(pdf.numPages);
      const restored = await context.restoreProgress?.();
      if (!context.params.has('page') && restored) page = context.pageNumber(restored);
      viewport.hidden = bar.hidden = false;
      frame.hidden = fullscreen.hidden = $('reader-empty').hidden = true;
      navigate(page);
      status.textContent = '';
    } catch {
      status.textContent = 'تعذّر تشغيل قارئ الصفحات لهذا الملف. يمكنك استخدام المعاينة أو الملف الأصلي.';
      if (local) {
        const href = URL.createObjectURL(source);
        frame.src = href;
        frame.hidden = false;
        window.addEventListener('pagehide', () => URL.revokeObjectURL(href), { once: true });
      }
    }
  }

  $('campus-pdf-prev').onclick = () => navigate(page - 1);
  $('campus-pdf-next').onclick = () => navigate(page + 1);
  $('campus-pdf-rotate').onclick = () => { rotation = (rotation + 90) % 360; render().catch(failure); };
  $('campus-pdf-fit').onclick = () => { zoom = 1; render().catch(failure); };
  $('campus-pdf-zoom').onclick = () => { zoom = Math.min(3, zoom + .25); render().catch(failure); };
  window.addEventListener('resize', () => { if (pdf) render().catch(failure); });
  window.RiwaqReader = { open, currentPage: () => pdf ? page : null, pageCount: () => pdf?.numPages || null };
})();
