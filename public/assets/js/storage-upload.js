(() => {
  'use strict';

  const indicators = new WeakMap();
  const number = new Intl.NumberFormat('ar-IQ');

  const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const uploads = {
    'riwaq-avatars': [2, imageTypes],
    'riwaq-feedback-private': [3, imageTypes],
    'riwaq-announcements': [5, imageTypes],
    'riwaq-study-pdf': [50, ['application/pdf']],
    'riwaq-public-media': [10, [...imageTypes, 'application/pdf']],
    'riwaq-event-attachments': [10, [...imageTypes, 'application/pdf']],
  };
  async function validateFile(bucket, file) {
    const config = uploads[bucket];
    if (!config || !file || !config[1].includes(file.type)) throw Error('نوع الملف غير مسموح.');
    if (file.size === 0 || file.size > config[0] * 1024 * 1024) {
      throw Error('حجم الملف يتجاوز الحد المسموح أو الملف فارغ.');
    }

    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const starts = (pattern, offset = 0) => pattern.every((byte, index) => bytes[index + offset] === byte);
    const ascii = (text) => Array.from(text, (letter) => letter.charCodeAt(0));
    const valid = {
      'application/pdf': starts(ascii('%PDF-')),
      'image/jpeg': starts([0xff, 0xd8, 0xff]),
      'image/png': starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'image/webp': starts(ascii('RIFF')) && starts(ascii('WEBP'), 8),
    };
    if (!valid[file.type]) throw Error('محتوى الملف لا يطابق نوعه المعلن.');
  }

  function showProgress(input, label) {
    let indicator = indicators.get(input);
    if (!indicator) {
      const container = document.createElement('span');
      const meter = document.createElement('progress');
      const status = document.createElement('small');
      const percentage = document.createElement('strong');
      percentage.className = 'riwaq-upload-percent';
      percentage.setAttribute('aria-hidden', 'true');
      container.className = 'riwaq-upload-progress';
      meter.max = 100;
      status.setAttribute('role', 'status');
      container.append(meter, status, percentage);
      (input.closest('.riwaq-upload') || input).after(container);
      indicator = { container, meter, status, percentage };
      indicators.set(input, indicator);
      const hide = () => { container.hidden = true; };
      input.addEventListener('change', hide);
      input.form?.addEventListener('reset', hide);
    }
    const { container, meter, status, percentage } = indicator;
    container.hidden = false;
    meter.hidden = false;
    meter.setAttribute('aria-label', label);
    meter.removeAttribute('value');
    container.dataset.phase = 'sending';
    percentage.textContent = '';
    status.textContent = label + '…';
    let determinate = false;
    return {
      transferred(percent) {
        if (percent === null) return;
        determinate = true;
        meter.value = percent;
        const text = number.format(percent) + '٪';
        if (percentage.textContent !== text) percentage.textContent = text;
      },
      checking() {
        if (determinate) {
          meter.value = 100;
          percentage.textContent = number.format(100) + '٪';
        }
        container.dataset.phase = 'checking';
        status.textContent = 'اكتمل إرسال البيانات، جارٍ تأكيد الرفع…';
      },
      finish(error) {
        meter.hidden = Boolean(error);
        if (!error) meter.value = 100;
        percentage.textContent = error ? '' : number.format(100) + '٪';
        container.dataset.phase = error ? 'error' : 'done';
        status.textContent = error ? 'تعذّر رفع الملف.' : 'تم رفع الملف.';
      },
    };
  }

  function request(config, token, bucket, path, file, progress) {
    const body = new FormData();
    body.append('cacheControl', '3600');
    body.append('', file);
    const objectPath = [bucket, ...path.split('/')].map(encodeURIComponent).join('/');
    const url = config.SUPABASE_URL.replace(/\/+$/, '') + '/storage/v1/object/' + objectPath;

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.upload.addEventListener('progress', (event) => {
        const percent = event.lengthComputable && event.total > 0
          ? Math.min(100, Math.floor(event.loaded / event.total * 100))
          : null;
        progress.transferred(percent);
      });
      xhr.upload.addEventListener('load', () => progress.checking());
      xhr.open('POST', url);
      xhr.setRequestHeader('apikey', config.SUPABASE_ANON_KEY);
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve({ path });
          return;
        }
        let response;
        try { response = JSON.parse(xhr.responseText); } catch {}
        reject(Error(response?.message || response?.error || 'رفض الخادم رفع الملف (' + xhr.status + ').'));
      });
      xhr.addEventListener('error', () => reject(Error('تعذّر الاتصال بخدمة رفع الملفات.')));
      xhr.addEventListener('abort', () => reject(Error('أُلغي رفع الملف.')));
      xhr.send(body);
    });
  }

  async function upload(db, bucket, path, file, host, label = 'جارٍ رفع الملف') {
    const input = host?.matches('input[type=file]') ? host
      : Array.from(host?.querySelectorAll('input[type=file]') || [])
        .find((control) => Array.from(control.files || []).includes(file));
    const progress = input ? showProgress(input, label)
      : { transferred() {}, checking() {}, finish() {} };
    try {
      await validateFile(bucket, file);
      const config = window.PORTAL_CONFIG || {};
      let result;
      if (typeof XMLHttpRequest === 'function' && config.SUPABASE_URL && config.SUPABASE_ANON_KEY) {
        const { data, error } = await db.auth.getSession();
        if (error) throw error;
        if (!data?.session?.access_token) throw Error('سجّل الدخول مجددًا قبل رفع الملف.');
        result = await request(config, data.session.access_token, bucket, path, file, progress);
      } else {
        const response = await db.storage.from(bucket).upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
        if (response.error) throw response.error;
        result = response.data;
      }
      progress.finish(false);
      return { data: result, error: null };
    } catch (error) {
      progress.finish(true);
      return { data: null, error };
    }
  }

  window.RiwaqStorageUpload = { upload };
})();
