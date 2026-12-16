# arkflix: instruções pra agentes

Leia o [README](README.md) antes (o detalhe mora em `desktop/README.md` e
`server/README.md`; o da raiz fica curto, sem textão).

## Rumo do produto

Um servidor (`server/`) substitui Jellyfin, Navidrome e RomM: núcleo único +
as três APIs compatíveis + a API própria. Os apps (web em `web/`, desktop em
`desktop/`) falam com os três serviços antigos ou com o arkflix-server; o alvo
é falarem só com o arkflix-server. Projeto pessoal e de portfólio: README e
código apresentáveis. Mudou o estado de uma peça? Atualize a tabela do README.

## Sem infra neste repo (público)

O repo é público e agnóstico: nunca escreva IP, domínio real, hostname, chave,
token, `.env` real, caminho de servidor, nome de projeto de hospedagem ou nome
de outros projetos do dono. Exemplos usam `exemplo.com`/`localhost`. Antes de
cada push: `make check-infra` (`bin/sem-infra.sh`; só placeholder genérico passa). Cada pessoa sobe o seu servidor; o deploy do
dono mora em outro repo.

## Emuladores

- Os emuladores não são código deste repo: são os Flatpaks do Flathub
  (RetroArch, PPSSPP, PCSX2) e os cores vêm do buildbot do libretro
  (`make emulators`). Não volte a compilar emulador aqui.
- Build em `build/`, fora do git.
- Não mexa nas pastas dos Flatpaks (`~/.var/app/...`) nem no `~/ES-DE`: são os
  saves e a config reais do dono (o app só lê o `~/ES-DE`). Exceções: o
  `make emulators` e o `internal/emuinstall` (botão "Instalar emuladores")
  instalam emuladores e cores na pasta de cores do RetroArch (no `--fixture`,
  só nas pastas de teste), e o
  `internal/emucfg` ajusta só os atalhos de menu/saída do PPSSPP e do PCSX2
  (com backup). No RetroArch, nada vai no arquivo dele: tudo por `--appendconfig`,
  com `config_save_on_exit = "false"` (senão ele grava o acrescentado por cima).
- `make deps` usa sudo: peça pro dono rodar (`! make deps`).

## Desktop (desktop/)

- Um binário Go: a janela (Wails) abre o build do `web/` embutido
  (`desktop/webui`, `make desktop-web`) e o núcleo (`desktop/internal`) cuida
  do que é deste PC. Não há interface própria: tela nova do desktop é React no
  `web/` (aba "Este PC" de Games), aparecendo só dentro do app via
  `web/src/lib/desktop.ts` (`useDesktop`, `desktopCall`).
- Métodos exportados de `core.Service` são a API (`POST /api/call/<Método>`,
  com `X-Arkflix: 1`): não exporte método que não deva ser chamado pelo web.
  Eventos: `arkflix:event` (runtime do Wails) na janela, `/api/events` no `--web`.
- Fonte de jogos, metadados e saves entram por interface (`GameSource`,
  `MetaProvider`, `SaveStore`). O servidor RomM fica em `internal/romm` (cliente)
  e `internal/core/remote.go`; não acople nada remoto nos pacotes locais. O jogo
  do web vira o do PC por `LocalGame(romID, platform_fs_slug, fs_name)`.
- Nunca guarde senha: o login do web liga a conta de jogos ao app
  (`ConnectRemote`), que troca por um token de dispositivo. Teste com o RomM
  falso (`fixture.FakeRomM`, em `/fake-romm` no `--fixture --test`; aceita
  Range e fica lento com `ARKFLIX_FAKE_ROMM_SLOW=<ms>`). Fila de downloads em
  `internal/core/downloads.go`.
- Cinema, Music, Chromecast e perfis ainda têm código Go no núcleo
  (`watch.go`, `music.go`, `cast.go`, `internal/jellyfin`, `internal/subsonic`),
  sem tela: no app, Cinema e Music são o web puro. Os clientes `jellyfin` e
  `subsonic` ainda servem ao teste de compatibilidade com o servidor
  (`internal/compat`).
- Mudou o app? `make check-desktop` (Go com race, ponta a ponta do web dentro
  do app em `web/e2e` com axe, janela). Tela nova ou mudada = teste em
  `web/e2e` + `axe(page, ...)` nela.
- Dependência nova (Go ou npm): versão exata, publicada há pelo menos duas semanas.

## Web (web/)

- React 19 + Vite + Tailwind 4 + Vitest. Apps `music/`, `games/`, `cinema/` são
  clientes diretos de Navidrome/Subsonic, RomM e Jellyfin (e do arkflix-server).
- Entrada única na home (`pages/HomePage.tsx`, `lib/accounts.ts`): tipo Arkflix
  (uma conta, três logins), Jellyfin, Navidrome ou RomM, cada um com o auth
  nativo. A senha só vai no login; guardamos tokens (Subsonic: `md5(senha+sal)`
  em `lib/md5.ts`). A home lê o último release (`lib/release.ts`) pro download.
- Visual: tokens em `src/styles/theme.css`, noemi-ui copiado em
  `src/styles/noemi-ui/` (camada `base`; o web não depende de outro repo).
- `ARKFLIX_WEB_BASE` (`/` ou `/app/`) define o caminho base. Mudou o web?
  `make web-check`. Dependência nova: versão exata, publicada há 2+ semanas.

## Servidor (server/)

- `arkflix-server` substitui Jellyfin, Navidrome e RomM falando a API dos três
  (leia `server/README.md`). Só lê as pastas de mídia; escreve só em `--data`.
- Núcleo em `internal/{store,auth,library,media}`; cada API no seu pacote
  (`internal/api/{jellyfin,subsonic,romm}`), com tabelas próprias via
  `store.Register`. Nunca copie código do Jellyfin/Navidrome/RomM (GPL/AGPL).
- Mudou o servidor? `make check-server` (inclui os clientes do app contra o
  binário). Commits de `server/` não entram no changelog do app.

## Visual

O desktop não tem visual próprio: é o do web (tokens em
`web/src/styles/theme.css`, noemi-ui em `web/src/styles/noemi-ui/`).
Acessibilidade é requisito: contraste AA, nome acessível contendo o texto
visível, foco sempre visível, tudo navegável por teclado.

## Git: commit + push sempre

Toda iteração que mudar arquivo termina com commit e push **direto no
`master`**. Sem perguntar, sem branch, sem PR (decisão do dono, 10/12/2026).
Trabalho em etapas também vai pro `master`. Só a etapa que deixa a mudança
pronta leva `feat`/`fix`/`perf`, que define a versão da próxima release. As
etapas antes dela usam `refactor`, `test` ou `chore`.

- Antes de responder: `git status`, `git add` só do que você mudou, commit,
  `git push` no `master`. Nada de `git add -A` às cegas.
- Conventional Commits em português, imperativo, 72 colunas por linha, sem emoji,
  sem Co-Authored-By. Um commit por mudança lógica.
- Push falhou? Diga ao dono. Nunca `--force`.
- Release é **manual** (Actions > release > Run workflow; versão vazia =
  automática pelo tipo do commit). Só commits que tocam `desktop/` ou `web/`
  entram. Escolha o tipo certo: `feat` = minor, `fix`/`perf` = patch.
- `make release-binaries` publica binários no GitHub: só quando o dono pedir.
