// Regras puras do envio de músicas (sem I/O), separadas pra teste.
// Acesso só pra quem cuida da programação musical: códigos próprios em
// CODIGOS_MUSICAS, separados dos códigos de locutor.
//   CODIGOS_MUSICAS = {"FELIPE-XXXXXXXX": "Felipe", "ANDERSON-YYYYYYYY": "Anderson"}
import crypto from 'node:crypto';
import { normalizeCode, MIN_CODE_LENGTH, MAX_CODE_LENGTH } from './_locutores.js';

export const MUSIC_PREFIX = 'musicas/';
export const MAX_MUSIC_BYTES = 100 * 1024 * 1024;
export const MAX_MUSICAS_POR_ENVIO = 50;
export const MAX_NOME_LENGTH = 200;
export const MAX_ARTISTA_LENGTH = 100;
export const MUSIC_CONTENT_TYPES = ['audio/*', 'application/octet-stream'];

const BLOB_HOST_RE = /^[a-z0-9]+\.public\.blob\.vercel-storage\.com$/;

/** @returns {Record<string, string>} código normalizado -> nome de quem envia */
export function parseMusicCodes(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw || '{}');
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  return Object.fromEntries(
    Object.entries(parsed)
      .map(([code, nome]) => [normalizeCode(code), typeof nome === 'string' ? nome.trim() : ''])
      .filter(([code, nome]) => nome && code.length >= MIN_CODE_LENGTH && code.length <= MAX_CODE_LENGTH),
  );
}

/** Compara em tempo constante. Devolve o nome de quem envia ou null. */
export function findMusicUser(map, code) {
  const wanted = Buffer.from(normalizeCode(code));
  if (wanted.length < MIN_CODE_LENGTH || wanted.length > MAX_CODE_LENGTH) return null;
  let found = null;
  for (const [candidate, nome] of Object.entries(map)) {
    const buf = Buffer.from(candidate);
    if (buf.length === wanted.length && crypto.timingSafeEqual(buf, wanted)) found = nome;
  }
  return found;
}

export const loadMusicCodes = () => parseMusicCodes(process.env.CODIGOS_MUSICAS);

export function isMusicUploadPath(pathname) {
  return typeof pathname === 'string' && pathname.startsWith(MUSIC_PREFIX) && !pathname.includes('..');
}

export function isMusicBlobUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && BLOB_HOST_RE.test(u.hostname) && u.pathname.startsWith('/' + MUSIC_PREFIX);
  } catch {
    return false;
  }
}

/**
 * Valida a lista mandada pelo navegador depois dos uploads.
 * @returns {{musicas: {url: string, nome: string}[]} | {error: string}}
 */
export function parseMusicItems(list) {
  if (!Array.isArray(list) || !list.length) return { error: 'Nenhuma música enviada.' };
  if (list.length > MAX_MUSICAS_POR_ENVIO) {
    return { error: `Mande no máximo ${MAX_MUSICAS_POR_ENVIO} músicas por vez.` };
  }
  const musicas = [];
  for (const item of list) {
    const url = typeof item?.url === 'string' ? item.url : '';
    const nome = typeof item?.nome === 'string' ? item.nome.trim().slice(0, MAX_NOME_LENGTH) : '';
    if (!isMusicBlobUrl(url) || !nome) return { error: 'Arquivo inválido na lista.' };
    musicas.push({ url, nome });
  }
  return { musicas };
}

/**
 * Nome do artista digitado na página (obrigatório): vale pra todas as
 * músicas do lote e sobrescreve o artista das informações do arquivo.
 * @returns {{artista: string} | {error: string}}
 */
export function parseArtista(raw) {
  if (raw === undefined || raw === null) return { error: 'Preencha o nome do artista.' };
  if (typeof raw !== 'string') return { error: 'Nome do artista inválido.' };
  const artista = raw.replace(/\s+/g, ' ').trim();
  if (!artista) return { error: 'Preencha o nome do artista.' };
  if (artista.length > MAX_ARTISTA_LENGTH || /[\u0000-\u001f\u007f]/.test(artista)) {
    return { error: 'Nome do artista inválido.' };
  }
  return { artista };
}
