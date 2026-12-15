(() => {
  'use strict';
  if (window.top === window || new URLSearchParams(location.search).get('preview') !== '1') return;
  const ownerClient = window.RiwaqDb.forPreviewOwner();
  if (!ownerClient) return;
  let result;
  window.RiwaqPreviewPublications = (section) => {
    if (!result) {
      const prefs = window.RiwaqAcademic?.read();
      result = ownerClient.rpc('riwaq_preview_publications_v58', {
        p_department: prefs?.department_id || null,
        p_stage: prefs?.stage_id || null,
        p_shift: prefs?.shift || null,
        p_group: prefs?.group_id || null,
      });
    }
    return Promise.resolve(result).then(({ data, error }) => ({
      data: data?.[section] || [],
      error,
    }));
  };
})();
