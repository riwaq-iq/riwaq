const pointer = 'riwaq.teacher.session.v88';
let connection, preparing;
export function identity() {
  try {
    const key = localStorage.getItem(pointer);
    return key && JSON.parse(localStorage.getItem(key))?.user?.id;
  } catch { return null; }
}
function database() {
  return connection ||= new Promise((resolve,reject)=>{
    const req=indexedDB.open('riwaq-teacher-v88',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('accounts');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
export async function account(change, user=identity()) {
  if (!user || user!==identity()) throw Error('افتح حساب التدريسي على هذا الجهاز أولاً.');
  const db=await database();
  return new Promise((resolve,reject)=>{
    let state, reason;
    const tx=db.transaction('accounts',change?'readwrite':'readonly'), store=tx.objectStore('accounts');
    const req=store.get(user);
    req.onsuccess=()=>{
      try {
        if(user!==identity()) throw Error('تغيّر الحساب.');
        state=req.result || {groups:[],lectures:{}};
        if(change) {change(state);store.put(state,user);}
      } catch(e){reason=e;tx.abort();}
    };
    tx.oncomplete=()=>resolve(state);
    tx.onabort=()=>reject(reason||tx.error);
  });
}
export async function pages(db,fn,args={}) {
  const rows=[];
  for(let i=0;;i+=250){
    const {data,error}=await db.rpc(fn,args).range(i,i+249);
    if(error)throw error;
    rows.push(...data);
    if(data.length<250)return rows;
  }
}
async function prepare() {
  if(!navigator.onLine || new URLSearchParams(location.search).has('preview'))return;
  const db=window.RiwaqDb?.get();
  if(!db)return;
  const {data}=await db.auth.getSession(), user=data.session?.user?.id;
  if(!user)return;
  const groups=(await pages(db,'rq85_assignments')).filter(g=>g.teacher_id===user && g.active);
  if(!groups.length){
    if(identity()===user)await account(s=>{s.groups=[];},user);
    return;
  }
  const project=new URL(window.PORTAL_CONFIG.SUPABASE_URL).hostname.split('.')[0];
  const key='sb-'+project+'-auth-token';
  if(JSON.parse(localStorage.getItem(key))?.user?.id!==user)return;
  localStorage.setItem(pointer,key);
  await account(s=>{s.groups=groups.map(g=>({...s.groups.find(old=>old.id===g.id),...g}));},user);
  if('serviceWorker' in navigator){
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
  }
  for(const g of groups){
    const rows=await pages(db,'rq88_teacher_roster',{p_assignment:g.id});
    await account(s=>{
      const group=s.groups.find(item=>item.id===g.id);
      if(group)Object.assign(group,{rows,updated:new Date().toISOString()});
    },user);
  }
  await sync(user);
}
export function refresh() {
  return preparing ||= prepare().finally(()=>{preparing=null;});
}
export async function sync(user=identity()){
  const db=window.RiwaqDb?.get();
  if(!db || !navigator.onLine || !user)return;
  const session=await db.auth.getSession();
  if(session.data.session?.user?.id!==user)return;
  const state=await account(null,user);
  for(const l of Object.values(state.lectures)){
    if(!l.closed || l.sent)continue;
    const {data,error}=await db.rpc('rq88_submit',{p_id:l.id,p_assignment:l.group,p_open:l.opened,p_close:l.closed,p_remote:l.remote||null,p_rows:l.rows});
    let finalRows;
    if(data && l.remote)finalRows=await pages(db,'rq85_roll',{p_session:data});
    await account(s=>{
      const row=s.lectures[l.id];
      if(data){row.sent=data;if(finalRows)row.rows=finalRows.map(r=>({code:r.code,name:r.name,present:r.present}));}
      row.error=error?.message||'';
    },user);
  }
}
export async function snapshot(group,lecture,rows){
  const user=identity();
  if(!user || group?.teacher_id!==user)return;
  await account(s=>{
    if(!s.groups.some(g=>g.id===group.id))return;
    const old=s.lectures[lecture.id];
    if(lecture.closed_at){if(old && !old.closed)delete s.lectures[lecture.id];return;}
    if(old?.closed)return;
    const marked=new Set(old?.rows.filter(r=>r.present).map(r=>r.code));
    s.lectures[lecture.id]={id:lecture.id,remote:lecture.id,group:group.id,opened:lecture.opened_at,
      rows:rows.map(r=>({code:r.code,name:r.name,present:r.present||marked.has(r.code)}))};
  },user);
}

// Portable backup for a teacher's local offline notebook. Import is restricted to the same account.
export async function exportBackup(user=identity()) {
  if(!user || user!==identity()) throw Error('افتح حساب التدريسي على هذا الجهاز أولاً.');
  const state=await account(null,user);
  return new Blob([JSON.stringify({format:'RIWAQ_TEACHER_BACKUP',version:1,user,created_at:new Date().toISOString(),groups:state.groups,lectures:state.lectures},null,2)],{type:'application/json'});
}
export async function importBackup(file,user=identity()) {
  if(!user || user!==identity()) throw Error('افتح حساب التدريسي على هذا الجهاز أولاً.');
  if(!file || file.size>15*1024*1024) throw Error('ملف النسخة الاحتياطية غير صالح أو أكبر من 15 ميغابايت.');
  let backup;
  try { backup=JSON.parse(await file.text()); } catch { throw Error('تعذرت قراءة ملف النسخة الاحتياطية.'); }
  if(backup?.format!=='RIWAQ_TEACHER_BACKUP'||backup.version!==1||backup.user!==user||!Array.isArray(backup.groups)||!backup.lectures||typeof backup.lectures!=='object')
    throw Error('النسخة تخص حساباً آخر أو إصداراً غير مدعوم.');
  const current=await account(null,user), allowed=new Set(current.groups.map(g=>g.id));
  if(backup.groups.some(g=>!allowed.has(g.id))) throw Error('تحتوي النسخة على تكليف غير موجود في حسابك الحالي. حدّث مجموعاتك بالإنترنت أولاً.');
  const entries=Object.entries(backup.lectures);
  if(entries.length>5000) throw Error('عدد المحاضرات في النسخة يتجاوز الحد الآمن.');
  for(const [id,l] of entries){
    if(!/^[0-9a-f-]{36}$/i.test(id)||l?.id!==id||!allowed.has(l.group)||!Array.isArray(l.rows)||l.rows.length>2000||!l.opened)
      throw Error('تحتوي النسخة على سجل محاضرة غير صالح.');
    const seen=new Set();
    for(const r of l.rows){if(!r.code||!r.name||seen.has(r.code)||typeof r.present!=='boolean')throw Error('يوجد صف طالب غير صالح في النسخة.');seen.add(r.code);}
    const existing=current.lectures[id];
    if(existing && JSON.stringify(existing)!==JSON.stringify(l)) throw Error('يوجد تعارض مع محاضرة محفوظة بالمعرف نفسه. احتفظ بنسختين منفصلتين ولا تستبدل البيانات تلقائياً.');
  }
  await account(state=>{for(const [id,l] of entries)state.lectures[id]||=l;},user);
  return entries.length;
}
