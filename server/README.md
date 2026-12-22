# arkflix-server

Um servidor só no lugar do **Jellyfin** (filmes e séries), do **Navidrome**
(música) e do **RomM** (jogos). Ele fala a API dos três, então os clientes que
já existem continuam funcionando sem mudar nada: Jellyfin no celular/TV,
Symfonium/play:Sub/Feishin na música, Argosy/muOS e o próprio app arkflix nos
jogos.

Escopo: **consumir** o que já está no disco. Você continua mandando mídia pras
pastas (como preferir: rsync, cópia na mão); o servidor escaneia, lista, toca, baixa e
sincroniza saves. O que falta no disco (sinopse, pôster, capa) vem da
internet (veja Metadados). Com `--writable`, o painel de admin do web também
envia arquivo e esconde item (dá pra restaurar; apagar de vez é só admin).

## Convivência com os três atuais

Ele lê as **mesmas pastas, só leitura**, e escreve só na pasta de dados dele
(`--data`). `--writable` (ou `ARKFLIX_SERVER_WRITABLE=1`) libera o envio de
arquivo e o "esconder" (move pra `--hidden`, padrão `<pai dos filmes>/escondidos`):
ligue só depois do phase-out. Dá pra rodar do lado do Jellyfin/Navidrome/RomM até o phase-out,
na porta 8097 (`arkflix server up` instala e sobe; veja `cli/README.md`). No dia da troca, o proxy reverso
apontando pros três serviços passa a apontar só pra cá.

Cada API mora no seu prefixo. Cliente de terceiro só deixa trocar o endereço do
servidor (nunca cabeçalho), então o serviço vai no caminho:

| Rota | API | Endereço a cadastrar no app |
| --- | --- | --- |
| `/music/rest/*`, `/music/auth/login`, `/music/api/*` | Subsonic / OpenSubsonic + API nativa do Navidrome | apps de música (Symfonium, play:Sub, Feishin...): `https://exemplo.com/music` |
| `/cinema/*` | Jellyfin | apps do Jellyfin (celular, TV, desktop): `https://exemplo.com/cinema` |
| `/games/api/*`, `/games/assets/romm/*` | RomM | apps de jogos (Argosy, muOS...) e o app arkflix: `https://exemplo.com/games` |
| `/api/v1/*` | API própria: token de API, status, métricas, busca, usuários, log de plays, envio, escondidos, listas, canais do YouTube | OpenAPI em `/api/v1/openapi.json`, Swagger em `/api/v1/docs` ([notas](internal/api/admin/API.md)) |
| `/app/*` | o web do arkflix (só com `--web-dir`; qualquer rota cai no `index.html`) | navegador |
| `/health` | saúde, sem login | |

**App que não aceita caminho no endereço?** Dê um domínio ao serviço:
`--music-host musica.exemplo.com`, `--cinema-host filmes.exemplo.com`,
`--games-host jogos.exemplo.com` (`ARKFLIX_SERVER_MUSIC_HOST`, `..._CINEMA_HOST`,
`..._GAMES_HOST`). Nesse domínio o serviço atende na raiz, como o original
(`https://musica.exemplo.com/rest/ping`). O proxy reverso só precisa mandar o
domínio pra porta do servidor, mantendo o cabeçalho `Host`. No app arkflix
(web e desktop) basta o endereço do servidor: os prefixos entram sozinhos.

`--web-dir` (`ARKFLIX_SERVER_WEB_DIR`) aponta pro build do `web/` feito com
`ARKFLIX_WEB_BASE=/app/`; a imagem Docker da raiz já vem com ele. O web também
pode morar em outro endereço: libere a origem dele nas três APIs com
`--cors-origin https://app.exemplo.com` (repetível, ou
`ARKFLIX_SERVER_CORS_ORIGINS=a,b`; `*` libera todas). Sem `--cors-origin`,
cada API mantém o que já fazia (Jellyfin e `/api/v1` liberam tudo, Subsonic
e RomM nada); com ele, só as origens listadas recebem CORS, nas três. A
janela do app desktop (`wails://wails`, ou `http://wails.localhost` no
Windows) é sempre liberada: é o mesmo web, aberto pelo app.

## Pastas (as mesmas de hoje)

