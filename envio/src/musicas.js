import { upload } from '@vercel/blob/client';
import { findDuplicate, isSameSong, parseAudioTags, tagsFromFilename } from './catalogo.js';

const STORAGE_KEY = 'codigo-musicas';
const ARTISTA_KEY = 'artista-musicas';
const MULTIPART_FROM_BYTES = 20 * 1024 * 1024;

const $ = (id) => document.getElementById(id);
const steps = { code: $('step-code'), file: $('step-file'), done: $('step-done') };

let codigo = '';
let maxMusicas = 50;
let maxBytes = 100 * 1024 * 1024;
/** @type {{file: File, status: 'fila' | 'enviando' | 'ok' | 'erro', url?: string,
 *  titulo: string, artistaArquivo: string, duplicada: string}[]} */
let items = [];
let uploading = false;
let leftOut = 0; // músicas que não couberam no lote
let catalogo = null; // músicas já cadastradas na rádio (null = ainda não conferiu)
let catalogoIndisponivel = false;

function show(step) {
  Object.entries(steps).forEach(([name, el]) => { el.hidden = name !== step; });
}

function showError(el, text) {
  el.textContent = text;
  el.hidden = !text;
}

function slugify(text) {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'musica';
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

async function postJson(url, body) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}

async function checkCode(value) {
  const data = await postJson('/api/musicas/entrar', { codigo: value });
  codigo = value;
  maxMusicas = data.maxMusicas || maxMusicas;
  maxBytes = data.maxBytes || maxBytes;
  localStorage.setItem(STORAGE_KEY, value);
  $('user-name').textContent = data.nome;
  $('drop-hint').textContent =
    `Pode escolher várias de uma vez (até ${maxMusicas}). MP3, WAV, M4A ou FLAC, até ${formatSize(maxBytes)} cada.`;
  show('file');
  loadCatalogo();
}

/** Busca o catálogo da rádio pra avisar duplicada antes do envio. */
async function loadCatalogo() {
  if (catalogo || catalogoIndisponivel) return;
  $('catalogo-status').textContent = 'Conferindo as músicas já cadastradas na rádio…';
  try {
    const data = await postJson('/api/musicas/catalogo', { codigo });
    catalogo = Array.isArray(data.musicas) ? data.musicas : [];
    $('catalogo-status').textContent =
      `Conferência ligada: ${catalogo.length} músicas já cadastradas na playlist Louvores 24h.`;
  } catch {
    catalogoIndisponivel = true;
    $('catalogo-status').textContent =
      'Não consegui conferir as músicas já cadastradas agora. Pode enviar: duplicada é barrada na publicação.';
  }
  checkDuplicates();
  renderList();
}

const artistaLote = () => $('artista').value.replace(/\s+/g, ' ').trim();
const artistaDe = () => artistaLote(); // campo obrigatório: é ele que vale

/** Marca duplicada: já cadastrada na rádio ou repetida dentro do lote. */
function checkDuplicates() {
  const seen = [];
  for (const item of items) {
    item.duplicada = '';
    if (item.status === 'ok') continue;
    const candidate = { titulo: item.titulo, artista: artistaDe() || item.artistaArquivo };
    const existing = catalogo ? findDuplicate(candidate, catalogo) : null;
    if (existing) {
      item.duplicada = `⚠️ Já cadastrada na rádio (${existing.artista} - ${existing.titulo}). Fica fora do envio.`;
    } else if (seen.some((other) => isSameSong(candidate, other))) {
      item.duplicada = '⚠️ Repetida neste lote. Só a primeira é enviada.';
    } else {
      seen.push(candidate);
    }
  }
}

/** Título/artista do arquivo: informações gravadas, senão o nome do arquivo. */
async function readTags(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
    const tail = file.size > 128
      ? new Uint8Array(await file.slice(file.size - 128).arrayBuffer()) : null;
    const tags = parseAudioTags(head, tail);
    const fromName = tagsFromFilename(file.name);
    return {
      titulo: (tags?.titulo || '').trim() || fromName.titulo,
      artistaArquivo: (tags?.artista || '').trim() || fromName.artista,
    };
  } catch {
    const fromName = tagsFromFilename(file.name);
    return { titulo: fromName.titulo, artistaArquivo: fromName.artista };
  }
}

