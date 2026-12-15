/* A single RTL worksheet. Inline strings preserve leading zeros and literal student names. */
(() => {
  'use strict';
  const encoder = new TextEncoder();
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const docRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkgRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const escapeXml = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

  // ZIP stored entries, as required by the OOXML container.
  const crcTable = Uint32Array.from({length:256}, (_, i) => {
    let n = i;
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n >>> 0;
  });
  function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ -1) >>> 0;
  }
  function zip(files) {
    const body = [], index = [];
    let offset = 0, indexSize = 0;
    for (const [path, source] of Object.entries(files)) {
      const name = encoder.encode(path), bytes = encoder.encode(xml + source);
      const local = new Uint8Array(30), central = new Uint8Array(46);
      const l = new DataView(local.buffer), c = new DataView(central.buffer);
      l.setUint32(0, 0x04034b50, true);
      l.setUint16(4, 20, true);
      l.setUint16(12, 33, true); // 1980-01-01
      l.setUint32(14, crc32(bytes), true);
      l.setUint32(18, bytes.length, true);
      l.setUint32(22, bytes.length, true);
      l.setUint16(26, name.length, true);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      central.set(local.subarray(4, 30), 6);
      c.setUint32(42, offset, true);
      body.push(local, name, bytes);
      index.push(central, name);
      offset += local.length + name.length + bytes.length;
      indexSize += central.length + name.length;
    }
    const end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, index.length / 2, true);
    e.setUint16(10, index.length / 2, true);
    e.setUint32(12, indexSize, true);
    e.setUint32(16, offset, true);
    return new Blob([...body, ...index, end], {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  function build(rows) {
    const data = rows.map((row,i) => {
      const cells = row.map((v,j) => '<c r="' + String.fromCharCode(65 + j) + (i+1) +
        '" t="inlineStr"><is><t xml:space="preserve">' + escapeXml(v) + '</t></is></c>').join('');
      return '<row r="' + (i+1) + '">' + cells + '</row>';
    }).join('');
    return zip({
      '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      '_rels/.rels':'<Relationships xmlns="'+pkgRels+'"><Relationship Id="r1" Type="'+docRels+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+docRels+'"><sheets><sheet name="الحضور" sheetId="1" r:id="r1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkgRels+'"><Relationship Id="r1" Type="'+docRels+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews><cols><col min="1" max="1" width="23" customWidth="1"/><col min="2" max="2" width="45" customWidth="1"/><col min="3" max="5" width="22" customWidth="1"/></cols><sheetData>'+data+'</sheetData></worksheet>'
    });
  }
  window.RiwaqAttendanceSheet = {build};
})();