```
--movies /midia/Movies    Nome (Ano)/Nome (Ano).mkv, poster.jpg, .srt ao lado
--shows  /midia/Shows     Série/Season 01/Série - S01E02 - Título.mkv
--music  /midia/musicas   tags (ID3/Vorbis); sem tag, "Artista - Título"
--games  /midia/jogos     roms/<console>/... e bios/<console>/... (layout do RomM)
```

O scan roda ao subir e de hora em hora; só relê arquivo que mudou
(tamanho/mtime). Os clientes também disparam scan (`startScan`, tarefas do RomM).

## Metadados

Depois de cada scan, em segundo plano, o servidor completa pela internet o
que o disco não trouxe. Só item com dado faltando; o que achou não é buscado
de novo (revisto no mês se ainda faltar algo) e o que falhou só é tentado no
outro dia. O painel de admin força um item (`Refresh`).

| Provedor | Itens | O que preenche |
| --- | --- | --- |
| TMDB (precisa de `--tmdb-key`) | filmes, séries, temporadas, episódios | sinopse (cai pro inglês se vazia), gêneros no idioma, estreia/ano, pôster, fundo, logo, still e nome do episódio sem título |
| libretro thumbnails | ROMs | capa (`Named_Boxarts`) e fundo (`Named_Snaps`/`Named_Titles`) pelo nome No-Intro/Redump; se o nome do arquivo não casa, o MD5 da ROM acha o nome oficial no Hasheous (sem chave) |
| MusicBrainz + Cover Art Archive | álbuns sem capa | capa da frente |

- `--metadata=false` (`ARKFLIX_SERVER_METADATA=0`) desliga toda busca na internet.
- `--tmdb-key` aceita a chave v3 ou o token v4 (Bearer). Sem chave, filmes e
  séries ficam só com o disco; jogos e música continuam.
- `--language` (padrão `pt-BR`) é o idioma de sinopses, gêneros e logos.
- **O disco ganha sempre**: `.nfo`, imagem ao lado e tag nunca são trocados.
  O que veio da internet fica anotado em `extra.meta` do item (fonte, data,
  campos) e sobrevive aos rescans; se o disco passar a ter o campo, ele ganha.
- Imagens baixadas vão pra `<data>/metadata/<id do item>/` (`poster`,
  `backdrop`, `logo`, `still`; `.jpg` ou `.png`); item que sai do acervo
  leva a pasta junto. Ids e extras: `tmdb_id`, `imdb_id`, `rating`,
  `tagline`, `mbid` no `extra` do item.

## Canais do YouTube

Opcional (`internal/youtube`): cada usuário conecta a conta dele e vê os vídeos
novos dos canais em que está inscrito, na ordem em que saíram, e as playlists.
Nada é baixado: o vídeo toca no player do YouTube.