const STATUS_TEXT = { fila: '', enviando: 'enviando…', ok: '✓ enviada', erro: '✗ falhou' };

function renderList() {
  const list = $('file-list');
  list.replaceChildren();
  list.hidden = !items.length;
  items.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = item.status === 'ok' ? 'ok' : item.status === 'erro' ? 'err'
      : item.duplicada ? 'dup' : '';
    const name = document.createElement('span');
    name.textContent = `${item.file.name} (${formatSize(item.file.size)})`;
    const detected = document.createElement('span');
    detected.className = 'detected';
    detected.textContent = `${artistaDe() || item.artistaArquivo || 'Preencha o nome do artista'} - ${item.titulo}`;
    name.append(detected);
    if (item.duplicada) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = item.duplicada;
      name.append(badge);
    }
    const side = document.createElement('span');
    if (item.status === 'fila' && !uploading) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Tirar ${item.file.name}`);
      remove.addEventListener('click', () => {
        items = items.filter((_, j) => j !== i);
        leftOut = 0;
        checkDuplicates();
        renderList();
      });
      side.append(remove);
    } else {
      side.textContent = STATUS_TEXT[item.status];
    }
    li.append(name, side);
    list.append(li);
  });
  renderLimit();
  $('send-btn').disabled = uploading || !artistaLote()
    || !items.some((it) => !it.duplicada && it.status !== 'ok');
  $('send-btn').textContent = uploading ? 'Enviando…'
    : !artistaLote() ? 'Preencha o nome do artista para enviar' : 'Enviar músicas';
}

/** Contador do lote e aviso quando chega no máximo. */
function renderLimit() {
  $('count').hidden = !items.length;
  const duplicadas = items.filter((it) => it.duplicada).length;
  $('count').textContent = `${items.length} de ${maxMusicas} músicas neste lote`
    + (duplicadas ? ` · ${items.length - duplicadas} para enviar, ${duplicadas} já cadastrada(s) fora do envio` : '');
  const full = items.length >= maxMusicas;
  const resto = leftOut === 1 ? '1 música ficou de fora' : `${leftOut} músicas ficaram de fora`;
  $('limit-msg').hidden = !full;
  $('limit-msg').textContent = !full ? ''
    : `⚠️ Lote cheio: ${maxMusicas} músicas é o máximo por envio. `
      + (leftOut ? `${resto}; envie estas e depois mande o resto num novo lote.`
        : 'Envie estas e mande as próximas num novo lote.');
}

async function addFiles(fileList) {
  showError($('file-error'), '');
  const known = new Set(items.map((it) => `${it.file.name}:${it.file.size}`));
  const tooBig = [];
  const novos = [];
  for (const file of fileList) {
    if (file.size > maxBytes) tooBig.push(file.name);
    else if (!known.has(`${file.name}:${file.size}`)) novos.push(file);
  }
  const room = Math.max(maxMusicas - items.length, 0);
  const accepted = novos.slice(0, room);
  leftOut = Math.max(novos.length - room, 0);
  const withTags = await Promise.all(accepted.map(async (file) => ({
    file, status: 'fila', duplicada: '', ...(await readTags(file)),
  })));
  items = [...items, ...withTags];
  showError($('file-error'), tooBig.length ? `Maior que ${formatSize(maxBytes)}: ${tooBig.join(', ')}.` : '');
  checkDuplicates();
  renderList();
}

function setProgress(pct, text) {
  $('bar').hidden = false;
  $('bar-fill').style.width = `${pct}%`;
  $('status').textContent = text;
}

async function uploadOne(item, index, total) {
  const ext = (item.file.name.match(/\.[a-z0-9]{1,5}$/i) || ['.mp3'])[0].toLowerCase();
  const base = slugify(item.file.name.replace(/\.[^.]+$/, ''));
  const blob = await upload(`musicas/${base}${ext}`, item.file, {
    access: 'public',
    handleUploadUrl: '/api/upload',
    clientPayload: JSON.stringify({ codigo }),
    contentType: item.file.type || 'application/octet-stream',
    multipart: item.file.size > MULTIPART_FROM_BYTES,
    onUploadProgress: ({ percentage }) => setProgress(
      ((index + percentage / 100) / total) * 100,
      `Enviando ${index + 1} de ${total}… (não feche esta página)`,
    ),
  });
  return blob.url;
}

async function sendAll() {
  uploading = true;
  $('send-btn').textContent = 'Enviando…';
  showError($('file-error'), '');
  const pending = items.filter((it) => it.status !== 'ok' && !it.duplicada);
  for (const [index, item] of pending.entries()) {
    item.status = 'enviando';
    renderList();
    try {
      item.url = await uploadOne(item, index, pending.length);
      item.status = 'ok';
    } catch {
      item.status = 'erro';
    }
    renderList();
  }

  const enviadas = items.filter((it) => it.status === 'ok');
  const falhas = items.filter((it) => it.status === 'erro');
  try {
    if (!enviadas.length) throw new Error('Nenhuma música foi enviada. Confira sua internet e tente de novo.');
    setProgress(100, 'Colocando na playlist…');
    await postJson('/api/musicas/publicar', {
      codigo,
      artista: artistaLote(),
      musicas: enviadas.map((it) => ({ url: it.url, nome: it.file.name })),
    });
    $('done-count').textContent = enviadas.length === 1 ? '1 música' : `${enviadas.length} músicas`;
    showError($('done-failed'), falhas.length
      ? `Não consegui enviar: ${falhas.map((it) => it.file.name).join(', ')}. Tente essas de novo.`
      : '');
    show('done');
  } catch (err) {
    showError($('file-error'), err.message || 'Falha no envio. Tente de novo.');
    $('send-btn').textContent = 'Tentar de novo';
  } finally {
    uploading = false;
    renderList();
  }
}

function resetFileStep() {
  items = [];
  leftOut = 0;
  $('arquivos').value = '';
  $('bar').hidden = true;
  $('status').textContent = '';
  $('send-btn').textContent = 'Enviar músicas';
  showError($('file-error'), '');
  renderList();
}

$('step-code').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = $('codigo').value.trim().toUpperCase();
  showError($('code-error'), '');
  if (!value) return showError($('code-error'), 'Digite o código.');
  $('code-btn').disabled = true;
  try {
    await checkCode(value);
  } catch (err) {
    showError($('code-error'), err.message);
  } finally {
    $('code-btn').disabled = false;
  }
});

$('arquivos').addEventListener('change', (e) => {
  addFiles(e.target.files);
  e.target.value = '';
});
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  if (!uploading) addFiles(e.dataTransfer.files);
});

$('step-file').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!artistaLote()) { $('artista').focus(); return; }
  if (items.some((it) => !it.duplicada) && !uploading) sendAll();
});

let artistaTimer;
$('artista').addEventListener('input', () => {
  localStorage.setItem(ARTISTA_KEY, $('artista').value);
  clearTimeout(artistaTimer);
  artistaTimer = setTimeout(() => { checkDuplicates(); renderList(); }, 300);
});
$('artista').value = localStorage.getItem(ARTISTA_KEY) || '';

$('change-code').addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  $('codigo').value = '';
  resetFileStep();
  show('code');
});

$('again').addEventListener('click', () => {
  resetFileStep();
  show('file');
});

window.addEventListener('beforeunload', (e) => {
  if (uploading) e.preventDefault();
});

const saved = localStorage.getItem(STORAGE_KEY);
if (saved) {
  $('codigo').value = saved;
  checkCode(saved).catch(() => show('code'));
}
