// Import only the two roster columns selected by the owner. Files stay on this device.
const decoder = new TextDecoder('utf-8', { fatal: true });
const maxRows = 2000;
export function rosterCode(value) {
  return String(value ?? '').trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) % 16));
}
export function csvRows(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = ['\t', ';', ','].sort((a,b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  const end = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    if (rows.length > maxRows + 5) throw Error('الحد الأقصى 2000 طالب للملف.');
    row = []; cell = '';
  };
  for (let i=0; i<text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i+1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === sep) {
      row.push(cell.trim()); cell = '';
    } else if (!quoted && (c === '\r' || c === '\n')) {
      if (c === '\r' && text[i+1] === '\n') i++;
      end();
    } else cell += c;
  }
  if (quoted) throw Error('يوجد اقتباس غير مكتمل في ملف CSV.');
  end();
  return rows;
}
function elements(root, tag) { return Array.from(root.getElementsByTagNameNS('*', tag)); }
function first(root, tag) { return root.getElementsByTagNameNS('*', tag)[0]; }
function parseXml(data) {
  const doc = new DOMParser().parseFromString(decoder.decode(data), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('تعذرت قراءة هيكل ورقة Excel.');
  return doc;
}
async function readZip(bytes) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16 = n => view.getUint16(n,true), u32 = n => view.getUint32(n,true);
  let end = bytes.length-22;
  while (end>=Math.max(0,bytes.length-65557) && u32(end)!==0x06054b50) end--;
  if (end<0 || u32(end)!==0x06054b50) throw Error('تعذّر فتح ملف Excel.');
  const count = u16(end+10), entries = new Map();
  if (count>1024) throw Error('ملف Excel كبير. صدّر ورقة المجموعة وحدها.');
  let offset = u32(end+16);
  for (let i=0;i<count;i++) {
    if (u32(offset)!==0x02014b50) throw Error('بنية ملف Excel غير مدعومة.');
    const len=u16(offset+28), name=decoder.decode(bytes.subarray(offset+46,offset+46+len));
    entries.set(name,{method:u16(offset+10),size:u32(offset+20),raw:u32(offset+24),local:u32(offset+42)});
    offset+=46+len+u16(offset+30)+u16(offset+32);
  }
  return async name => {
    const entry=entries.get(name);
    if (!entry) return null;
    if (entry.raw>8*1024*1024 || (entry.size>0 && entry.raw/entry.size>1000)) throw Error('ورقة Excel كبيرة. صدّر قائمة المجموعة فقط.');
    const start=entry.local+30+u16(entry.local+26)+u16(entry.local+28);
    const data=bytes.subarray(start,start+entry.size);
    if (entry.method===0) return data;
    if (entry.method!==8 || typeof DecompressionStream==='undefined') throw Error('المتصفح لا يفتح ملف Excel هذا. استخدم CSV بترميز UTF-8.');
    const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const output=new Uint8Array(entry.raw);
    let length=0;
    for (;;) {
      const part=await reader.read();
      if (part.done) break;
      if (length+part.value.byteLength>output.length) { await reader.cancel(); throw Error('حجم الورقة لا يطابق بيانات الملف.'); }
      output.set(part.value,length); length+=part.value.byteLength;
    }
    if(length!==output.length) throw Error('ملف Excel غير مكتمل.');
    return output;
  };
}
export async function excelSheets(file) {
  const read=await readZip(new Uint8Array(await file.arrayBuffer()));
  const required=async name=>{ const b=await read(name); if(!b) throw Error('ملف Excel لا يحتوي على ورقة صالحة.'); return parseXml(b); };
  const workbook=await required('xl/workbook.xml'), rel=await required('xl/_rels/workbook.xml.rels');
  const targets=new Map(elements(rel,'Relationship').filter(r=>r.getAttribute('Type')?.endsWith('/worksheet')).map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]));
  const shared=await read('xl/sharedStrings.xml');
  const strings=shared?elements(parseXml(shared),'si').map(si=>elements(si,'t').map(n=>n.textContent).join('')):[];
  const styles=await read('xl/styles.xml');
  const styleDoc=styles?parseXml(styles):null, formats=new Map();
  if(styleDoc) for(const fmt of elements(styleDoc,'numFmt')) formats.set(fmt.getAttribute('numFmtId'),fmt.getAttribute('formatCode'));
  const xf=styleDoc ? first(styleDoc,'cellXfs')?.children : [];
  return elements(workbook,'sheet').flatMap(sheet=>{
    const target=targets.get(sheet.getAttribute('r:id') || sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));
    if(!target || sheet.getAttribute('state')==='hidden' || sheet.getAttribute('state')==='veryHidden') return [];
    const path=target.startsWith('/')?target.slice(1):'xl/'+target;
    return [{name:sheet.getAttribute('name'), rows:async()=>{
      const doc=await required(path), rows=[];
      for(const row of elements(doc,'row')) {
        const values=[];
        for(const cell of elements(row,'c')) {
          const ref=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
          let col=0;
          for(const c of ref||'') col=col*26+c.charCodeAt(0)-64;
          if(!col) col=values.length+1;
          if(col>128) continue;
          const raw=first(cell,'v')?.textContent??'', type=cell.getAttribute('t');
          let value=type==='s' ? strings[Number(raw)] : type==='inlineStr' ? elements(cell,'t').map(n=>n.textContent).join('') : raw;
          const fmt=formats.get(xf?.[Number(cell.getAttribute('s'))]?.getAttribute('numFmtId'));
          if(/^0{2,30}$/.test(fmt||'') && /^\d+$/.test(value)) value=value.padStart(fmt.length,'0');
          values[col-1]=String(value??'').trim();
        }
        if(values.some(Boolean)) rows.push(values);
        if(rows.length>maxRows+5) throw Error('الحد الأقصى 2000 طالب للورقة.');
      }
      return rows;
    }}];
  });
}
export async function pdfCandidates(file) {
  const pdfjs=await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
  const loading=pdfjs.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,useWasm:false});
  const pdf=await loading.promise;
  const rows=[];
  let extractedTextItems=0;
  try {
    if(pdf.numPages>100) throw Error('اختر ملف المجموعة فقط (100 صفحة كحد أقصى).');
    for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
      const page=await pdf.getPage(pageNo), content=await page.getTextContent();
      const lines=[];
      extractedTextItems += content.items.filter(i=>i.str?.trim()).length;
      for(const item of content.items.filter(i=>i.str?.trim()).sort((a,b)=>b.transform[5]-a.transform[5])) {
        const y=item.transform[5], line=lines.at(-1);
        if(line && Math.abs(y-line.y)<=3) line.items.push(item);
        else lines.push({y,items:[item]});
      }
      for(const {items} of lines) {
        const codes=items.filter(item=>/^[A-Za-z0-9_-]{1,30}$/.test(rosterCode(item.str))); 
        if(codes.length!==1) continue;
        const words=items.filter(i=>i!==codes[0]);
        const rtl=words.some(i=>i.dir==='rtl');
        words.sort((a,b)=>(rtl?-1:1)*(a.transform[4]-b.transform[4]));
        const name=words.map(i=>i.str.trim()).join(' ');
        if(/\p{L}/u.test(name)) rows.push([rosterCode(codes[0].str),name]);
      }
      page.cleanup();
      if(rows.length>maxRows) throw Error('تجاوز الملف الحد الأقصى 2000 طالب.');
    }
  } finally { await loading.destroy(); }
  if(!rows.length && extractedTextItems===0) throw Error('هذا PDF مصوّر ولا يحتوي على طبقة نص قابلة للاستخراج. يحتاج إلى OCR عربي قبل الاستيراد؛ هذه النسخة لا تتضمن محرك OCR محلياً. حوّله إلى PDF قابل للبحث أو استخدم قالب Excel الرسمي.');
  if(!rows.length) throw Error('لم تُقرأ صفوف كود واسم من هذا الملف النصي. راجع ترتيب الأعمدة أو استخدم قالب Excel الرسمي.');
  return rows;
}
export function validateRoster(rows) {
  const codes=new Set(), bindings=new Set();
  if(!rows.length || rows.length>maxRows) throw Error('اختر قائمة من 1 إلى 2000 طالب.');
  return rows.map((record,i)=>{
    const code=rosterCode(record.code), name=String(record.name||'').trim();
    if(!/^[A-Za-z0-9_-]{1,30}$/.test(code)||!name||name.length>150) throw Error('راجع الاسم والكود في الصف '+(i+1)+'.');
    if(codes.has(code)) throw Error('الكود '+code+' مكرر داخل المجموعة.');
    if(record.user_id && bindings.has(record.user_id)) throw Error('رُبط حساب واحد بأكثر من طالب.');
    codes.add(code);
    if(record.user_id) bindings.add(record.user_id);
    return record.user_id ? {code,name,user_id:record.user_id} : {code,name};
  });
}
