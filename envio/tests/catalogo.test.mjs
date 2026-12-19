import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeText, titleParts, isSameSong, findDuplicate, tagsFromFilename, parseAudioTags,
} from '../src/catalogo.js';

const CATALOGO = [
  { titulo: 'Eu Confio Em Ti', artista: 'Anderson Gustavo' },
  { titulo: 'Salmo 68', artista: 'Anderson Gustavo' },
  { titulo: 'Não Há Outro', artista: 'Anderson Gustavo e Felipe Silva' },
];

test('normalizeText tira acento, maiúscula e pontuação', () => {
  assert.equal(normalizeText('  Não   Há Outro! '), 'nao ha outro');
});

test('titleParts reconhece numeral de cópia no fim', () => {
  for (const titulo of ['Eu Confio Em Ti 2', 'Eu Confio Em Ti 02', 'Eu Confio Em Ti - 2',
    'Eu Confio Em Ti (2)', 'Eu Confio Em Ti2']) {
    assert.deepEqual(titleParts(titulo),
      { full: normalizeText(titulo), base: 'eu confio em ti', hadNumeral: true }, titulo);
  }
  assert.equal(titleParts('Salmo 68').hadNumeral, false);
  assert.equal(titleParts('Eu Confio Em Ti').hadNumeral, false);
});

test('numeral final conta como a mesma música já cadastrada', () => {
  const candidata = { titulo: 'Eu Confio Em Ti 2', artista: 'Anderson Gustavo' };
  assert.equal(findDuplicate(candidata, CATALOGO).titulo, 'Eu Confio Em Ti');
  assert.ok(isSameSong(candidata, { titulo: 'EU CONFIO EM TI - 3', artista: 'anderson gustavo' }));
  assert.ok(isSameSong({ titulo: 'Eu Confio Em Ti', artista: 'Anderson Gustavo' },
    { titulo: 'Eu Confio Em Ti 2', artista: 'Anderson Gustavo' }));
});

test('numeral que faz parte do título não gera duplicada falsa', () => {
  assert.equal(findDuplicate({ titulo: 'Salmo 23', artista: 'Anderson Gustavo' }, CATALOGO), null);
  assert.equal(findDuplicate({ titulo: 'Salmo 68', artista: 'Anderson Gustavo' }, CATALOGO).titulo, 'Salmo 68');
  assert.equal(findDuplicate({ titulo: 'Outra Música 2', artista: 'Anderson Gustavo' }, CATALOGO), null);
});

test('artista diferente não é duplicada; artista desconhecido vale pelo título', () => {
  assert.equal(findDuplicate({ titulo: 'Eu Confio Em Ti', artista: 'Outro Cantor' }, CATALOGO), null);
  assert.ok(findDuplicate({ titulo: 'nao ha outro', artista: '' }, CATALOGO));
});

test('tagsFromFilename separa artista e título', () => {
  assert.deepEqual(tagsFromFilename('01 - Anderson Gustavo - Eu Confio Em Ti 2.mp3'),
    { titulo: 'Eu Confio Em Ti 2', artista: 'Anderson Gustavo' });
  assert.deepEqual(tagsFromFilename('Lugar_Secreto.wav'), { titulo: 'Lugar Secreto', artista: '' });
});

test('parseAudioTags lê ID3v2 (TIT2/TPE1)', () => {
  const frame = (id, text) => {
    const body = [3, ...new TextEncoder().encode(text)];
    return [...id].map((c) => c.charCodeAt(0))
      .concat([0, 0, 0, body.length, 0, 0], body);
  };
  const frames = [...frame('TIT2', 'Eu Confio Em Ti 2'), ...frame('TPE1', 'andersontpj')];
  const size = frames.length;
  const head = new Uint8Array([
    0x49, 0x44, 0x33, 3, 0, 0,
    (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f,
    ...frames,
  ]);
  assert.deepEqual(parseAudioTags(head), { titulo: 'Eu Confio Em Ti 2', artista: 'andersontpj' });
  assert.equal(parseAudioTags(new Uint8Array([1, 2, 3])), null);
});
