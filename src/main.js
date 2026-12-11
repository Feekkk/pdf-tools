import './style.css';
import { detect } from './detect.js';

const $ = (id) => document.getElementById(id);
const drop = $('drop');
const picker = $('picker');
const list = $('list');
const listWrap = $('list-wrap');
const count = $('count');
const go = $('go');
const status = $('status');
const nameInput = $('opt-name');

/** @type {{id:number, file:File, info:ReturnType<typeof detect>}[]} */
let items = [];
let nextId = 1;
let busy = false;
let nameTouched = false;

const ICON = {
  up: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  down: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  remove: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};

function formatSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function setStatus(text, kind = '') {
  status.textContent = text;
  status.className = `status ${kind}`;
}

function addFiles(files) {
  const fresh = [...files].map((file) => ({ id: nextId++, file, info: detect(file) }));
  if (!fresh.length) return;
  items.push(...fresh);
  if (!nameTouched) {
    const first = items[0].file.name.replace(/\.[^.]+$/, '');
    nameInput.value = items.length > 1 ? `${first}-merged` : first || 'document';
  }
  setStatus('');
  renderList();
}

function move(from, to) {
  if (to < 0 || to >= items.length || from === to) return;
  const [it] = items.splice(from, 1);
  items.splice(to, 0, it);
  renderList();
}

function renderList() {
  listWrap.hidden = items.length === 0;
  const bad = items.filter((i) => i.info.kind === 'unsupported').length;
  count.textContent = `${items.length} file${items.length === 1 ? '' : 's'}${bad ? ` · ${bad} can’t be converted` : ''}`;
  list.replaceChildren(
    ...items.map((it, idx) => {
      const li = document.createElement('li');
      li.className = 'item';
      li.draggable = true;
      li.dataset.index = idx;

      const tag = document.createElement('span');
      tag.className = `tag ${it.info.tagClass}`;
      tag.textContent = it.info.tag;

      const meta = document.createElement('span');
      meta.className = 'meta';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = it.file.name;
      name.title = it.file.name;
      const sub = document.createElement('span');
      sub.className = 'sub';
      if (it.info.kind === 'unsupported') {
        sub.classList.add('bad');
        sub.textContent = `${it.info.reason} It will be skipped.`;
      } else {
        sub.textContent = formatSize(it.file.size);
      }
      meta.append(name, sub);

      const btn = (icon, label, onClick, disabled) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'icon';
        b.innerHTML = ICON[icon];
        b.setAttribute('aria-label', `${label} ${it.file.name}`);
        b.title = label;
        b.disabled = disabled;
        b.addEventListener('click', onClick);
        return b;
      };

      li.append(
        tag,
        meta,
        btn('up', 'Move up', () => move(idx, idx - 1), idx === 0),
        btn('down', 'Move down', () => move(idx, idx + 1), idx === items.length - 1),
        btn('remove', 'Remove', () => {
          items.splice(idx, 1);
          renderList();
        }),
      );
      return li;
    }),
  );
  go.disabled = busy || !items.some((i) => i.info.kind !== 'unsupported');
}

/* ---------- Reordering by drag and drop ---------- */

let dragIndex = null;
list.addEventListener('dragstart', (e) => {
  const li = e.target.closest('.item');
  if (!li) return;
  dragIndex = +li.dataset.index;
  li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragIndex));
});
list.addEventListener('dragend', () => {
  dragIndex = null;
  list.querySelectorAll('.item').forEach((n) => n.classList.remove('dragging', 'drop-before', 'drop-after'));
});
function dropPosition(e, li) {
  const r = li.getBoundingClientRect();
  return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
}
list.addEventListener('dragover', (e) => {
  if (dragIndex === null) return;
  const li = e.target.closest('.item');
  if (!li) return;
  e.preventDefault();
  e.stopPropagation();
  list.querySelectorAll('.item').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
  li.classList.add(`drop-${dropPosition(e, li)}`);
});
list.addEventListener('drop', (e) => {
  if (dragIndex === null) return;
  const li = e.target.closest('.item');
  if (!li) return;
  e.preventDefault();
  e.stopPropagation();
  let to = +li.dataset.index + (dropPosition(e, li) === 'after' ? 1 : 0);
  if (dragIndex < to) to--;
  move(dragIndex, to);
});

/* ---------- Adding files ---------- */

drop.addEventListener('click', () => picker.click());
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    picker.click();
  }
});
picker.addEventListener('change', () => {
  addFiles(picker.files);
  picker.value = '';
});

// Accept files dropped anywhere on the page.
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  drop.classList.add('over');
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) {
    dragDepth = 0;
    drop.classList.remove('over');
  }
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  drop.classList.remove('over');
  addFiles(e.dataTransfer.files);
});

$('clear').addEventListener('click', () => {
  items = [];
  nameTouched = false;
  nameInput.value = 'document';
  setStatus('');
  renderList();
});
nameInput.addEventListener('input', () => {
  nameTouched = true;
});

/* ---------- Building the PDF ---------- */

function safeName(s) {
  const base = s.trim().replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').slice(0, 120);
  return `${base || 'document'}.pdf`;
}

function download(bytes, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

go.addEventListener('click', async () => {
  const usable = items.filter((i) => i.info.kind !== 'unsupported');
  if (!usable.length || busy) return;
  busy = true;
  go.disabled = true;
  go.textContent = 'Working…';
  const filename = safeName(nameInput.value);
  let mod;
  try {
    mod = await import('./convert.js');
    const { buildPdf } = mod;
    const t0 = performance.now();
    const bytes = await buildPdf(
      usable,
      {
        size: $('opt-size').value,
        margin: $('opt-margin').value,
        title: filename.replace(/\.pdf$/, ''),
      },
      (msg) => setStatus(msg),
    );
    download(bytes, filename);
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    setStatus(`Done: ${filename} (${formatSize(bytes.length)}) in ${secs}s.`, 'ok');
  } catch (err) {
    const msg = mod && err instanceof mod.UserError
      ? err.message
      : 'Something went wrong. Your device may be low on memory. Try fewer or smaller files.';
    setStatus(msg, 'err');
  } finally {
    busy = false;
    go.textContent = 'Create PDF';
    renderList();
  }
});

renderList();
