// Works out how a file should be converted, from its extension and MIME type.

const BY_EXT = {
  pdf: 'pdf',
  jpg: 'image', jpeg: 'image', jfif: 'image', pjpeg: 'image', png: 'image',
  webp: 'image', gif: 'image', bmp: 'image', avif: 'image', svg: 'image', ico: 'image',
  heic: 'heic', heif: 'heic',
  docx: 'docx', docm: 'docx', dotx: 'docx', dotm: 'docx',
  xlsx: 'sheet', xlsm: 'sheet', xlsb: 'sheet', xls: 'sheet', ods: 'sheet', csv: 'sheet', tsv: 'sheet',
  pptx: 'pptx', ppsx: 'pptx', potx: 'pptx', pptm: 'pptx',
  html: 'html', htm: 'html', xhtml: 'html',
  txt: 'text', text: 'text', md: 'text', markdown: 'text', log: 'text', json: 'text', xml: 'text',
  yml: 'text', yaml: 'text', ini: 'text', cfg: 'text', conf: 'text', env: 'text', sql: 'text',
  js: 'text', mjs: 'text', ts: 'text', jsx: 'text', tsx: 'text', css: 'text', scss: 'text',
  py: 'text', rb: 'text', php: 'text', java: 'text', kt: 'text', go: 'text', rs: 'text', swift: 'text',
  c: 'text', h: 'text', cpp: 'text', hpp: 'text', cs: 'text', sh: 'text', bat: 'text', ps1: 'text',
};

const UNSUPPORTED = {
  doc: 'Old Word format. Save it as .docx or PDF first.',
  dot: 'Old Word format. Save it as .docx or PDF first.',
  ppt: 'Old PowerPoint format. Save it as .pptx or PDF first.',
  pps: 'Old PowerPoint format. Save it as .pptx or PDF first.',
  odt: 'OpenDocument text isn’t supported. Save it as .docx or PDF first.',
  odp: 'OpenDocument slides aren’t supported. Save them as .pptx or PDF first.',
  rtf: 'RTF isn’t supported. Save it as .docx or PDF first.',
  pages: 'Apple Pages isn’t supported. Export it as PDF or .docx first.',
  key: 'Apple Keynote isn’t supported. Export it as PDF or .pptx first.',
  numbers: 'Apple Numbers isn’t supported. Export it as PDF or .xlsx first.',
  tif: 'TIFF images aren’t supported. Save them as PNG or JPG first.',
  tiff: 'TIFF images aren’t supported. Save them as PNG or JPG first.',
  zip: 'Archives can’t be converted. Unzip them first.',
};

const TAG = {
  pdf: ['PDF', 'pdf'],
  image: ['IMG', 'image'],
  heic: ['HEIC', 'image'],
  docx: ['DOC', 'doc'],
  sheet: ['XLS', 'sheet'],
  pptx: ['PPT', 'slides'],
  html: ['HTML', 'doc'],
  text: ['TXT', 'doc'],
};

export function detect(file) {
  const name = file.name || '';
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
  const type = (file.type || '').toLowerCase();

  let kind = BY_EXT[ext];
  if (!kind && !UNSUPPORTED[ext]) {
    if (type === 'application/pdf') kind = 'pdf';
    else if (type === 'image/heic' || type === 'image/heif') kind = 'heic';
    else if (type.startsWith('image/') && type !== 'image/tiff') kind = 'image';
    else if (type === 'text/html') kind = 'html';
    else if (type.startsWith('text/') || type === 'application/json') kind = 'text';
  }

  if (!kind) {
    const reason = UNSUPPORTED[ext] || 'This file type can’t be converted to PDF here.';
    return { kind: 'unsupported', tag: ext ? ext.slice(0, 4).toUpperCase() : '?', tagClass: 'bad', reason };
  }
  if (ext === 'csv' || ext === 'tsv') return { kind, tag: ext.toUpperCase(), tagClass: 'sheet' };
  const [tag, tagClass] = TAG[kind];
  return { kind, tag, tagClass };
}
