import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseMusicCodes,
  findMusicUser,
  isMusicUploadPath,
  isMusicBlobUrl,
  parseMusicItems,
  parseArtista,
  MAX_MUSICAS_POR_ENVIO,
} from '../api/_musicas.js';
import { isAllowedUploadPath } from '../api/_locutores.js';

const CODES = parseMusicCodes(JSON.stringify({
  'felipe-ab12cd34': ' Felipe ',
  'ANDERSON-ZZ99YY88': 'Anderson',
  curto: 'X',
  'SEMNOME-12345678': '',
  'NUMERO-12345678': 3,
}));

const URL_OK = 'https://abc123.public.blob.vercel-storage.com/musicas/aline-barros-ressuscita-me-AbC.mp3';

test('parseMusicCodes normaliza códigos e descarta cadastros ruins', () => {
  assert.deepEqual(CODES, { 'FELIPE-AB12CD34': 'Felipe', 'ANDERSON-ZZ99YY88': 'Anderson' });
  assert.deepEqual(parseMusicCodes('não é json'), {});
  assert.deepEqual(parseMusicCodes(undefined), {});
  assert.deepEqual(parseMusicCodes('["FELIPE-AB12CD34"]'), {});
});

test('findMusicUser acha o nome pelo código, sem ligar pra maiúsculas e espaços', () => {
  assert.equal(findMusicUser(CODES, '  felipe-ab12cd34 '), 'Felipe');
  assert.equal(findMusicUser(CODES, 'ANDERSON-ZZ99YY88'), 'Anderson');
  assert.equal(findMusicUser(CODES, 'FELIPE-AB12CD35'), null);
  assert.equal(findMusicUser(CODES, ''), null);
  assert.equal(findMusicUser(CODES, undefined), null);
});

test('código de música não vale como pasta de programa e vice-versa', () => {
  assert.ok(isMusicUploadPath('musicas/x.mp3'));
  assert.ok(!isMusicUploadPath('programas/x.mp3'));
  assert.ok(!isMusicUploadPath('musicas/../config/x.enc'));
  assert.ok(!isAllowedUploadPath('musicas/x.mp3'));
});

test('isMusicBlobUrl só aceita o Blob na pasta musicas/', () => {
  assert.ok(isMusicBlobUrl(URL_OK));
  assert.ok(!isMusicBlobUrl('https://abc123.public.blob.vercel-storage.com/programas/x.mp3'));
  assert.ok(!isMusicBlobUrl('http://abc123.public.blob.vercel-storage.com/musicas/x.mp3'));
  assert.ok(!isMusicBlobUrl('https://abc123.public.blob.vercel-storage.com.evil.com/musicas/x.mp3'));
  assert.ok(!isMusicBlobUrl('não é url'));
});

test('parseMusicItems valida a lista e limpa os nomes', () => {
  assert.deepEqual(parseMusicItems([{ url: URL_OK, nome: '  Aline Barros - Ressuscita-me.mp3 ' }]), {
    musicas: [{ url: URL_OK, nome: 'Aline Barros - Ressuscita-me.mp3' }],
  });
  assert.equal(parseMusicItems([{ url: URL_OK, nome: 'x'.repeat(500) }]).musicas[0].nome.length, 200);
});

test('parseMusicItems recusa lista vazia, grande demais ou com item ruim', () => {
  assert.ok(parseMusicItems([]).error);
  assert.ok(parseMusicItems(undefined).error);
  const muitas = Array.from({ length: MAX_MUSICAS_POR_ENVIO + 1 }, () => ({ url: URL_OK, nome: 'a.mp3' }));
  assert.ok(parseMusicItems(muitas).error);
  assert.ok(parseMusicItems([{ url: 'https://evil.com/musicas/a.mp3', nome: 'a.mp3' }]).error);
  assert.ok(parseMusicItems([{ url: URL_OK, nome: '  ' }]).error);
  assert.ok(parseMusicItems([null]).error);
});

test('parseArtista exige o nome do artista do lote', () => {
  assert.deepEqual(parseArtista('  Anderson   Gustavo '), { artista: 'Anderson Gustavo' });
  assert.ok(parseArtista('').error);
  assert.ok(parseArtista('   ').error);
  assert.ok(parseArtista(undefined).error);
  assert.ok(parseArtista(3).error);
  assert.ok(parseArtista('x'.repeat(101)).error);
});
