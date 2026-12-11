// Builds one PDF from a list of files. Runs entirely in the browser.
import { PDFDocument } from 'pdf-lib';
import { captureFlow, captureBox } from './capture.js';

const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };
const IMAGE_MARGIN = { none: 0, small: 18, normal: 36 };
const DOC_MARGIN = 40; // pt, for text, HTML and spreadsheets
const PX_TO_PT = 0.75; // 96 CSS px per inch, 72 pt per inch
const MAX_PAGE_PT = 14400; // PDF page size limit
const MAX_CANVAS_PX = 16_000_000; // safe on iOS
const MAX_SHEET_ROWS = 2000;
const MAX_SHEET_COLS = 60;

export class UserError extends Error {}

function paperFor(opts, landscape = false) {
  const [w, h] = PAPER[opts.size] || PAPER.a4; // "Same as image" falls back to A4 for documents
  return landscape ? [h, w] : [w, h];
}

function stage() {
  const s = document.getElementById('stage');
  s.replaceChildren();
  return s;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function buildPdf(items, opts, progress) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(opts.title || 'Document');
  pdf.setCreator('PDF Tools');
  pdf.setProducer('PDF Tools');

  for (let i = 0; i < items.length; i++) {
    const { file, info } = items[i];
    progress(`Processing ${i + 1} of ${items.length}: ${file.name}`);
    await tick();
    try {
      await addFile(pdf, file, info.kind, opts);
    } catch (err) {
      const msg = err instanceof UserError ? err.message : 'couldn’t be converted. It may be damaged or use features that aren’t supported.';
      if (!(err instanceof UserError)) console.warn(err);
      throw new UserError(`“${file.name}” ${msg}`);
    } finally {
      stage();
    }
  }
  if (pdf.getPageCount() === 0) throw new UserError('Nothing to add: the files contain no pages.');
  progress('Saving PDF…');
  await tick();
  return pdf.save();
}

async function addFile(pdf, file, kind, opts) {
  switch (kind) {
    case 'pdf': return addPdf(pdf, file);
    case 'image':
    case 'heic': return addImage(pdf, file, kind, opts);
    case 'docx': return addDocx(pdf, file, opts);
    case 'sheet': return addSheet(pdf, file, opts);
    case 'pptx': return addPptx(pdf, file);
    case 'text': return addText(pdf, file, opts);
    case 'html': return addHtml(pdf, file, opts);
    default: throw new UserError('isn’t a supported file type.');
  }
}

/* ---------- PDF ---------- */

async function addPdf(pdf, file) {
  const bytes = await file.arrayBuffer();
  let src;
  try {
    src = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (/encrypt/i.test(e?.message || '') || e?.name === 'EncryptedPDFError') {
      throw new UserError('is password-protected or encrypted. Remove the protection and try again.');
    }
    throw new UserError('isn’t a valid PDF or is damaged.');
  }
  const pages = await pdf.copyPages(src, src.getPageIndices());
  for (const p of pages) pdf.addPage(p);
}

/* ---------- Images ---------- */

function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  return 'other';
}

// Reads the EXIF orientation of a JPEG (1 = upright). Phone photos are often
// stored sideways with a rotation flag, which PDFs ignore.
function jpegOrientation(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let off = 2;
  while (off + 4 < v.byteLength) {
    if (v.getUint8(off) !== 0xff) return 1;
    const marker = v.getUint8(off + 1);
    const len = v.getUint16(off + 2);
    if (marker === 0xe1 && v.getUint32(off + 4) === 0x45786966) {
      const tiff = off + 10;
      const little = v.getUint16(tiff) === 0x4949;
      const ifd = tiff + v.getUint32(tiff + 4, little);
      const n = v.getUint16(ifd, little);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 10 > v.byteLength) return 1;
        if (v.getUint16(e, little) === 0x0112) return v.getUint16(e + 8, little);
      }
      return 1;
    }
    if (marker === 0xda) return 1; // start of image data, no EXIF found
    off += 2 + len;
  }
  return 1;
}

