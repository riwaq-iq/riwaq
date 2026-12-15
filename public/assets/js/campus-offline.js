(() => {
  'use strict';

  const C = window.RiwaqCampus;
  if (!C || C.preview) return;
  let connection;
  const scope = () => C.trackKey();
  const MAX = 50 * 1024 * 1024;

  function open() {
    if (!window.indexedDB) return Promise.reject(Error('المتصفح لا يتيح التخزين المحلي.'));
    return connection ||= new Promise((resolve,reject) => {
      const request = indexedDB.open('riwaq-student-offline',1);
      request.onupgradeneeded = () => request.result.createObjectStore('pdfs',{keyPath:'key'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { connection = null; reject(request.error); };
    });
  }
  async function transaction(mode, perform) {
    const database = await open();
    return new Promise((resolve,reject) => {
      const tx = database.transaction('pdfs',mode);
      const request = perform(tx.objectStore('pdfs'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || Error('تعذّر حفظ الملف.'));
      tx.onerror = () => reject(tx.error || Error('تعذّر الوصول للملف.'));
    });
  }
  const idOf = (note) => scope() + ':' + String(note);
  const get = (id) => transaction('readonly', (store) => store.get(idOf(id)));
  const remove = (id) => transaction('readwrite', (store) => store.delete(idOf(id)));
  const list = async () => (await transaction('readonly',(store) => store.getAll()))
    .filter((item) => item.scope === scope());
  function settings(note) {
    const rows = C.contents().filter((row) => row.kind === 'file' && row.note_id === note.id);
    rows.sort((a,b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    return rows[0];
  }
  async function save(note, file, onProgress = () => {}) {
    if (!note?.id || !settings(note)?.data?.allow_save) throw Error('هذا الملف غير مفعّل للحفظ دون اتصال.');
    const track = scope();
    const maxMessage = 'حجم الملزمة أكبر من ٥٠ ميغابايت. اختر نسخة أخف.';
    if (!file) {
      const url = C.https(settings(note)?.url) || await C.noteURL(note);
      if (!url) throw Error('لا يوجد رابط PDF مباشر.');
      const response = await fetch(url, { credentials:'omit', cache:'no-store' }).catch(() => null);
      if (!response?.ok) throw Error('نزّل ملف PDF من مصدره ثم استورده من جهازك.');
      const reportedSize = Number(response.headers.get('content-length'));
      const encoded = response.headers.get('content-encoding');
      const total = (!encoded || encoded === 'identity') && reportedSize > 0 ? reportedSize : null;
      if (reportedSize > MAX) throw Error(maxMessage);
      onProgress({ loaded: 0, total });
      const stream = response.body?.getReader();
      if (stream) {
        const chunks = [];
        let size = 0;
        for (;;) {
          const { done,value } = await stream.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX) { await stream.cancel(); throw Error(maxMessage); }
          chunks.push(value);
          onProgress({ loaded: size, total: size <= total ? total : null });
        }
        file = new Blob(chunks,{type:'application/pdf'});
      } else file = await response.blob();
    }
    if (file.size > MAX) throw Error(maxMessage);
    if ((await file.slice(0,5).text()) !== '%PDF-') throw Error('الملف ليس PDF صالحًا.');
    if (track !== scope()) throw Error('تغيّر المسار. اختر الملزمة مرة أخرى.');
    const item = {
      key:idOf(note.id),scope:track,id:note.id,title:note.title,
      blob:file.slice(0,file.size,'application/pdf'),size:file.size,savedAt:new Date().toISOString(),
    };
    await transaction('readwrite',(store) => store.put(item));
    onProgress({ loaded: file.size, total: file.size });
    return item;
  }

  async function prepare() {
    if (!navigator.serviceWorker) throw Error('افتح رِواق بعنوان HTTPS لتفعيل الحفظ.');
    if (!navigator.onLine) throw Error('اتصل بالإنترنت أولًا لتجهيز الموقع.');
    const registration = await navigator.serviceWorker.register('sw.js');
    const installed = await new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(Error('تأخر تجهيز الصفحات. أعد المحاولة.')),20000);
      navigator.serviceWorker.ready.then((worker) => { clearTimeout(timer); resolve(worker); },reject);
    });
    const worker = installed.active || registration.active;
    if (!worker) throw Error('تعذّر تشغيل الحفظ.');
    return new Promise((resolve,reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => { channel.port1.close(); reject(Error('تأخر تنزيل بعض الصفحات.')); },30000);
      channel.port1.onmessage = ({data}) => {
        clearTimeout(timer);
        channel.port1.close();
        if (data?.ok) resolve(data);
        else reject(Error('تعذّر تنزيل بعض صفحات رِواق. تحقق من الاتصال.'));
      };
      worker.postMessage({type:'RIWAQ_PREPARE_OFFLINE'},[channel.port2]);
    });
  }

  const esc = (value) => String(value ?? '').replace(/[&<>"]/g, (ch) =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[ch]);
  const safeName = (value) => String(value || 'ملزمة').replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').slice(0,70);
  function download(blob,name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  }
  const crcTable = Uint32Array.from({length:256},(_,i) => {
    for(let n=0;n<8;n++) i = i&1 ? (i>>>1)^0xedb88320 : i>>>1;
    return i>>>0;
  });
  function zip(entries) {
    const encoder = new TextEncoder(), file = [], directory = [];
    let offset = 0, dirSize = 0;
    for (const entry of entries) {
      const name = encoder.encode(entry.name), bytes = entry.bytes;
      let crc = 0xffffffff;
      for (const byte of bytes) crc = (crc>>>8)^crcTable[(crc^byte)&255];
      crc = (crc^0xffffffff)>>>0;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0,0x04034b50,true); local.setUint16(4,20,true); local.setUint16(6,0x800,true);
      local.setUint32(14,crc,true); local.setUint32(18,bytes.length,true);
      local.setUint32(22,bytes.length,true); local.setUint16(26,name.length,true);
      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0,0x02014b50,true); central.setUint16(4,20,true);
      central.setUint16(6,20,true); central.setUint16(8,0x800,true);
      central.setUint32(16,crc,true); central.setUint32(20,bytes.length,true);
      central.setUint32(24,bytes.length,true); central.setUint16(28,name.length,true);
      central.setUint32(42,offset,true);
      file.push(local.buffer,name,bytes); directory.push(central.buffer,name);
      offset += 30+name.length+bytes.length; dirSize += 46+name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0,0x06054b50,true); end.setUint16(8,entries.length,true);
    end.setUint16(10,entries.length,true); end.setUint32(12,dirSize,true); end.setUint32(16,offset,true);
    return new Blob([...file,...directory,end.buffer],{type:'application/zip'});
  }
  async function portable(ids) {
    const p = C.track(), data = C.snapshot();
    if (!p || !data.savedAt) throw Error('جهّز جدول مجموعتك أولًا.');
    const saved = (await list()).filter((item) => ids.includes(String(item.id)));
    if (saved.reduce((total,item)=>total+item.size,0)>180*1024*1024)
      throw Error('الحزمة كبيرة. اختر عددًا أقل من الملازم.');
    const rows = data.slots.filter((slot) => slot.group_code === p.group_code);
    const events = data.events.filter((e) => ['exam','assignment'].includes(e.event_type) &&
      (!e.group_code || e.group_code === p.group_code) && new Date(e.event_at) >= new Date());
    const markup = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>جدول رِواق</title>
<style>body{font:17px system-ui;padding:1rem;max-width:52rem;margin:auto}table{width:100%;border-collapse:collapse}th,td{padding:.5rem;border:1px solid #aaa;text-align:start}time{display:block}td{overflow-wrap:anywhere}</style>
<h1>جدول رِواق · المجموعة ${esc(p.group_code)}</h1><p>آخر تحديث ${esc(C.dateText(data.savedAt))}</p>
<table><thead><tr><th>اليوم</th><th>المحاضرة</th><th>الوقت</th><th>القاعة</th></tr></thead><tbody>
${rows.map((slot)=>`<tr><td>${esc(C.days[slot.day_of_week])}</td><td>${esc(slot.subjects?.name || slot.title)}</td><td>${esc(slot.start_time?.slice(0,5)||'—')}</td><td>${esc(slot.room||'—')}</td></tr>`).join('')}
</tbody></table><h2>الامتحانات والواجبات</h2><ul>${events.map((e)=>`<li>${esc(e.title)} · ${esc(C.dateText(e.event_at))}</li>`).join('')}</ul>`;
    const entries = [{ name:'جدول-رواق.html',bytes:new TextEncoder().encode(markup) }];
    for (const [index,item] of saved.entries()) {
      entries.push({name:`ملازم/${index+1}-${safeName(item.title)}.pdf`,bytes:new Uint8Array(await item.blob.arrayBuffer())});
    }
    download(zip(entries),'riwaq-'+C.baghdad().day+'.zip');
  }
  window.RiwaqOffline = { get,remove,list,settings,save,prepare,portable,download };
})();
