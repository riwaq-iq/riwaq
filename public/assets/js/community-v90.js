(() => {
  'use strict';
  const $=id=>document.getElementById(id), db=window.RiwaqDb?.get();
  const feed=$('community-feed'), status=$('community-status');
  if(!feed)return;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;};
  const note=(text)=>{status.textContent=text||'';};
  async function replies(post,host){
    const response=await db.rpc('riwaq_community_replies_list_v90',{p_post:post.id});
    if(response.error)throw response.error;
    const list=el('div','','community-replies');
    (response.data||[]).forEach(row=>{const item=el('article','','community-reply');item.append(el('strong',row.author_name),el('p',row.body),el('small',new Date(row.created_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'})));list.append(item);});
    const form=document.createElement('form');form.className='community-reply-form';
    const input=document.createElement('textarea');input.required=true;input.maxLength=2500;input.rows=2;input.placeholder='اكتب ردك…';
    const send=el('button','إرسال الرد','community-button');send.type='submit';form.append(input,send);
    form.addEventListener('submit',async e=>{e.preventDefault();send.disabled=true;try{const r=await db.rpc('riwaq_community_reply_v90',{p_post:post.id,p_body:input.value.trim()});if(r.error)throw r.error;input.value='';note('أُرسل ردك للمراجعة قبل ظهوره.');}catch{note('تعذّر إرسال الرد. تأكد من تسجيل الدخول.');}finally{send.disabled=false;}});
    host.append(list,form);
  }
  async function loadSubjects(){
    const select=$('community-submit')?.elements.subject;
    if(!select||!db)return;
    const {data:auth}=await db.auth.getUser();
    if(!auth?.user)return;
    const profile=await db.from('profiles').select('academic_department_id,academic_stage_id,study_shift').eq('id',auth.user.id).maybeSingle();
    if(profile.error||!profile.data?.academic_department_id||!profile.data?.academic_stage_id)return;
    const result=await db.from('subjects').select('id,name').eq('is_visible',true)
      .eq('academic_department_id',profile.data.academic_department_id)
      .eq('academic_stage_id',profile.data.academic_stage_id)
      .eq('study_shift',profile.data.study_shift).order('name').limit(250);
    if(result.error)return;
    for(const subject of result.data||[]) select.add(new Option(subject.name,subject.id));
  }
  async function load(){
    feed.replaceChildren(el('p','جارٍ تحميل المشاركات…'));
    if(!db){feed.replaceChildren(el('p','المجتمع يحتاج إعداد قاعدة البيانات.'));return;}
    const response=await db.rpc('riwaq_community_list_v90',{p_subject:null});
    if(response.error)throw response.error;
    feed.replaceChildren();
    for(const row of response.data||[]){
      const article=el('article','','community-post');
      const head=el('div','','community-post-head');head.append(el('strong',row.title),el('small',row.subject_name+' · '+new Date(row.created_at).toLocaleDateString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'})));
      article.append(head,el('p',row.body),el('small',row.author_name+' · '+row.reply_count+' ردود'));
      const toggle=el('button','عرض النقاش والرد','community-button secondary');toggle.type='button';
      const panel=el('div','','community-discussion');panel.hidden=true;
      toggle.addEventListener('click',async()=>{panel.hidden=!panel.hidden;if(!panel.hidden&&!panel.dataset.loaded){try{await replies(row,panel);panel.dataset.loaded='1';}catch{panel.append(el('p','تعذّر تحميل الردود.'));}}});
      article.append(toggle,panel);feed.append(article);
    }
    if(!response.data?.length)feed.append(el('p','لا توجد مشاركات منشورة بعد. كن أول من يشارك سؤالاً أو فائدة.'));
  }
  $('community-submit')?.addEventListener('submit',async e=>{
    e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]');button.disabled=true;
    try{const {data}=await db.auth.getSession();if(!data?.session?.user)throw Error('سجّل الدخول أولاً.');
      const r=await db.rpc('riwaq_community_submit_v90',{p_title:form.elements.title.value.trim(),p_body:form.elements.body.value.trim(),p_subject:form.elements.subject.value||null});
      if(r.error)throw r.error;form.reset();note('وصلت مشاركتك إلى فريق الإشراف وستظهر بعد الموافقة.');
    }catch(err){note(err.message?.includes('سجّل')?'سجّل الدخول للمشاركة.':'تعذّر إرسال المشاركة. تحقق من مسارك الدراسي وتحديث قاعدة البيانات.');}
    finally{button.disabled=false;}
  });
  async function showModerationLink(){
    if(!db)return;
    const {data}=await db.auth.getSession();if(!data?.session?.user)return;
    const owner=await db.rpc('riwaq_is_owner');
    const moderator=owner.data===true?{data:true}:await db.rpc('riwaq_can',{p_permission:'study_moderation'});
    if(owner.data===true||moderator.data===true){
      const link=document.createElement('a');link.href='community-admin.html';link.className='v90-button secondary';link.textContent='مراجعة المشاركات';
      document.querySelector('.v90-page-heading')?.after(link);
    }
  }
  showModerationLink().catch(()=>{});
  loadSubjects().catch(()=>{});
  load().catch(()=>{feed.replaceChildren(el('p','تعذّر تحميل المجتمع الأكاديمي. تحقق من تحديث قاعدة البيانات.'));});
})();