async function decodeImage(blob) {
  if (blob.type !== 'image/svg+xml' && 'createImageBitmap' in window) {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) { img.width = 1200; img.height = 1200; } // SVG without a size
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

async function embedViaCanvas(pdf, blob, keepLossless) {
  const isSvg = blob.type === 'image/svg+xml';
  let src;
  try {
    src = await decodeImage(blob);
  } catch {
    throw new UserError('couldn’t be read as an image. It may be damaged or in a format your browser can’t open.');
  }
  let w = src.naturalWidth || src.width;
  let h = src.naturalHeight || src.height;
  let k = isSvg ? 2 : 1; // draw vector images at 2x
  if (w * h * k * k > MAX_CANVAS_PX) k = Math.sqrt(MAX_CANVAS_PX / (w * h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  src.close?.();
  const type = keepLossless ? 'image/png' : 'image/jpeg';
  const out = await new Promise((r) => c.toBlob(r, type, 0.92));
  c.width = c.height = 0;
  const bytes = new Uint8Array(await out.arrayBuffer());
  const img = keepLossless ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  return { img, w, h };
}

async function addImage(pdf, file, kind, opts) {
  let blob = file;
  if (kind === 'heic') {
    // The "csp" build works without eval, so the strict security policy stays on.
    const { heicTo } = await import('heic-to/csp');
    try {
      blob = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
    } catch {
      throw new UserError('couldn’t be read as a HEIC photo.');
    }
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const kindOf = sniff(bytes);
  let placed;
  if (kindOf === 'jpg' && jpegOrientation(bytes) <= 1) {
    try {
      const img = await pdf.embedJpg(bytes);
      placed = { img, w: img.width, h: img.height };
    } catch { /* unusual JPEG: re-encode below */ }
  } else if (kindOf === 'png') {
    try {
      const img = await pdf.embedPng(bytes);
      placed = { img, w: img.width, h: img.height };
    } catch { /* unusual PNG: re-encode below */ }
  }
  if (!placed) {
    const graphic = /image\/(gif|bmp|x-ms-bmp|svg\+xml|x-icon|vnd\.microsoft\.icon|png)/.test(blob.type) || kindOf === 'png';
    placed = await embedViaCanvas(pdf, blob.type ? blob : new Blob([bytes], { type: file.type }), graphic);
  }
  placeImage(pdf, placed, opts);
}

function placeImage(pdf, { img, w, h }, opts) {
  const m = IMAGE_MARGIN[opts.margin] ?? 18;
  if (opts.size === 'fit') {
    let pw = w * PX_TO_PT;
    let ph = h * PX_TO_PT;
    const k = Math.min(1, (MAX_PAGE_PT - 2 * m) / pw, (MAX_PAGE_PT - 2 * m) / ph);
    pw *= k;
    ph *= k;
    const page = pdf.addPage([pw + 2 * m, ph + 2 * m]);
    page.drawImage(img, { x: m, y: m, width: pw, height: ph });
    return;
  }
  const [W, H] = paperFor(opts, w > h);
  const k = Math.min((W - 2 * m) / w, (H - 2 * m) / h);
  const dw = w * k;
  const dh = h * k;
  const page = pdf.addPage([W, H]);
  page.drawImage(img, { x: (W - dw) / 2, y: (H - dh) / 2, width: dw, height: dh });
}

/* ---------- Word (.docx) ---------- */

async function addDocx(pdf, file, opts) {
  const { renderAsync } = await import('docx-preview');
  const s = stage();
  const styles = document.createElement('div');
  const body = document.createElement('div');
  s.append(styles, body);
  try {
    await renderAsync(file, body, styles, {
      inWrapper: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      ignoreWidth: false,
      ignoreHeight: false,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      useBase64URL: true,
      experimental: true,
    });
  } catch {
    throw new UserError('couldn’t be read as a Word document.');
  }
  await waitForImages(body);
  const pages = [...body.querySelectorAll(':scope > section')];
  if (!pages.length) throw new UserError('looks empty.');
  const paper = paperFor(opts);
  for (const sec of pages) {
    // Lay out the page without its top/bottom padding and min-height, then
    // apply that padding as the PDF page margin so every page gets it.
    const cs = getComputedStyle(sec);
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const pageWidthPx = sec.getBoundingClientRect().width;
    sec.style.paddingTop = '0';
    sec.style.paddingBottom = '0';
    sec.style.minHeight = '0';
    sec.style.boxShadow = 'none';
    sec.style.marginBottom = '0';
    const ptPerPx = paper[0] / pageWidthPx;
    const marginY = Math.max(padTop, padBottom, 24) * ptPerPx;
    await captureFlow(pdf, sec, { paper, marginX: 0, marginY });
  }
}

function waitForImages(root) {
  const imgs = [...root.querySelectorAll('img')].filter((i) => !i.complete);
  return Promise.all(imgs.map((i) => i.decode().catch(() => {})));
}

/* ---------- Spreadsheets (.xlsx, .xls, .ods, .csv) ---------- */

const SHEET_CSS = `
  .xl { font: 11px/1.35 Calibri, Carlito, Arial, sans-serif; color: #000; background: #fff; display: inline-block; }
  .xl h2 { font: 600 13px Arial, sans-serif; margin: 0 0 8px; }
  .xl table { border-collapse: collapse; }
  .xl td, .xl th { border: 1px solid #c8c8c8; padding: 2px 6px; white-space: nowrap; vertical-align: top; max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
  .xl tr:first-child td { font-weight: 600; background: #f3f3f3; }
  .xl .note { margin-top: 8px; color: #666; font-style: italic; }
`;

async function addSheet(pdf, file, opts) {
  const XLSX = await import('xlsx');
  let wb;
  try {
    const isText = /\.(csv|tsv)$/i.test(file.name);
    wb = isText
      ? XLSX.read(await file.text(), { type: 'string', raw: true, cellDates: true })
      : XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, cellStyles: false });
  } catch {
    throw new UserError('couldn’t be read as a spreadsheet.');
  }
  let added = 0;
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const rows = range.e.r - range.s.r + 1;
    const cols = range.e.c - range.s.c + 1;
    let note = '';
    if (rows > MAX_SHEET_ROWS || cols > MAX_SHEET_COLS) {
      range.e.r = Math.min(range.e.r, range.s.r + MAX_SHEET_ROWS - 1);
      range.e.c = Math.min(range.e.c, range.s.c + MAX_SHEET_COLS - 1);
      ws['!ref'] = XLSX.utils.encode_range(range);
      note = `Showing the first ${Math.min(rows, MAX_SHEET_ROWS)} rows and ${Math.min(cols, MAX_SHEET_COLS)} columns of ${rows} × ${cols}.`;
    }
    const s = stage();
    const style = document.createElement('style');
    style.textContent = SHEET_CSS;
    const box = document.createElement('div');
    box.className = 'xl';
    const title = document.createElement('h2');
    title.textContent = wb.SheetNames.length > 1 ? name : file.name;
    box.append(title);
    const holder = document.createElement('div');
    // sheet_to_html escapes cell contents; the page's CSP also blocks scripts.
    holder.innerHTML = XLSX.utils.sheet_to_html(ws, { header: '', footer: '' });
    box.append(holder);
    if (note) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = note;
      box.append(p);
    }
    s.append(style, box);
    const widthPx = box.getBoundingClientRect().width;
    const portraitWidthPx = (paperFor(opts)[0] - 2 * DOC_MARGIN) / PX_TO_PT;
    const landscape = widthPx > portraitWidthPx;
    const paper = paperFor(opts, landscape);
    // Don't blow small tables up beyond their real size.
    const contentPx = (paper[0] - 2 * DOC_MARGIN) / PX_TO_PT;
    if (widthPx < contentPx) box.style.width = `${contentPx}px`;
    await captureFlow(pdf, box, { paper, marginX: DOC_MARGIN, marginY: DOC_MARGIN });
    added++;
  }
  if (!added) throw new UserError('has no data in it.');
}

