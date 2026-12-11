// Turns laid-out HTML (from Word, Excel, text files...) into PDF pages.
// The element is drawn onto a canvas with html2canvas, one page at a time,
// and each page is embedded into the PDF as a JPEG.

let h2cPromise;
function loadHtml2canvas() {
  h2cPromise ??= import('html2canvas').then((m) => m.default);
  return h2cPromise;
}

const SCALE = 2; // render at 2x for sharp text
const JPEG_QUALITY = 0.88;

async function render(el, x, y, width, height) {
  const html2canvas = await loadHtml2canvas();
  return html2canvas(el, {
    x,
    y,
    width,
    height,
    scale: SCALE,
    backgroundColor: '#ffffff',
    logging: false,
    useCORS: false,
    allowTaint: false,
    imageTimeout: 8000,
  });
}

// Look for a horizontal line near the bottom of the canvas where nothing
// changes between neighbouring rows (the gap between lines of text), so a
// page break doesn't slice through a line. Returns the cut in CSS px.
function findCut(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const from = Math.floor(h * 0.72);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, from, w, h - from).data;
  const rows = h - from;
  const step = 2;
  const same = (a, b) => {
    const ra = a * w * 4;
    const rb = b * w * 4;
    for (let x = 0; x < w; x += step) {
      const i = ra + x * 4;
      const j = rb + x * 4;
      if (
        Math.abs(data[i] - data[j]) +
          Math.abs(data[i + 1] - data[j + 1]) +
          Math.abs(data[i + 2] - data[j + 2]) >
        30
      ) return false;
    }
    return true;
  };
  for (let r = rows - 3; r >= 2; r--) {
    if (same(r, r - 1) && same(r, r + 1) && same(r - 1, r - 2)) {
      return Math.floor((from + r) / SCALE);
    }
  }
  return null;
}

function crop(canvas, heightDevicePx) {
  const c = document.createElement('canvas');
  c.width = canvas.width;
  c.height = Math.max(1, heightDevicePx);
  c.getContext('2d').drawImage(canvas, 0, 0);
  return c;
}

async function embedCanvas(pdf, canvas) {
  const blob = await new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode page'))), 'image/jpeg', JPEG_QUALITY),
  );
  const img = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
  canvas.width = canvas.height = 0; // free memory early
  return img;
}

/**
 * Splits a tall element over as many pages as needed.
 * paper: [width, height] in pt. marginX/marginY: page margins in pt.
 */
export async function captureFlow(pdf, el, { paper, marginX, marginY, onPage }) {
  const [W, H] = paper;
  const contentW = W - 2 * marginX;
  const contentH = H - 2 * marginY;
  const widthPx = Math.ceil(el.scrollWidth || el.getBoundingClientRect().width);
  const totalPx = Math.ceil(el.scrollHeight || el.getBoundingClientRect().height);
  const pt = contentW / widthPx; // pt per CSS px
  const pagePx = Math.floor(contentH / pt);

  let y = 0;
  while (y < totalPx - 1) {
    const h = Math.min(pagePx, totalPx - y);
    let canvas = await render(el, 0, y, widthPx, h);
    let used = h;
    if (y + h < totalPx) {
      const cut = findCut(canvas);
      if (cut && cut > 0) {
        used = cut;
        canvas = crop(canvas, cut * SCALE);
      }
    }
    const img = await embedCanvas(pdf, canvas);
    const page = pdf.addPage([W, H]);
    const drawH = used * pt;
    page.drawImage(img, { x: marginX, y: H - marginY - drawH, width: contentW, height: drawH });
    y += used;
    onPage?.();
  }
}

/** Draws one element as exactly one page of the given size (used for slides). */
export async function captureBox(pdf, el, paper) {
  const rect = el.getBoundingClientRect();
  const w = Math.ceil(rect.width);
  const h = Math.ceil(rect.height);
  const canvas = await render(el, 0, 0, w, h);
  const img = await embedCanvas(pdf, canvas);
  const [W, H] = paper;
  const k = Math.min(W / w, H / h);
  const page = pdf.addPage([W, H]);
  page.drawImage(img, { x: (W - w * k) / 2, y: (H - h * k) / 2, width: w * k, height: h * k });
}
