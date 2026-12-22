// Package cli é a linha de comando do arkflix pra cuidar do acervo:
// converter vídeo pro formato que o Chromecast toca, baixar música e filme,
// mandar pro servidor por SSH/rsync, sincronizar com um HD externo, enviar
// jogos e guardar os saves dos emuladores.
//
// Roda no mesmo binário do app: `arkflix <comando>` cai aqui, `arkflix`
// sozinho (ou com flags) abre a janela. O servidor não está no código: a
// conexão SSH e as pastas ficam em ~/.config/arkflix/cli.json, que o
// assistente cria no primeiro uso (`arkflix config`).
//
// Pastas:
//
//	commands/          um arquivo por comando (o que aparece no `arkflix help`)
//	internal/app       o que todo comando usa: config, saída, ssh/rsync, assistente
//	internal/config    o cli.json: formato, ler, gravar
//	internal/ui        cor, banner, spinner, painel, barra de progresso
//	internal/run       executar programas (ssh, rsync, ffmpeg...)
//	internal/media     regras do vídeo (Chromecast) e utilitários de arquivo
//	internal/games     console de cada jogo, 7z, CHD, .cue
//	internal/lyrics    letras no LRCLIB e tags de áudio
//	internal/sysinfo   ponto de montagem e disco (Linux, macOS, Windows)
package cli

import (
	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/commands"
	"github.com/stanleygomes/arkflix/cli/internal/app"
)

// App é o contexto que um comando recebe (saída, estilo, config).
type App = app.App

// UsageError: argumento errado (exit 2).
type UsageError = app.UsageError

// PartialError: rodou, mas parte falhou (exit 3).
type PartialError = app.PartialError

// Command: um comando a mais que o app desktop acrescenta (ex.: emulators).
type Command = func(*App) *cobra.Command

// Handles diz se os argumentos são da CLI (e não flags do app).
func Handles(args []string, extra ...Command) bool { return commands.Handles(args, extra...) }

// Run executa um comando da CLI dentro do app desktop e devolve o exit code.
func Run(args []string, version string, extra ...Command) int {
	a := app.New(version)
	a.Desktop = true
	return commands.Execute(a, args, extra...)
}

// RunStandalone: a CLI sozinha (cmd/arkflix), sem o app; sem argumento, o help.
func RunStandalone(args []string, version string) int {
	return commands.Execute(app.New(version), args)
}