/* ---------- PowerPoint (.pptx) ---------- */

async function addPptx(pdf, file) {
  const { init } = await import('pptx-preview');
  const buf = await file.arrayBuffer();
  const size = await pptxSlideSize(buf);
  const widthPx = 960;
  const heightPx = Math.round((widthPx * size.cy) / size.cx);
  const s = stage();
  const host = document.createElement('div');
  host.style.width = `${widthPx}px`;
  s.append(host);
  try {
    const viewer = init(host, { width: widthPx, height: heightPx, mode: 'list' });
    await viewer.preview(buf);
  } catch (e) {
    console.error(e);
    throw new UserError('couldn’t be read as a PowerPoint file.');
  }
  await waitForImages(host);
  await new Promise((r) => setTimeout(r, 300)); // let charts finish drawing
  const slides = findSlides(host);
  if (!slides.length) throw new UserError('has no slides.');
  const paper = [size.cx / 12700, size.cy / 12700]; // EMU to pt: same size as the original slides
  for (const slide of slides) await captureBox(pdf, slide, paper);
}

// The previewer wraps each slide in an element with this class.
function findSlides(host) {
  return [...host.querySelectorAll('.pptx-preview-slide-wrapper')];
}

async function pptxSlideSize(buf) {
  const fallback = { cx: 12192000, cy: 6858000 }; // 16:9
  try {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file('ppt/presentation.xml')?.async('string');
    const m = xml && /<p:sldSz[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(xml);
    return m ? { cx: +m[1], cy: +m[2] } : fallback;
  } catch {
    return fallback;
  }
}

/* ---------- Text and HTML ---------- */

async function addText(pdf, file, opts) {
  const text = await file.text();
  if (!text.trim()) throw new UserError('is empty.');
  const paper = paperFor(opts);
  const s = stage();
  const pre = document.createElement('pre');
  pre.textContent = text.replace(/\r\n?/g, '\n');
  Object.assign(pre.style, {
    margin: '0',
    width: `${(paper[0] - 2 * DOC_MARGIN) / PX_TO_PT}px`,
    font: '12px/1.5 ui-monospace, Menlo, Consolas, "Liberation Mono", monospace',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    tabSize: '4',
    color: '#111',
    background: '#fff',
  });
  s.append(pre);
  await captureFlow(pdf, pre, { paper, marginX: DOC_MARGIN, marginY: DOC_MARGIN });
}

function sanitizeHtml(source) {
  // A <template> is inert: nothing in it loads or runs while we clean it.
  const tpl = document.createElement('template');
  tpl.innerHTML = source;
  const doc = tpl.content;
  doc.querySelectorAll('script, noscript, iframe, frame, frameset, object, embed, applet, base, meta, link, form, portal').forEach((n) => n.remove());
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const n = attr.name.toLowerCase();
      if (n.startsWith('on') || n === 'srcset' || n === 'ping') el.removeAttribute(attr.name);
      else if (/^(src|href|action|formaction|xlink:href|background|poster)$/.test(n) && !/^(data:image\/|#)/i.test(attr.value.trim())) {
        el.removeAttribute(attr.name); // no external or relative resources
      }
    }
  }
  const holder = document.createElement('div');
  holder.append(doc);
  return '<!doctype html><html><head><meta charset="utf-8"></head><body>' + holder.innerHTML + '</body></html>';
}

async function addHtml(pdf, file, opts) {
  const paper = paperFor(opts);
  const widthPx = Math.round((paper[0] - 2 * DOC_MARGIN) / PX_TO_PT);
  const s = stage();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin'); // no scripts
  frame.style.cssText = `width:${widthPx}px;height:200px;border:0;background:#fff`;
  const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }));
  frame.srcdoc = sanitizeHtml(await file.text());
  s.append(frame);
  await loaded;
  const doc = frame.contentDocument;
  doc.documentElement.style.background = '#fff';
  doc.body.style.margin = '0';
  await waitForImages(doc.body);
  const h = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight);
  frame.style.height = `${h}px`;
  if (!doc.body.textContent.trim() && !doc.body.querySelector('img,svg,canvas')) throw new UserError('is empty.');
  await captureFlow(pdf, doc.body, { paper, marginX: DOC_MARGIN, marginY: DOC_MARGIN });
}
