(() => {
  'use strict';
  const db=window.RiwaqDb?.get();
  const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;};
  const statusLabel={pending:'بانتظار المراجعة',approved:'تم قبول الطلب وتصحيح الحضور',rejected:'تم رفض الطلب'};
  const date=value=>value?new Date(value).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'}):'—';
  async function student(){
    const anchor=document.getElementById('absence');
    if(!anchor||document.getElementById('absence-corrections-v90'))return;
    const section=el('section','','attend-card');section.id='absence-corrections-v90';
    section.append(el('h2','طلبات تصحيح الغياب'),el('p','إذا كنت حاضراً ولم يُسجّل حضورك، أرسل طلباً للتدريسي مع توضيح السبب. لا يتغير السجل إلا بعد المراجعة.'));
    const notice=el('p','','attend-message');notice.setAttribute('role','status');section.append(notice);
    const list=el('div','','attend-list');section.append(list);anchor.after(section);
    async function refresh(){
      if(!navigator.onLine){notice.textContent='تحتاج هذه الخدمة إلى اتصال لإرسال الطلب ومتابعته.';return;}
      try{
        const [sessions,requests]=await Promise.all([
          db.rpc('rq90_my_absence_sessions'),db.rpc('rq90_my_absence_requests')
        ]);
        if(sessions.error)throw sessions.error;if(requests.error)throw requests.error;
        list.replaceChildren();
        for(const row of sessions.data||[]){
          const card=el('article','','attend-request-card');
          card.append(el('strong',row.subject_name),el('small',date(row.opened_at)+' · المجموعة '+row.group_code));
          const form=document.createElement('form');form.className='attend-request-form';
          const label=el('label','سبب طلب التصحيح');const textarea=document.createElement('textarea');textarea.required=true;textarea.minLength=8;textarea.maxLength=1200;textarea.rows=3;textarea.placeholder='اكتب سبباً واضحاً يساعد التدريسي على مراجعة الطلب.';label.append(textarea);
          const send=el('button','إرسال طلب التصحيح','attend-primary');send.type='submit';form.append(label,send);
          form.addEventListener('submit',async event=>{event.preventDefault();send.disabled=true;try{const r=await db.rpc('rq90_request_absence_correction',{p_session:row.session_id,p_reason:textarea.value.trim()});if(r.error)throw r.error;notice.textContent='تم إرسال الطلب. سيظهر التحديث بعد مراجعة التدريسي.';await refresh();}catch{notice.textContent='تعذّر إرسال الطلب. قد يكون سبق إرسال طلب لهذه المحاضرة أو لم يعد الغياب مؤهلاً.';}finally{send.disabled=false;}});
          card.append(form);list.append(card);
        }
        for(const row of requests.data||[]){
          const card=el('article','','attend-request-card');
          card.append(el('strong',row.subject_name+' · '+(statusLabel[row.status]||row.status)),el('small',date(row.opened_at)),el('p','سبب الطلب: '+row.reason));
          if(row.review_note)card.append(el('p','ملاحظة التدريسي: '+row.review_note));list.append(card);
        }
        if(!list.childElementCount)list.append(el('p','لا توجد غيابات مؤهلة لتقديم طلب تصحيح، ولا توجد طلبات سابقة.'));
      }catch{notice.textContent='خدمة طلبات تصحيح الغياب غير مهيأة. تأكد من تطبيق ترقية قاعدة البيانات v90.';}
    }
    await refresh();
  }
  async function teacher(){
    const host=document.getElementById('teacher');if(!host||document.getElementById('absence-review-v90'))return;
    const section=el('section','','attend-card');section.id='absence-review-v90';
    section.append(el('h2','طلبات تصحيح الغياب'),el('p','راجع طلبات الطلاب قبل تعديل سجل الحضور. الموافقة تسجل الحضور مع توثيق طريقة التصحيح.'));
    const notice=el('p','','attend-message');notice.setAttribute('role','status');section.append(notice);
    const list=el('div','','attend-list');section.append(list);
    const before=document.getElementById('upcoming');(before||host.firstElementChild)?.after(section);
    async function refresh(){
      try{
        const response=await db.rpc('rq90_teacher_absence_requests');if(response.error)throw response.error;
        list.replaceChildren();
        for(const row of response.data||[]){
          const card=el('article','','attend-request-card');
          card.append(el('strong',row.student_name+' · '+row.student_code),el('small',row.subject_name+' · '+date(row.opened_at)),el('p',row.reason));
          const actions=el('div','','attend-actions');
          for(const [label,approve] of [['قبول وتصحيح الحضور',true],['رفض الطلب',false]]){
            const button=el('button',label,approve?'attend-primary':'');button.type='button';
            button.addEventListener('click',async()=>{const note=prompt(approve?'ملاحظة للطالب (اختياري):':'سبب الرفض (اختياري):','');if(note===null)return;button.disabled=true;try{const r=await db.rpc('rq90_review_absence_request',{p_request:row.id,p_approve:approve,p_note:note});if(r.error)throw r.error;notice.textContent=approve?'تم تصحيح سجل الحضور وتوثيق العملية.':'تم رفض الطلب.';await refresh();}catch{notice.textContent='تعذّرت مراجعة الطلب. ربما تمت مراجعته من جهاز آخر.';button.disabled=false;}});
            actions.append(button);
          }
          card.append(actions);list.append(card);
        }
        if(!response.data?.length)list.append(el('p','لا توجد طلبات بانتظار المراجعة.'));
      }catch{notice.textContent='تعذّر تحميل طلبات التصحيح. تأكد من تطبيق ترقية v90 وصلاحية التدريسي.';}
    }
    await refresh();
  }
  document.addEventListener('riwaq:attendance-ready',event=>{
    if(!db||event.detail?.checkin||!event.detail?.authed)return;
    if(event.detail?.teacher)teacher().catch(()=>{});else student().catch(()=>{});
  });
})();
