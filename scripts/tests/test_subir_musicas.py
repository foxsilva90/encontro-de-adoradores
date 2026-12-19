import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest  # noqa: E402

import subir_musicas as sm  # noqa: E402

URL = "https://abc123.public.blob.vercel-storage.com/musicas/aline-barros-AbC.mp3"


def test_parse_items_aceita_lista_valida_e_limpa_nome():
    raw = json.dumps([{"url": URL, "nome": "  Aline Barros - Ressuscita-me.mp3 "}])
    assert sm.parse_items(raw) == [{"url": URL, "nome": "Aline Barros - Ressuscita-me.mp3", "artista": ""}]


@pytest.mark.parametrize("raw", [
    "", "não é json", "{}", "[]", json.dumps([1]),
    json.dumps([{"url": URL, "nome": " "}]),
    json.dumps([{"url": "https://evil.com/musicas/a.mp3", "nome": "a.mp3"}]),
    json.dumps([{"url": "https://abc.public.blob.vercel-storage.com/programas/a.mp3", "nome": "a.mp3"}]),
    json.dumps([{"url": URL, "nome": "a.mp3"}] * (sm.MAX_MUSICAS + 1)),
])
def test_parse_items_recusa_entrada_ruim(raw):
    with pytest.raises(ValueError):
        sm.parse_items(raw)


@pytest.mark.parametrize("nome,esperado", [
    ("Aline Barros - Ressuscita-me.mp3", ("Ressuscita-me", "Aline Barros")),
    ("01 - Fernandinho - Uma Nova História.mp3", ("Uma Nova História", "Fernandinho")),
    ("03. Gabriela Rocha - Lugar Secreto.m4a", ("Lugar Secreto", "Gabriela Rocha")),
    ("Lugar_Secreto.wav", ("Lugar Secreto", "")),
    ("Isaias Saad - Bondade de Deus - Ao Vivo.mp3", ("Bondade de Deus - Ao Vivo", "Isaias Saad")),
])
def test_tags_from_filename(nome, esperado):
    assert sm.tags_from_filename(nome) == esperado


def test_choose_tags_prefere_tag_do_arquivo_e_completa_com_o_nome():
    assert sm.choose_tags({"title": "Raridade", "artist": "Anderson Freire"}, "x.mp3") == ("Raridade", "Anderson Freire")
    assert sm.choose_tags({"title": "Raridade"}, "Anderson Freire - qualquer.mp3") == ("Raridade", "Anderson Freire")
    assert sm.choose_tags({"title": "  "}, "Anderson Freire - Raridade.mp3") == ("Raridade", "Anderson Freire")


def test_target_filename_e_estavel_e_sem_acento():
    assert sm.target_filename("Uma Nova História", "Fernandinho") == "fernandinho-uma-nova-historia.mp3"
    assert sm.target_filename("Lugar Secreto", "") == "lugar-secreto.mp3"
    assert len(sm.target_filename("x" * 300, "y")) <= sm.MAX_SLUG + 4


def test_lower_keys_aceita_tags_maiusculas():
    assert sm.lower_keys({"TITLE": "A", "Artist": "B"}) == {"title": "A", "artist": "B"}
    assert sm.lower_keys(None) == {}


def test_link_to_playlist_soma_playlist_sem_tirar_as_outras(monkeypatch):
    calls = []
    monkeypatch.setattr(sm.pp, "api_request", lambda *a, **kw: calls.append((a, kw)))
    sm.link_to_playlist("b", "k", 1, {"id": 9, "playlists": [{"id": 5}]}, 2, ("T", "A"))
    sm.link_to_playlist("b", "k", 1, {"id": 9, "playlists": [{"id": 2}]}, 2)
    assert calls[0][1]["json"] == {"playlists": [5, 2], "title": "T", "artist": "A"}
    assert calls[1][1]["json"] == {"playlists": [2]}


def test_choose_tags_artista_do_lote_sobrescreve_o_do_arquivo():
    tags = {"title": "Eu Confio Em Ti", "artist": "andersontpj"}
    assert sm.choose_tags(tags, "x.mp3", "Anderson Gustavo") == ("Eu Confio Em Ti", "Anderson Gustavo")
    assert sm.choose_tags(tags, "x.mp3") == ("Eu Confio Em Ti", "andersontpj")


def test_numeral_final_conta_como_mesma_musica():
    assert sm.is_same_song("Eu Confio Em Ti 2", "Anderson Gustavo", "Eu Confio Em Ti", "Anderson Gustavo")
    assert sm.is_same_song("Eu Confio Em Ti - 02", "Anderson Gustavo", "EU CONFIO EM TI", "anderson gustavo")
    assert sm.is_same_song("Eu Confio Em Ti (2)", "Anderson Gustavo", "Eu Confio Em Ti 3", "Anderson Gustavo")
    assert sm.is_same_song("Não Há Outro", "", "Nao Ha Outro", "Anderson Gustavo")


def test_numeral_do_titulo_nao_gera_duplicada_falsa():
    assert not sm.is_same_song("Salmo 23", "Anderson Gustavo", "Salmo 68", "Anderson Gustavo")
    assert not sm.is_same_song("Outra Música 2", "Anderson Gustavo", "Eu Confio Em Ti", "Anderson Gustavo")
    assert not sm.is_same_song("Eu Confio Em Ti 2", "Outro Cantor", "Eu Confio Em Ti", "Anderson Gustavo")


def test_find_existing_acha_pelo_titulo_e_artista():
    files = [{"path": "musicas/louvores/x.mp3", "title": "Eu Confio Em Ti", "artist": "Anderson Gustavo"}]
    assert sm.find_existing("Eu Confio Em Ti 2", "Anderson Gustavo", files)["path"].endswith("x.mp3")
    assert sm.find_existing("Nova Música", "Anderson Gustavo", files) is None