1. No [Google Cloud](https://console.cloud.google.com/), ative a YouTube Data API
   v3 e crie um cliente OAuth do tipo "Aplicativo da Web", com o endereço de
   volta `https://media.example.com/api/v1/youtube/callback`.
2. No servidor: `ARKFLIX_SERVER_YOUTUBE_CLIENT_ID`, `_CLIENT_SECRET` e
   `ARKFLIX_SERVER_YOUTUBE_REDIRECT` (o mesmo endereço). Sem id e segredo, fica desligado.
3. Conecte em Vídeos > Conta, no web, ou com `arkflix youtube connect`.

- Busca a cada 3 horas: inscrições e playlists pela API; vídeos pelo RSS de cada
  canal (sem cota); duração pela API só do que é novo.
- Guarda 30 dias, ou os últimos 15 de cada canal. Short só aparece filtrando o canal.
- O login fica cifrado com a chave do servidor. Com o app do Google em modo de
  teste, ele vence em 7 dias: publique o app.
- Salvar e tirar de playlist mudam a conta de verdade.

## Login

Um usuário vale pras três APIs. A senha fica em bcrypt e também cifrada
(AES-GCM, chave em `<data>/secret.key`), porque o token do Subsonic é
`md5(senha+sal)` e só confere com a senha em mãos, como no Navidrome.

Força bruta: 10 senhas erradas no mesmo usuário, ou 50 no total, e o endereço
fica 15 minutos sem conseguir entrar, em todas as APIs. Quem já tem token segue.

O endereço é o da conexão. O `X-Forwarded-For` só vale quando ela vem de um
proxy confiável, `--trusted-proxy` (endereço ou rede, repetível, ou
`ARKFLIX_SERVER_TRUSTED_PROXIES=a,b`; padrão: `127.0.0.1` e `::1`, um proxy
no próprio host). Dele vale o endereço mais à direita que não é proxy: o
que o proxy viu, não o que o cliente escreveu. O `infra/compose.yml` já
confia na rede do compose (o servidor não publica porta, só o Caddy chega
nele). Sem proxy na frente, na LAN, deixe o padrão: um vizinho não escolhe o
próprio endereço.

```sh
make server
build/arkflix-server --data /tmp/ark user add stanley --admin   # senha pela entrada
build/arkflix-server --data /tmp/ark token stanley agente       # token de API, sem senha
build/arkflix-server --data /tmp/ark --movies ... --music ... --games ...
```

Na 1ª subida em contêiner: `ARKFLIX_SERVER_ADMIN_USER`/`_PASSWORD` criam o admin.
Toda flag tem um `ARKFLIX_SERVER_*` equivalente (`--addr` → `ARKFLIX_SERVER_ADDR`).

Estado compartilhado: estrela no Subsonic = favorito no Jellyfin; onde parou e
"assistido/ouvido" valem pra todos os clientes. Listas (`internal/lists`)
guardam qualquer tipo de item e aparecem em todo cliente: Playlist no
Jellyfin, coleção no RomM (só as ROMs), playlist no Subsonic (só as faixas).

## O que cada API cobre

- **Jellyfin** (10.10.x): login por aparelho, bibliotecas, itens com filtros,
  continuar/próximo/recentes, temporadas e episódios, imagens (com quadro do
  vídeo quando não há pôster), PlaybackInfo pelo perfil do aparelho (direto ou
  HLS h264/aac pelo ffmpeg), legendas externas e embutidas em VTT, progresso,
  favorito/assistido, música (Finamp), websocket de keepalive.
- **Subsonic/OpenSubsonic** (1.16.1): três jeitos de login (senha, token,
  apiKey), XML/JSON/JSONP, navegação por pasta e por ID3, listas, busca
  (vazia = tudo, pra sincronizar), stream com transcodificação, capa, letras
  (`.lrc`), estrela/nota/scrobble, playlists, fila e marcadores.
- **RomM** (anuncia 5.4.1): OAuth2 (senha/refresh), Basic, client tokens
  `rmm_`, consoles, ROMs com filtros, download (multidisco vira zip com `.m3u`),
  BIOS, capas, saves/states/screenshots por usuário em
  `<data>/romm/...`, props do jogo, coleções (= listas).
- **arkflix** (`/api/v1`): token de API (`ark_`, o da CLI), info, status
  (bibliotecas, scan, metadados, sessões), métricas, busca e detalhe do acervo,
  usuários, log de plays por usuário, envio de arquivo, esconder (com listar, restaurar e apagar de vez),
  listas, capas. Aceita também o token do Jellyfin ou do RomM.

Fora: HLS de áudio, cliente web embutido do Jellyfin, coleções virtuais e
inteligentes do RomM, podcasts/rádio/compartilhamento do Subsonic, controle
remoto pelo websocket.

## Migração

`arkflix-server import` traz, uma vez, o que está nos três servidores de hoje.
Só lê os bancos de origem (SQLite em `mode=ro`, MariaDB numa transação
`READ ONLY`) e pode rodar quantas vezes quiser: não duplica nada, só junta.
Os itens casam pelo **caminho do arquivo**, então o acervo precisa estar
escaneado antes, e cada fonte vê a mídia num caminho diferente: `--map
ANTIGO=NOVO` (repete) troca o prefixo. `--dry-run` mostra o que mudaria; o
resumo lista os primeiros caminhos sem par (`--show N`) pra acertar o `--map`.

| Fonte | Traz | Fica de fora |
| --- | --- | --- |
| Navidrome (`navidrome.db`) | usuários com a senha de verdade (decifrada com `--key`), estrelas, vezes, nota e última vez de faixas/álbuns/artistas, fila, marcadores, playlists | playlists inteligentes, rádio, compartilhamentos, scrobbles |
| Jellyfin (`jellyfin.db`, 10.11+) | usuários (admin; desativado fica de fora), assistido, vezes, onde parou, última vez, favorito | preferências de exibição, aparelhos, coleções e playlists |
| RomM (MariaDB + `/romm/assets`) | usuários, saves/states/screenshots (copiados pra `<data>/romm/`), props do jogo (status, nota, backlog...), última vez, coleções | coleções inteligentes/virtuais, notas, memory cards, conquistas |

Senhas: o Navidrome guarda a senha cifrada, então o usuário já nasce com
ela e o token do Subsonic funciona na hora. O RomM guarda bcrypt e o
Jellyfin PBKDF2-SHA512: o hash é importado e o usuário entra com a senha
antiga; no **primeiro login** (Jellyfin, RomM ou Subsonic com `p=`) ela é
regravada e só a partir daí o token do Subsonic (`t=`/`s=`) funciona. Mesmo
nome em várias fontes vira um usuário só (sem diferenciar maiúsculas); quem
já tem senha fica com ela, a não ser com `--passwords=overwrite`. Por isso o
Navidrome vai primeiro. Usuário sem senha na fonte (OIDC no RomM, sem senha
no Jellyfin) precisa de `user passwd`.

Playlists do Navidrome e coleções do RomM viram listas do dono (as mesmas
do painel do app, das playlists do Jellyfin/Subsonic e das coleções do
RomM). Rodar de novo junta pelo nome e só acrescenta o que faltar.

Num servidor com Docker Compose (o serviço `arkflix-server` monta o diretório
de dados em `/data` e a mídia em `/media`; os outros serviços já existentes
seguem rodando):

```sh
ark() { docker compose run --rm "$@"; }

# 0. acervo escaneado (o import casa os itens pelo caminho)
ark arkflix-server scan

# 1. cópia dos bancos SQLite com o serviço parado (o WAL vai pro .db)
docker stop navidrome jellyfin
mkdir -p ./dados/import
cp /caminho/navidrome.db /caminho/jellyfin.db ./dados/import/
docker start navidrome jellyfin

# 2. Navidrome primeiro (senha de verdade). /music dele = /media/musicas aqui.
#    --key: o ND_PASSWORDENCRYPTIONKEY do Navidrome, se tiver; sem ele, omita.
ark arkflix-server import navidrome --db /data/import/navidrome.db \
  --map /music=/media/musicas --dry-run
ark arkflix-server import navidrome --db /data/import/navidrome.db \
  --map /music=/media/musicas

# 3. Jellyfin: ele vê a mídia em /media, igual o contêiner do arkflix
ark arkflix-server import jellyfin --db /data/import/jellyfin.db --dry-run
ark arkflix-server import jellyfin --db /data/import/jellyfin.db
# (opcional) traz também pôsteres, fundos e logos já baixados do Jellyfin: monte a
# pasta config/metadata dele e passe `--metadata /jf-metadata` (só preenche o que falta)

# 4. RomM: credenciais do seu .env do RomM, saves da pasta de assets dele
ark -v /caminho/romm/assets:/romm-assets:ro arkflix-server import romm \
  --dsn "USUARIO:SENHA@tcp(romm-db:3306)/romm" \
  --assets /romm-assets --map /romm/library=/media/jogos --dry-run
# (repete sem --dry-run)
# (opcional) capas do RomM: monte a pasta resources e passe `--resources /romm-resources`

# 5. limpeza
rm -r ./dados/import
```

O `romm-db` precisa estar na mesma rede do contêiner (mesmo compose); se não
estiver, `--network <rede do romm-db>` no `docker compose run`. Rodando o
binário direto no host, os caminhos do arkflix são os do host:
`--map /media=/CAMINHO/midia` no Jellyfin, `--map /music=/CAMINHO/midia/musicas`
no Navidrome, `--map /romm/library=/CAMINHO/midia/jogos` e `--assets` com a
pasta de assets do RomM.

## Desenvolvimento

```sh
make check-server   # gofmt, vet, testes com race + clientes do app contra o binário
```

Os testes usam `internal/testkit`: pastas com mídia pequena de verdade
(`testdata/`), banco em memória e o acervo de referência (`Seed`), que é o
contrato do scanner. Os repositórios do Jellyfin, Navidrome e RomM são
GPL/AGPL: serviram só de referência de comportamento, nenhum código foi copiado.
