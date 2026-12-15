(() => {
  'use strict';
  const C=window.RiwaqCampus, form=document.getElementById('campus-bulk-form');
  if(!C||!form) return;
  const fields=form.elements, host=document.getElementById('campus-bulk-rows');
  const status=document.getElementById('campus-bulk-status');
  let state, files=[];
  const tells=(s)=>{status.textContent=s;};
  const needed=(action,row,module='notes')=>state.owner || state.grants.some((g)=>g.enabled&&g.permission===module&&
    (!g.expires_at||Date.parse(g.expires_at)>Date.now())&&g['can_'+action]&&
    (!g.university_id||g.university_id===row.university_id)&&
    (!g.department_id||g.department_id===row.academic_department_id)&&
    (!g.stage_id||g.stage_id===row.academic_stage_id)&&
    (!g.shift||g.shift===row.study_shift)&&(!g.group_code||g.group_code===row.group_code));
  let subjects=[];
  async function reload(){
    if(!state) return;
    const p=window.RiwaqAdminScope?.get();
    if(!p) return;
    try {
      const all=await C.query(state.db.from('subjects').select('*').eq('academic_department_id',p.academic_department_id)
        .eq('academic_stage_id',p.academic_stage_id).eq('study_shift',p.study_shift).order('name'));
      subjects=(all||[]).filter((row)=>needed('create',row));
      fields.subject.replaceChildren(new Option('اختر المادة',''),...subjects.map((row)=>new Option(row.name,row.id)));
      form.closest('details').hidden=!subjects.length;
      fields.subject.onchange();
    }catch(error){tells(error.message);}
  }
  document.addEventListener('riwaq:admin-panel',(event)=>{
    if(event.detail.panel==='notes'){state=event.detail;reload();}
  });
  document.addEventListener('riwaq:scope-changed',()=>{if(!document.getElementById('panel-notes').hidden) reload();});
  fields.subject.onchange=()=>{
    const row=subjects.find((s)=>s.id===fields.subject.value);
    fields.publish.disabled=!row||!needed('publish',row);
    if(fields.publish.disabled) fields.publish.checked=false;
    syncOffline();
  };
  function syncOffline() {
    const row=subjects.find((subject)=>subject.id===fields.subject.value);
    fields.offline.disabled=!row || !needed('create',row,'campus_file') ||
      (fields.publish.checked && !needed('publish',row,'campus_file'));
    if(fields.offline.disabled) fields.offline.checked=false;
  }
  fields.publish.onchange=syncOffline;
  fields.pdfs.onchange=()=>{
    files=[...fields.pdfs.files];host.replaceChildren();
    if(files.length>12){files=[];fields.pdfs.value='';return tells('اختر ١٢ ملفًا أو أقل.');}
    for(const file of files){
      const label=C.element('label','عنوان '+file.name);
      const input=C.element('input');input.required=true;input.maxLength=160;input.value=file.name.replace(/\.pdf$/i,'').slice(0,160);
      label.append(input);host.append(label);
    }
    tells(files.length+' ملف جاهز للمراجعة.');
  };
  form.onsubmit=async(event)=>{
    event.preventDefault();
    const publish=fields.publish.checked, offline=fields.offline.checked;
    const target=fields.subject.value, row=subjects.find((s)=>s.id===target);
    if(!row||!files.length) return tells('اختر مادة وملفات PDF.');
    const button=form.querySelector('[type=submit]');button.disabled=true;
    const uploaded=[];
    let bucket;
    try{
      const titles=[...host.querySelectorAll('input')].map((x)=>x.value.trim());
      const root=new URL(window.PORTAL_CONFIG.SUPABASE_URL).origin;
      const user=state.user.id;
      bucket=state.db.storage.from('riwaq-study-pdf');
      for(const [index,file] of files.entries()) {
        if(file.size>50*1048576 || await file.slice(0,5).text()!=='%PDF-') throw Error('اختر ملفات PDF بحجم لا يتجاوز ٥٠ ميغابايت للملف.');
        if(!titles[index]) throw Error('أدخل عنوانًا لكل ملف.');
        tells('رفع '+(index+1)+' من '+files.length+'…');
        const path=user+'/'+crypto.randomUUID()+'.pdf';
        await C.query(window.RiwaqStorageUpload.upload(
          state.db, 'riwaq-study-pdf', path, file, fields.pdfs, 'رفع الملف ' + (index + 1) + ' من ' + files.length,
        ));
        uploaded.push({path,title:titles[index],size_mb:Math.round(file.size/104857.6)/10});
      }
      await C.query(state.db.rpc('riwaq_batch_notes_v68',{p_subject:target,p_items:uploaded,p_root:root,p_publish:publish,p_offline:offline}));
      tells(publish?'نُشرت دفعة الملازم.':'حُفظت الدفعة في الملازم المخفية للمراجعة.');
      files=[];fields.pdfs.value='';host.replaceChildren();
      document.dispatchEvent(new Event('riwaq:bulk-notes-saved'));
    }catch(error){
      if(uploaded.length && bucket) await bucket.remove(uploaded.map((item)=>item.path)).catch(()=>{});
      tells(error.message||'تعذّر حفظ الدفعة.');
    }finally{button.disabled=false;}
  };
})();
