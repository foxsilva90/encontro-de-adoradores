// Regras puras da conferência de músicas já cadastradas (sem I/O), usadas
// pela página de envio e pelos testes. O workflow (scripts/subir_musicas.py)
// aplica as mesmas regras como rede de segurança na publicação.

/** Minúsculas, sem acento, sem pontuação, espaços únicos. */
export function normalizeText(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// Numeral de cópia no fim do título: "Eu Confio Em Ti 2", "... - 02",
// "... (2)", "...Ti2". Só conta como cópia se o título sem o numeral tiver
// pelo menos duas palavras ("Salmo 68" não vira "Salmo") e o numeral for
// pequeno; assim numeral que faz parte do título não some à toa.
const NUMERAL_FINAL_RE = /^(.*?[a-z])\s*(?:-\s*|\(\s*)?(\d{1,2})\)?$/;

export function titleParts(title) {
  const full = normalizeText(title);
  const match = full.match(NUMERAL_FINAL_RE);
  if (match && match[1].trim().split(' ').length >= 2 && Number(match[2]) >= 1) {
    return { full, base: match[1].trim(), hadNumeral: true };
  }
  return { full, base: full, hadNumeral: false };
}

/**
 * Mesma música? Artista igual (se um dos lados não souber o artista, vale
 * só o título) e título igual, contando numeral final como cópia: vale se
 * existir a versão sem numeral ou com outro numeral.
 */
export function isSameSong(a, b) {
  const artistA = normalizeText(a?.artista);
  const artistB = normalizeText(b?.artista);
  if (artistA && artistB && artistA !== artistB) return false;
  const titleA = titleParts(a?.titulo);
  const titleB = titleParts(b?.titulo);
  if (!titleA.full || !titleB.full) return false;
  if (titleA.full === titleB.full) return true;
  return titleA.base === titleB.base && (titleA.hadNumeral || titleB.hadNumeral);
}

/** Primeira música do catálogo igual à candidata, ou null. */
export function findDuplicate(candidate, catalog) {
  if (!Array.isArray(catalog)) return null;
  return catalog.find((entry) => isSameSong(candidate, entry)) || null;
}

const TRACK_NUMBER_RE = /^\s*\d{1,3}\s*[-._)]\s*/;

/** "01 - Aline Barros - Ressuscita-me.mp3" -> { titulo, artista }. */
export function tagsFromFilename(nome) {
  const base = String(nome || '').replace(/\.[^.]+$/, '')
    .replace(TRACK_NUMBER_RE, '').replace(/_/g, ' ').trim();
  const sep = base.indexOf(' - ');
  if (sep > 0) {
    return { titulo: base.slice(sep + 3).trim(), artista: base.slice(0, sep).trim() };
  }
  return { titulo: base, artista: '' };
}

// ---------------------------------------------------------- tags do arquivo

function decodeText(bytes, encoding) {
  const clean = bytes.filter((b, i, arr) => !(b === 0 && i === arr.length - 1));
  try {
    if (encoding === 1) return new TextDecoder('utf-16').decode(new Uint8Array(clean));
    if (encoding === 2) return new TextDecoder('utf-16be').decode(new Uint8Array(clean));
    if (encoding === 3) return new TextDecoder('utf-8').decode(new Uint8Array(clean));
  } catch { /* cai no latin1 abaixo */ }
  return new TextDecoder('iso-8859-1').decode(new Uint8Array(clean));
}

function parseId3v2(bytes) {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
  const version = bytes[3];
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14)
    | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const end = Math.min(bytes.length, 10 + size);
  const tags = {};
  let pos = 10;
  while (pos + 10 <= end) {
    const id = String.fromCharCode(...bytes.slice(pos, pos + 4));
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const frameSize = version === 4
      ? ((bytes[pos + 4] & 0x7f) << 21) | ((bytes[pos + 5] & 0x7f) << 14)
        | ((bytes[pos + 6] & 0x7f) << 7) | (bytes[pos + 7] & 0x7f)
      : (bytes[pos + 4] << 24) | (bytes[pos + 5] << 16) | (bytes[pos + 6] << 8) | bytes[pos + 7];
    if (frameSize <= 0 || pos + 10 + frameSize > bytes.length) break;
    if (id === 'TIT2' || id === 'TPE1') {
      const body = bytes.slice(pos + 10, pos + 10 + frameSize);
      const text = decodeText([...body.slice(1)], body[0]).replace(/\0.*$/s, '').trim();
      if (text) tags[id === 'TIT2' ? 'titulo' : 'artista'] = text;
    }
    pos += 10 + frameSize;
  }
  return tags.titulo || tags.artista ? tags : null;
}

function parseId3v1(bytes) {
  if (bytes.length < 128) return null;
  const tag = bytes.slice(bytes.length - 128);
  if (String.fromCharCode(...tag.slice(0, 3)) !== 'TAG') return null;
  const field = (from, to) => decodeText([...tag.slice(from, to)], 0).replace(/\0.*$/s, '').trim();
  const titulo = field(3, 33);
  const artista = field(33, 63);
  return titulo || artista ? { titulo, artista } : null;
}

function parseMp4(bytes) {
  // Procura os átomos ©nam (título) e ©ART (artista) dentro do ilst.
  const tags = {};
  const wanted = { '\xa9nam': 'titulo', '\xa9ART': 'artista', 'aART': 'artista' };
  for (let i = 0; i + 8 < bytes.length; i++) {
    const name = String.fromCharCode(...bytes.slice(i + 4, i + 8));
    if (!(name in wanted) || tags[wanted[name]]) continue;
    const atomSize = (bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3];
    // Dentro vem o átomo "data": tamanho(4) + "data" + tipo(4) + locale(4) + texto
    const dataPos = i + 8;
    if (atomSize < 24 || String.fromCharCode(...bytes.slice(dataPos + 4, dataPos + 8)) !== 'data') continue;
    const text = decodeText([...bytes.slice(dataPos + 16, i + atomSize)], 3).replace(/\0.*$/s, '').trim();
    if (text) tags[wanted[name]] = text;
  }
  return tags.titulo || tags.artista ? tags : null;
}

function parseVorbis(bytes) {
  // FLAC/OGG: comentários "TITLE=..." e "ARTIST=..." em texto puro.
  const text = new TextDecoder('iso-8859-1').decode(bytes);
  const grab = (key) => {
    const match = text.match(new RegExp(`${key}=([^\\x00-\\x1f]{1,200})`, 'i'));
    return match ? match[1].trim() : '';
  };
  const titulo = grab('TITLE');
  const artista = grab('ARTIST');
  return titulo || artista ? { titulo, artista } : null;
}

/**
 * Título/artista das informações do arquivo (ID3, MP4, FLAC/OGG).
 * Recebe o começo do arquivo e, se houver, o fim (pro ID3v1).
 * Sem tag reconhecível, devolve null e quem chama usa o nome do arquivo.
 */
export function parseAudioTags(head, tail) {
  const bytes = head instanceof Uint8Array ? head : new Uint8Array(head || []);
  return parseId3v2(bytes) || parseMp4(bytes) || parseVorbis(bytes)
    || (tail ? parseId3v1(tail instanceof Uint8Array ? tail : new Uint8Array(tail)) : null);
}
