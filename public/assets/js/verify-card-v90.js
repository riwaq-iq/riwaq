(() => {
  'use strict';
  const token = new URLSearchParams(location.search).get('token');
  const status = document.getElementById('card-verification-status');
  const result = document.getElementById('card-verification-result');
  const db = window.RiwaqDb?.get();
  const field = (id,value) => { const node=document.getElementById(id); if(node)node.textContent=value||'—'; };
  async function verify() {
    if(!token || !/^[0-9a-f-]{36}$/i.test(token)) throw Error('رمز البطاقة غير صالح.');
    if(!db) throw Error('تعذّر الاتصال بخدمة التحقق.');
    const response=await db.rpc('riwaq_verify_student_card_v90',{p_token:token});
    if(response.error) throw response.error;
    const data=response.data;
    if(!data?.valid) { status.textContent='هذه البطاقة غير صالحة أو تم إيقافها.'; status.dataset.state='invalid'; return; }
    field('verified-name',data.name);field('verified-department',data.department);field('verified-stage',data.stage);
    field('verified-shift',data.shift);field('verified-group',data.group_code);
    field('verified-issued',data.issued_at?new Date(data.issued_at).toLocaleDateString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'}):'');
    result.hidden=false;status.textContent='البطاقة صالحة وفق بيانات رواق.';status.dataset.state='valid';
  }
  verify().catch(()=>{status.textContent='تعذّر التحقق من البطاقة. حاول عند توفر اتصال بالإنترنت.';status.dataset.state='invalid';});
})();
