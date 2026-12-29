/* Riwaq recovery: never expose legacy unscoped content outside its verified track. */
(() => {
  'use strict';
  const KEY = 'riwaq-study-preferences';
  function read() {
    try {
      const preview = new URLSearchParams(location.search).get('preview') === '1';
      const p = JSON.parse(
        (preview ? sessionStorage.getItem('riwaq-admin-preview') : localStorage.getItem(KEY)) ||
          'null',
      );
      return p && p.department_id && p.stage_id && p.shift && (p.group_id || preview) ? p : null;
    } catch {
      return null;
    }
  }
  const norm = (v) =>
    String(v || '')
      .normalize('NFKC')
      .replace(/[\u064B-\u065F]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  function isLegacyScope(p = read()) {
    if (!p) return false;
    const d = norm(p.department_name),
      s = norm(p.stage_name);
    return (
      (!p.university_name || norm(p.university_name).includes('الشيخ الطوسي')) &&
      (d.includes('الأمن السيبراني') || d.includes('الامن السيبراني')) &&
      (s === 'الثانية' || s === 'الثاني' || s === '2' || s === 'المرحلة الثانية') &&
      p.shift === 'morning'
    );
  }
  function sameTrack(x, p = read()) {
    if (!p || !x) return false;
    const dep = x.academic_department_id,
      stage = x.academic_stage_id,
      shift = x.study_shift;
    if (x.university_id && p.university_id && String(x.university_id) !== String(p.university_id)) return false;
    // Rows created before the academic upgrade belong to cyber security / stage 2 / morning ONLY.
    if (dep == null && stage == null && shift == null) return isLegacyScope(p);
    return String(dep) === String(p.department_id) && String(stage) === String(p.stage_id) && String(shift) === String(p.shift);
  }
  function sameScope(row, prefs = read()) {
    return sameTrack(row, prefs) && (!row.group_code || String(row.group_code).trim().toUpperCase() === String(prefs.group_code || '').trim().toUpperCase());
  }
  function noteMatches(note, subject, p = read()) {
    return !!(
      subject &&
      sameScope(subject, p) &&
      (!note.academic_department_id || String(note.academic_department_id) === String(p.department_id)) &&
      (!note.academic_stage_id || String(note.academic_stage_id) === String(p.stage_id)) &&
      (!note.study_shift || note.study_shift === p.shift) &&
      (!note.group_code || String(note.group_code).trim().toUpperCase() === String(p.group_code || '').trim().toUpperCase())
    );
  }
  window.RiwaqAcademic = {
    read,
    isLegacyScope,
    sameScope,
    noteMatches,
    matchSchedule: sameTrack,
    cacheKey() {
      const p = read();
      return p ? `${p.department_id}-${p.stage_id}-${p.shift}-${p.group_id}` : 'unconfigured';
    },
  };
})();
