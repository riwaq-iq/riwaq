(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const card = $('student-card');
  if (!card) return;
  const status = $('student-card-status');
  const db = window.RiwaqDb?.get();
  const svgNS = 'http://www.w3.org/2000/svg';
  function drawQR(url) {
    const matrix = window.RiwaqQRMatrix?.(url);
    const host = $('student-card-qr');
    host.replaceChildren();
    if (!matrix) { status.textContent = 'تعذّر إنشاء رمز التحقق على هذا الجهاز.'; return; }
    const quiet = 4, size = matrix.length + quiet * 2;
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'رمز التحقق من البطاقة الجامعية');
    const bg = document.createElementNS(svgNS, 'rect');
    bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#fff'); svg.append(bg);
    const path = document.createElementNS(svgNS, 'path');
    const commands=[];
    matrix.forEach((row,y)=>row.forEach((cell,x)=>{if(cell)commands.push(`M${x+quiet} ${y+quiet}h1v1h-1z`);}));
    path.setAttribute('d',commands.join('')); path.setAttribute('fill','#111827'); svg.append(path); host.append(svg);
  }
  function show(data) {
    if (!data?.token) throw Error('لم تصل بيانات البطاقة.');
    $('student-card-name').textContent = data.name || 'طالب رواق';
    $('student-card-department').textContent = data.department || '—';
    $('student-card-stage').textContent = data.stage || '—';
    $('student-card-shift').textContent = data.shift || '—';
    $('student-card-group').textContent = data.group_code || '—';
    $('student-card-issued').textContent = data.issued_at ? new Date(data.issued_at).toLocaleDateString('ar-IQ', {day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'}) : '—';
    const target = new URL('verify-card.html', location.href);
    target.searchParams.set('token', data.token);
    drawQR(target.href);
    $('student-card-content').hidden = false;
  }
  async function load() {
    if (!db) throw Error('إعداد الاتصال بقاعدة البيانات غير مكتمل.');
    const { data } = await db.auth.getSession();
    if (!data?.session?.user) { $('student-card-login').hidden=false; return; }
    const result = await db.rpc('riwaq_my_student_card_v90');
    if (result.error) throw result.error;
    show(result.data);
  }
  $('student-card-renew').addEventListener('click', async () => {
    if (!db || !confirm('سيُلغى رمز البطاقة الحالي ويصدر رمز جديد. هل تريد المتابعة؟')) return;
    const button=$('student-card-renew');button.disabled=true;status.textContent='جارٍ إصدار رمز جديد…';
    try { const result=await db.rpc('riwaq_renew_student_card_v90'); if(result.error) throw result.error; show(result.data); status.textContent='تم إصدار رمز جديد وإبطال الرمز السابق.'; }
    catch { status.textContent='تعذّر تجديد البطاقة. تحقق من تطبيق ترقية قاعدة البيانات.'; }
    finally { button.disabled=false; }
  });
  load().then(()=>{if(!status.textContent)status.textContent='هذه البطاقة تعرض الحد الأدنى من معلوماتك الدراسية للتحقق.';}).catch(()=>status.textContent='تعذّر تحميل البطاقة. سجّل الدخول وتحقق من تحديث قاعدة البيانات.');
})();
