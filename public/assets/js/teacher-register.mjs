import {identity,account,refresh,sync,exportBackup,importBackup} from './teacher-cache.mjs';
import {rosterCode,validateRoster,excelSheets,csvRows} from './roster-file.mjs';
const el=id=>document.getElementById(id);
let state, selected, lecture, user, temporary, busy=false;
const stamp=value=>new Date(value).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'});
const label=g=>[g.subject_name,g.stage,'المجموعة '+g.group_code,g.term].join(' · ');
const message=text=>{el('message').textContent=text;};
const visible=(rows,mode)=>rows.filter(r=>mode==='all'||r.present===(mode==='yes'));
function guard(fn){
  return async event=>{
    event?.preventDefault();
    if(busy)return;
    busy=true;
    try{if(!user || identity()!==user)throw Error('أعد فتح حساب التدريسي.');await fn();}
    catch(e){message(e.message||'تعذّر إكمال العملية.');}
    finally{busy=false;}
  };
}
async function paint(){
  state=await account(null,user);
  const g=state.groups.find(x=>x.id===selected)||state.groups[0];
  el('desk').hidden=!g;
  if(!g){message('يحتاج الحساب إلى تكليف حضور فعّال.');return;}
  selected=g.id;
  el('group').replaceChildren(...state.groups.map(x=>new Option(label(x),x.id)));
  el('group').value=selected;
  el('fresh').textContent=temporary?'كشف مؤقت · '+temporary.length+' طالب':g.updated?'آخر تحديث للقائمة '+stamp(g.updated)+' · '+g.rows.length+' طالب':'القائمة غير مجهّزة. يمكنك استيراد ملف المجموعة.';
  const list=Object.values(state.lectures).filter(x=>x.group===selected).sort((a,b)=>b.opened.localeCompare(a.opened));
  const l=list.find(x=>x.id===lecture)||list[0];
  lecture=l?.id;
  el('past').replaceChildren(...list.map(x=>new Option(stamp(x.opened)+' · '+(x.sent?'مرفوعة':x.closed?'بانتظار الرفع':'مفتوحة'),x.id)));
  el('start').disabled=list.some(x=>!x.closed);
  el('session').hidden=!l;
  if(!l)return;
  el('past').value=l.id;
  el('mark').hidden=el('close').hidden=Boolean(l.closed);
  el('excel').disabled=!l.closed;
  el('status').textContent=l.sent?'اعتُمِد الكشف في قاعدة البيانات':l.error|| (l.closed?'محفوظ على الجهاز بانتظار المزامنة':'محاضرة مفتوحة · التسجيل اليدوي متاح');
  el('report-title').textContent=label(g)+' · '+stamp(l.opened);
  const present=l.rows.filter(r=>r.present).length;
  el('stats').textContent='الكل '+l.rows.length+' · حاضر '+present+' · '+(l.closed?'غائب ':'لم يسجّل بعد ')+(l.rows.length-present);
  const frag=document.createDocumentFragment();
  for(const r of visible(l.rows,el('filter').value)){
    const tr=document.createElement('tr');
    for(const value of [r.code,r.name,r.present?'حاضر':l.closed?'غائب':'لم يسجّل بعد']){
      const td=document.createElement('td');td.textContent=value;tr.append(td);
    }
    frag.append(tr);
  }
  el('rows').replaceChildren(frag);
}
el('group').onchange=guard(async()=>{selected=el('group').value;lecture=null;temporary=null;await paint();});
el('past').onchange=guard(async()=>{lecture=el('past').value;await paint();});
el('filter').onchange=guard(paint);
el('start').onclick=guard(async()=>{
  const id=crypto.randomUUID();
  await account(s=>{
    if(Object.values(s.lectures).some(x=>x.group===selected&&!x.closed))throw Error('أكمل المحاضرة المفتوحة أولاً.');
    const rows=temporary||s.groups.find(x=>x.id===selected)?.rows;
    if(!rows?.length)throw Error('استورد ملف المجموعة أولاً.');
    s.lectures[id]={id,group:selected,opened:new Date().toISOString(),rows:rows.map(r=>({...r,present:false}))};
  },user);
  lecture=id;temporary=null;await paint();el('code').focus();
});
el('mark').onsubmit=guard(async()=>{
  const code=rosterCode(el('code').value);
  let name;
  await account(s=>{
    const l=s.lectures[lecture],r=l?.rows.find(x=>x.code===code);
    if(!r||l.closed)throw Error('تحقّق من كود الطالب والمحاضرة.');
    name=r.name;r.present=true;
  },user);
  el('code').value='';message('حُفظ حضور '+name);await paint();el('code').focus();
});
el('close').onclick=guard(async()=>{
  if(!confirm('إنهاء المحاضرة واعتماد الطلاب غير المسجّلين كغائبين؟'))return;
  await account(s=>{s.lectures[lecture].closed ||= new Date().toISOString();},user);
  await paint();await sync(user);await paint();
});
el('send').onclick=guard(async()=>{await sync(user);await paint();message(navigator.onLine?'راجع حالة كل محاضرة في الدفتر.':'المحاضرات محفوظة حتى عودة الاتصال.');});
el('backup-download').onclick=guard(async()=>{const blob=await exportBackup(user),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='riwaq-teacher-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);el('backup-status').textContent='تم تنزيل نسخة الدفتر. احتفظ بها في مكان آمن.';});
el('backup-restore').onchange=guard(async()=>{const file=el('backup-restore').files[0];el('backup-restore').value='';if(!file)return;if(!confirm('استعادة المحاضرات والقوائم من النسخة؟ لن تُستبدل المحاضرات المتعارضة.'))return;const count=await importBackup(file,user);await paint();el('backup-status').textContent='تم استيراد '+count+' محاضرة من النسخة الاحتياطية.';});
async function sheet(id){
  const file=el(id).files[0];el(id).value='';
  if(!file || file.size>5*1024*1024)throw Error('اختر ملفًا حتى 5 ميغابايت.');
  if(/\.csv$/i.test(file.name))return csvRows(await file.text());
  const list=await excelSheets(file);
  if(list.length!==1)throw Error('صدّر ورقة المجموعة المطلوبة في ملف مستقل.');
  return list[0].rows();
}
el('raw').onchange=guard(async()=>{
  const [header,...rest]=await sheet('raw');
  if(!header || header[0]==='RIWAQ88')throw Error('اختر قائمة طلاب المجموعة.');
  const c=header.findIndex(x=>/^(كود الطالب|الكود|كود|رقم الطالب|id|code)$/i.test(x));
  const n=header.findIndex(x=>/^(اسم الطالب|الاسم|اسم|name)$/i.test(x));
  const rows=c>=0&&n>=0?rest:[header,...rest];
  const next=validateRoster(rows.map(r=>({code:r[c>=0?c:0],name:r[n>=0?n:1]})));
  if(confirm(label(state.groups.find(x=>x.id===selected))+'\n'+next.length+' طالب · أول اسم '+next[0].name+' · آخر اسم '+next.at(-1).name+'\nاستخدام هذه القائمة للمحاضرة القادمة؟'))temporary=next;
  await paint();
});
async function digest(rows){
  const values=rows.map(r=>[r.code,r.name]).sort((a,b)=>a[0]<b[0]?-1:1);
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
el('excel').onclick=guard(async()=>{
  const l=state.lectures[lecture],mode=el('filter').value,rows=visible(l.rows,mode);
  const book=window.RiwaqAttendanceSheet.build([
    ['RIWAQ88',l.id,selected,user,l.opened,l.closed,mode,l.remote||'',await digest(l.rows),l.rows.length,rows.length],
    [el('report-title').textContent,el('stats').textContent],['الكود','الاسم','الحالة'],
    ...rows.map(r=>[r.code,r.name,r.present?'حاضر':'غائب'])
  ]);
  const link=document.createElement('a');link.href=URL.createObjectURL(book);link.download='رواق-'+l.id+'-'+mode+'.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
});
el('pdf').onclick=guard(()=>window.print());
el('restore').onchange=guard(async()=>{
  const [head,caption,columns,...rows]=await sheet('restore');
  const [tag,id,group,owner,opened,closed,mode,remote,hash,total,count]=head||[];
  if(tag!=='RIWAQ88'||owner!==user||group!==selected||!Number.isFinite(Date.parse(closed))||!['all','yes','no'].includes(mode)||Number(count)!==rows.length)throw Error('الملف غير مكتمل أو يخص تكليفًا أو حسابًا مختلفًا.');
  const official=state.groups.find(g=>g.id===selected).rows;
  const base=mode==='all'?validateRoster(rows.map(r=>({code:r[0],name:r[1]}))):official;
  if(!base||base.length!==Number(total)||await digest(base)!==hash)throw Error('القائمة الحالية تختلف عن قائمة المحاضرة. استعد الكشف الكامل.');
  const marks=new Map(rows.map(([c,n,v])=>[c,{n,v}]));
  if(marks.size!==rows.length)throw Error('كود مكرر في الملف.');
  const restored=base.map(r=>{
    const m=marks.get(r.code);
    if(m&&(m.n!==r.name||!['حاضر','غائب'].includes(m.v)||mode==='yes'&&m.v!=='حاضر'||mode==='no'&&m.v!=='غائب'))throw Error('راجع حالات الطلاب في الملف.');
    if(m)marks.delete(r.code);
    return {...r,present:m?m.v==='حاضر':mode==='no'};
  });
  if(marks.size)throw Error('توجد أكواد خارج المجموعة.');
  const present=restored.filter(x=>x.present).length;
  if(!confirm(label(state.groups.find(g=>g.id===group))+'\nحاضر '+present+' · غائب '+(restored.length-present)+'\nاعتماد هذا الكشف؟'))return;
  await account(s=>{
    if(s.lectures[id])throw Error('المحاضرة موجودة في الدفتر. استخدم زر رفع المحاضرات.');
    s.lectures[id]={id,group,opened,closed,remote:remote||null,rows:restored};
  },user);
  lecture=id;await paint();await sync(user);await paint();
});
window.addEventListener('pageshow',()=>{if(user && identity()!==user)location.reload();});
window.RiwaqDb?.get()?.auth.onAuthStateChange((event,session)=>{
  if(user && (event==='SIGNED_OUT'||session && session.user.id!==user))location.reload();
});
window.addEventListener('storage',()=>{if(identity()!==user)location.reload();});
async function load(){
  if(identity()){
    user=identity();await paint();message('الدفتر محفوظ على هذا الجهاز.');
  }
  if(navigator.onLine)await refresh();
  user=identity();
  if(user){await paint();if(state.groups.length){
    const cached=await window.caches?.match('teacher-register.html');
    message(cached?'دفتر المحاضرات جاهز على هذا الجهاز.':'يمكنك التسجيل الآن. افتح الصفحة بوجود الإنترنت حتى يكتمل تجهيزها للعمل دون اتصال.');
  }}
  else message('افتح حساب التدريسي مرة واحدة بوجود الإنترنت لتجهيز الدفتر.');
}
window.addEventListener('online',()=>{if(!window.RiwaqDb?.get())location.reload();else load().catch(e=>message(e.message));});
load().catch(e=>message(e.message||'تعذّر فتح الدفتر.'));
