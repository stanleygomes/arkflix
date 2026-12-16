# arkflix: app desktop

[![release](https://img.shields.io/github/v/release/stanleygomes/arkflix?sort=semver)](https://github.com/stanleygomes/arkflix/releases)
[![workflow](https://github.com/stanleygomes/arkflix/actions/workflows/release.yml/badge.svg)](https://github.com/stanleygomes/arkflix/actions/workflows/release.yml)

![Games no app desktop: jogo em destaque e a fileira da biblioteca com capas](../docs/img/desktop.webp)

App desktop com três seções, **Games**, **Cinema** e **Music**, para Linux,
Windows e macOS (Go + Wails). A janela abre o [app web](../web/) e o núcleo em
Go cuida do que é deste PC: emuladores, downloads e saves. O caminho principal é o [arkflix-server](../server/README.md): o
endereço dele serve as três seções. Também funciona com os servidores
[RomM](https://romm.app) (Games), [Jellyfin](https://jellyfin.org) (Cinema, com
player embutido) e [Navidrome](https://www.navidrome.org) ou outro Subsonic
(Music). Os jogos abrem no [RetroArch](https://www.retroarch.com) com oito
cores, no [PPSSPP](https://www.ppsspp.org) e no [PCSX2](https://pcsx2.net): no
Linux, os do [Flathub](https://flathub.org); no Windows e no macOS, os dos
instaladores oficiais. Este repositório é só o app; os emuladores vêm prontos.

## Sumário

- [Recursos](#recursos)
- [Compatibilidade](#compatibilidade)
- [Requisitos](#requisitos)
- [Instalação](#instalação)
- [Uso](#uso)
- [O app](#o-app)
- [Compilação](#compilação)
- [Emuladores](#emuladores)
- [Testes](#testes)
- [Versionamento e releases](#versionamento-e-releases)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Solução de problemas](#solução-de-problemas)
- [Contribuindo](#contribuindo)
- [Licença](#licença)

## Recursos

- A janela é o [app web](../web/) do arkflix (Games, Cinema e Music), com a
  moldura do sistema; o mesmo código que roda no navegador.
- Em Games, dentro do app: "Jogar no PC" abre o jogo no emulador local e
  "Baixar pro PC" traz o jogo do servidor, com o progresso no próprio botão.
- Aba "Este PC" em Games: instala e atualiza RetroArch, PPSSPP, PCSX2 e os
  cores do RetroArch, nos três sistemas.
- Saves do RetroArch sincronizados com o servidor: antes de jogar desce o mais
  novo, ao fechar sobe o que mudou.
- Emuladores do Flathub no Linux: mesma configuração, saves e BIOS de quem já
  usa os Flatpaks.
- Atualização automática do app pela última release.
- Testes automatizados (Go, ponta a ponta do web no app com axe e a janela de
  verdade).
- Instalação em um comando.

## Compatibilidade

| | Linux | Windows | macOS |
| --- | --- | --- | --- |
| Versões | Ubuntu 26.04 ou Debian equivalente | 10 e 11, 64 bits | 11 ou mais novo |
| Processador | x86_64 | x86_64 | Intel e Apple Silicon (universal) |
| Instalação | `install.sh` (um comando) ou `.tar.gz` | instalador `.exe` ou `.zip` portátil | `.dmg` |
| Janela | WebKitGTK | WebView2 (já vem no Windows 10/11) | WebKit do sistema |
| Controle | lido direto do kernel (evdev) | Gamepad API do WebView2 | Gamepad API do WebKit |
| Emuladores | Flatpaks (`make emulators` instala) | instaladores oficiais | instaladores oficiais |
| Cores do RetroArch | baixados pelo `make emulators` | pelo RetroArch (Online Updater) | pelo RetroArch (Online Updater) |
| Biblioteca, perfis, modo infantil, RomM, estatísticas | sim | sim | sim |
| Saves com miniatura e sincronização com o RomM | sim | sim | sim |
| Atalhos iguais nos emuladores (Esc / F10) | sim | sim | sim |
| Scripts de evento | executáveis (`.sh`...) | `.bat`, `.cmd`, `.ps1`, `.exe` | executáveis |
| Testado em máquina real | sim | ainda não | ainda não |

No Windows e no macOS o app é compilado e passa nos testes automatizados a cada
release, mas ainda não foi testado com controle e jogo de verdade nesses
sistemas. O macOS avisa que o app é de "desenvolvedor não identificado" (não é
assinado pela Apple): na primeira vez, clique com o botão direito no app e
escolha **Abrir**.

## Requisitos (Linux)

| Item | Detalhe |
| --- | --- |
| Sistema | Ubuntu 26.04 ou Debian equivalente, x86_64 |
| Disco | cerca de 15 MB para o app; os Flatpaks dos emuladores, cerca de 1,5 GB |
| Ferramentas | `git`, `make`, `curl` e `python3` (o instalador cuida do resto) |
| Para compilar o app | Go 1.26 ou mais recente e Node.js 20 ou mais recente |
| Permissão | `sudo` para instalar os pacotes do apt |
| Opcional | BIOS do PlayStation e do PlayStation 2, que não são distribuídas aqui |

## Instalação

Os instaladores de cada sistema ficam na
[página de releases](https://github.com/stanleygomes/arkflix/releases/latest).
Links diretos, sempre da última versão:

| Sistema | Download |
| --- | --- |
| Windows (instalador) | [arkflix-windows-x86_64-setup.exe](https://github.com/stanleygomes/arkflix/releases/latest/download/arkflix-windows-x86_64-setup.exe) |
| Windows (portátil) | [arkflix-windows-x86_64.zip](https://github.com/stanleygomes/arkflix/releases/latest/download/arkflix-windows-x86_64.zip) |
| macOS | [arkflix-macos-universal.dmg](https://github.com/stanleygomes/arkflix/releases/latest/download/arkflix-macos-universal.dmg) |
| Linux | [arkflix-linux-x86_64.tar.gz](https://github.com/stanleygomes/arkflix/releases/latest/download/arkflix-linux-x86_64.tar.gz) |

**Windows.** Baixe `arkflix-<versão>-windows-x86_64-setup.exe` e rode (não
pede administrador; instala em `%LOCALAPPDATA%\Programs\arkflix`, com
atalho no Menu Iniciar). Instale também o
[RetroArch](https://www.retroarch.com/?page=platforms) (no lugar padrão,
`C:\RetroArch-Win64`), o [PPSSPP](https://www.ppsspp.org/download/) e o
[PCSX2](https://pcsx2.net/downloads/), e baixe os cores pelo RetroArch (menu
Online Updater › Core Downloader: Snes9x, Genesis Plus GX, Mesen, Gambatte,
Mupen64Plus-Next, Beetle PSX, FinalBurn Neo e melonDS DS). Emulador instalado em
outro lugar: informe o caminho em Configurações › Biblioteca › Emuladores e saves.

**macOS.** Baixe `arkflix-<versão>-macos-universal.dmg`, arraste o app para
Aplicativos e, na primeira vez, abra com o botão direito › Abrir. Instale o
RetroArch, o PPSSPP e o PCSX2 em Aplicativos e baixe os cores pelo RetroArch,
como no Windows.

**Linux.** Um comando instala tudo, emuladores incluídos:

```bash
curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh | bash
```

O instalador:

1. instala as dependências pelo apt (incluindo o Flatpak);
2. clona o repositório em `~/.local/share/arkflix` ou o atualiza, se já
   existir;
3. instala o RetroArch, o PPSSPP e o PCSX2 do Flathub (no usuário) e baixa os
   oito cores do RetroArch (`make emulators`);
4. baixa o app do release mais recente que o tenha e confere o SHA-256; se
   nenhum release tiver o app, compila (cerca de um minuto);
5. cria o comando `arkflix` em `~/.local/bin`.

Executar o instalador de novo atualiza a instalação. As opções são variáveis de
ambiente, passadas antes do `bash`:

| Variável | Efeito |
| --- | --- |
| `ARKFLIX_DIR` | pasta da instalação (padrão: `~/.local/share/arkflix`) |
| `ARKFLIX_BUILD=1` | compila o app mesmo que exista release com binários |
| `ARKFLIX_NO_DEPS=1` | não instala pacotes do apt |

```bash
curl -fsSL https://raw.githubusercontent.com/stanleygomes/arkflix/master/install.sh \
  | ARKFLIX_DIR=~/emulacao bash
```

## Uso

```bash
arkflix             # após a instalação
make run            # dentro do repositório
```

O app abre numa janela maximizada; F11 alterna a tela cheia e `--fullscreen`
(ou `make run ARGS=--fullscreen`) já abre assim. A primeira tela é o login do
web: Arkflix (um login só abre Games, Cinema e Music do
[arkflix-server](../server/README.md)), Jellyfin, Navidrome ou RomM.

Ao entrar com uma conta de jogos, o login também liga essa conta ao app: ele
cria um token próprio no servidor ("arkflix (<computador>)") e guarda só ele,
em `~/.config/arkflix/romm.json` (permissão 600). A senha não fica em lugar
nenhum. Com isso o app sabe quais jogos do servidor já estão no PC, baixa os
outros pra `~/Games/roms/<console>/` (confere o espaço antes) e sincroniza os
saves do RetroArch. Saves de PSP e PS2 não sincronizam. Sem internet, os jogos
baixados abrem normalmente. HTTP sem TLS só é aceito pra servidor nesta
máquina.

## O app

Um binário Go com duas partes:

- **A janela** ([Wails](https://wails.io): WebKitGTK no Linux, WebView2 no
  Windows, WebKit no macOS) abre o build do `web/` embutido no binário.
- **O núcleo** (`internal/core`) cuida do que é deste PC: biblioteca em
  `~/Games/roms`, emuladores, downloads, saves e a ligação com o servidor de
  jogos.

O web descobre que está dentro do app por `GET /api/info` e só então mostra o
que é local (o botão "Jogar no PC" e a aba "Este PC"). No navegador comum, ou
servido pelo arkflix-server em `/app/`, nada disso aparece.

**Dentro do jogo**, igual em todos os emuladores: Esc ou Select + botão de cima
abre o menu do emulador (pausa, salvar, carregar); F10 ou Select + Start sai e
volta pro app. Fora do PSP e do PS2, Select + R salva e Select + L carrega. No
PPSSPP e no PCSX2 do Flatpak, o app ajusta só esses atalhos e a saída e guarda
o arquivo original como `<arquivo>.arkflix-backup`. Num jogo aberto pelo app,
o RetroArch não grava a config ao sair: um ajuste feito no menu dele nessa hora
vale só pra sessão.

**Scripts de evento.** Executáveis em
`~/.config/arkflix/scripts/game-start/` e `.../game-end/` rodam em segundo
plano ao abrir e ao fechar um jogo, em ordem alfabética, recebendo o caminho da
ROM, o nome e o console (ao fechar, também os segundos jogados). Saída em
`~/.config/arkflix/logs/scripts.log`. Exemplo: backup dos saves ao fechar o
jogo.

```sh
#!/bin/sh
# ~/.config/arkflix/scripts/game-end/backup.sh
rsync -a --update ~/.var/app/org.libretro.RetroArch/config/retroarch/saves/ /mnt/backup/saves/
```

**Dados.** Configurações e tempo de jogo ficam em `~/.config/arkflix` (antes do
nome novo, `~/.config/arkflix-games`: a pasta é movida sozinha na primeira vez,
e o cache também). O login do web fica no armazenamento da própria janela.

### Arquitetura

```text
desktop/
├── main.go, desktop.go     janela (Wails) ou servidor web (--web)
├── webui/                  build do web/ embutido no binário (make desktop-web)
└── internal/
    ├── core/               API do app; tudo que o web chama
    ├── library/ meta/ saves/  fonte de jogos, metadados e saves (implementações locais)
    ├── importer/ archive/ isoinfo/  importação: detecção e cópia
    ├── launcher/ emuinstall/ emucfg/  abrir, instalar e ajustar os emuladores
    ├── romm/               cliente do RomM (jogos e saves no servidor)
    ├── httpapi/            a API por HTTP: /api/call, /api/info, eventos
    └── fixture/            ambiente falso dos testes (RomM, emuladores...)
```

O web fala com o Go por uma API única, `POST /api/call/<Método>` (cabeçalho
`X-Arkflix: 1`): na janela pelo asset server do Wails, no navegador pelo
`--web`. Os eventos (progresso de download e instalação, biblioteca mudou)
saem pelo runtime do Wails (`arkflix:event`) na janela e em `/api/events`
(SSE) no navegador. No web, a ponte é `web/src/lib/desktop.ts`.

Pra mexer: `make run-desktop-web` sobe o app em http://127.0.0.1:8484 com o
web embutido; com `--assets <pasta>` ele serve outro build do web.

## Compilação

```bash
git clone https://github.com/stanleygomes/arkflix.git
cd arkflix
make deps        # pacotes via apt (requer sudo)
make emulators   # Flatpaks dos emuladores e cores do RetroArch
make desktop     # compila o app em build/prefix/bin/arkflix
make check       # executa os testes
make run         # abre o app
```

`make help` lista todos os alvos.

## Emuladores

O app não compila nem altera emulador: abre cada jogo com `flatpak run`, usando
a configuração, os cores, os saves e as BIOS dos Flatpaks. Quem já jogava pelos
Flatpaks continua com tudo.

| Sistema | Emulador (Flathub) | Core |
| --- | --- | --- |
| NES | `org.libretro.RetroArch` | Mesen (`mesen`) |
| SNES | `org.libretro.RetroArch` | Snes9x (`snes9x`) |
| Game Boy e Game Boy Color | `org.libretro.RetroArch` | Gambatte (`gambatte`) |
| Mega Drive | `org.libretro.RetroArch` | Genesis Plus GX (`genesis_plus_gx`) |
| Nintendo 64 | `org.libretro.RetroArch` | Mupen64Plus-Next (`mupen64plus_next`) |
| Nintendo DS | `org.libretro.RetroArch` | melonDS DS (`melondsds`) |
| PlayStation | `org.libretro.RetroArch` | Beetle PSX (`mednafen_psx`) |
| Arcade | `org.libretro.RetroArch` | FinalBurn Neo (`fbneo`) |
| PlayStation Portable | `org.ppsspp.PPSSPP` | |
| PlayStation 2 | `net.pcsx2.PCSX2` | |

O `make emulators` instala os Flatpaks no usuário (sem sudo), baixa os cores que
faltarem do [buildbot do libretro](https://buildbot.libretro.com) para a pasta de
cores do RetroArch e libera leitura da home pro PCSX2, cujo Flatpak não enxerga
os jogos por padrão. Rodar de novo só instala o que falta; atualizar os
emuladores é com `flatpak update`.

O mesmo dá pra fazer de dentro do app: **Games › Este PC** instala o que falta
ou atualiza cada um. No Windows e no macOS, baixa os pacotes oficiais (RetroArch do
buildbot, PPSSPP do ppsspp.org, PCSX2 do GitHub) e os cores do buildbot.

| Emulador | Saves e BIOS |
| --- | --- |
| RetroArch | `~/.var/app/org.libretro.RetroArch/config/retroarch/{saves,states,system}` |
| PPSSPP | `~/.var/app/org.ppsspp.PPSSPP/config/ppsspp/PSP` |
| PCSX2 | `~/.var/app/net.pcsx2.PCSX2/config/PCSX2/{memcards,sstates,bios}` |

No RetroArch, o app acrescenta à configuração do Flatpak só o que precisa pra
abrir o jogo (`--appendconfig`), sem gravar no arquivo dele.

## Testes

`make check` executa todas as verificações e falha se qualquer uma falhar.

| Alvo | Verificação |
| --- | --- |
| `check-desktop` | `go vet`, testes Go com detector de race, testes de ponta a ponta do web dentro do app (`web/e2e`, Chromium com axe) e, se o app desktop estiver compilado, a janela de verdade |
| `check-emulators` | os três Flatpaks e os oito cores estão instalados |

Os testes de ponta a ponta sobem o app com um ambiente falso (`--fixture`):
biblioteca, saves, um RomM falso e emuladores que só registram a chamada.

## Versionamento e releases

O projeto segue [Versionamento Semântico](https://semver.org/lang/pt-BR/) e
[Conventional Commits](https://www.conventionalcommits.org/pt-br/). A cada push
no `master`, o workflow `release.yml` executa `bin/release.sh --publish`, que
analisa os commits desde a última tag:

| Commits desde a última tag | Incremento |
| --- | --- |
| `tipo!:` ou rodapé `BREAKING CHANGE:` | major |
| `feat` | minor |
| `fix` ou `perf` | patch |
| apenas `docs`, `chore`, `test`, `ci`, `refactor`, `style` ou `build` | nenhum release |

O release é criado com a tag `vX.Y.Z`, um changelog agrupado por tipo e uma
tabela de downloads. Em seguida, o mesmo workflow gera e anexa os instaladores
de cada sistema (`bin/package.sh`): o `.tar.gz` do Linux, o instalador `.exe` e
o `.zip` do Windows (compilados no Linux, sem cgo) e o `.dmg` universal do macOS
(compilado num Mac do GitHub). Cada arquivo vai com o seu `.sha256`.

| Comando | Função |
| --- | --- |
| `make release-notes` | mostra a próxima versão e o changelog, sem publicar |
| `make package OS=linux\|windows\|macos` | gera o instalador de um sistema em `build/dist` |
| `make release-binaries` | plano B: gera os pacotes de Linux e Windows daqui e anexa na tag do HEAD |
| `make release-install` | baixa e verifica o app do release mais recente que o tenha (`RELEASE=vX.Y.Z` fixa um) |

Pra gerar os instaladores de uma tag que já existe, rode o workflow `release`
manualmente no GitHub (Actions › release › Run workflow) informando a tag.

## Estrutura do repositório

```text
.
├── .github/workflows/  release automático
├── desktop/            o app desktop: núcleo Go e a janela que abre o web
├── web/                o app web (a interface do desktop também)
├── server/             arkflix-server (Go)
├── docs/img/           capturas de tela
├── bin/                scripts: versão, empacotamento e download de release
├── packaging/          instalador do Windows (NSIS), Info.plist do macOS e os ícones (`arkflix.ico`, `arkflix.icns`; o `.syso` do exe em `desktop/` sai de `winres.json`)
├── install.sh          instalador em um comando
└── Makefile            ponto de entrada de todas as tarefas
```

`build/` (compilação) é gerado e ignorado pelo Git.

## Solução de problemas

**`make desktop` reclama do WebKitGTK.** Faltam os pacotes de desenvolvimento:
`make deps`.

**O app diz que falta um emulador ou um core.** `make emulators` instala o que
faltar; `make check-emulators` mostra o que está instalado.

**Jogos de PS2 não abrem.** O Flatpak do PCSX2 só lê a home com a liberação do
`make emulators` (`flatpak override --user --filesystem=host:ro net.pcsx2.PCSX2`).
Ele também exige uma BIOS em `~/.var/app/net.pcsx2.PCSX2/config/PCSX2/bios`.

**Jogos de PlayStation não iniciam.** O Beetle PSX exige uma BIOS original, como
a `scph5501.bin`, em
`~/.var/app/org.libretro.RetroArch/config/retroarch/system`.

**Filme não toca na janela.** No Linux a webview toca vídeo pelo GStreamer:
instale `gstreamer1.0-plugins-good`, `-bad` e `-libav`.

**Login falha só dentro do app.** A janela chama o servidor com a origem
`wails://wails` (ou `http://wails.localhost` no Windows); o arkflix-server
libera essas duas sempre. Num RomM, Jellyfin ou Navidrome de fora, libere o
CORS pra elas.

**Atualizei de uma versão "arkflix-games".** O updater antigo baixa a release
nova pelo nome antigo e o app migra as pastas de dados e cache sozinho. No
Linux, rodar o `install.sh` de novo troca o comando `arkflix-games` por
`arkflix` (sem sobrescrever um `arkflix` que já exista e não seja deste app).

**Logs.** Os scripts de evento do app gravam em
`~/.config/arkflix/logs/scripts.log`.

## Contribuindo

1. Faça um fork e crie um branch.
2. Altere o código e execute `make check`.
3. Escreva commits no padrão Conventional Commits, em português e no modo
   imperativo, com no máximo 72 caracteres por linha. O tipo do commit define a
   próxima versão.
4. Abra um pull request descrevendo a mudança e o resultado dos testes.

## Licença

Os emuladores e cores não fazem parte deste repositório: cada um é distribuído
pelo Flathub ou pelo libretro sob a própria licença. Snes9x, Genesis Plus GX e
FinalBurn Neo proíbem uso comercial.

Os arquivos próprios deste repositório ainda não têm uma licença definida.

ROMs e BIOS não são distribuídas com este projeto.
