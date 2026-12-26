(() => {
  'use strict';
  const db=window.RiwaqDb?.get(),host=document.getElementById('community-moderation-list'),status=document.getElementById('community-moderation-status');
  if(!host)return;
  const el=(tag,text)=>{const n=document.createElement(tag);n.textContent=text||'';return n;};
  async function load(){
    if(!db)throw Error('إعداد قاعدة البيانات غير مكتمل.');
    const owner=await db.rpc('riwaq_is_owner');
    const mod=owner.data===true?{data:true}:await db.rpc('riwaq_can',{p_permission:'study_moderation'});
    if(owner.error||mod.error||!(owner.data===true||mod.data===true))throw Error('هذه الصفحة للمشرفين المخولين فقط.');
    const result=await db.rpc('riwaq_community_pending_v90');if(result.error)throw result.error;
    host.replaceChildren();
    for(const row of result.data||[]){
      const item=el('article');item.className='community-post';item.append(el('strong',row.title+' · '+row.record_type),el('p',row.body),el('small',row.subject_name+' · '+new Date(row.created_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'})));
      const actions=el('div');actions.className='v90-actions';
      for(const [label,state] of [['موافقة','approved'],['إخفاء','hidden'],['رفض','rejected']]){
        const b=el('button',label);b.type='button';b.className='v90-button secondary';b.addEventListener('click',async()=>{b.disabled=true;const r=await db.rpc('riwaq_community_review_v90',{p_type:row.record_type,p_id:row.id,p_status:state});if(r.error){status.textContent='تعذّرت المراجعة. تحقق من صلاحياتك.';b.disabled=false;return;}status.textContent='تم تحديث حالة المشاركة.';await load();});actions.append(b);
      }
      item.append(actions);host.append(item);
    }
    if(!result.data?.length)host.append(el('p','لا توجد مشاركات بانتظار المراجعة.'));
  }
  load().catch(error=>status.textContent=error.message||'تعذّر تحميل قائمة المراجعة.');
})();
