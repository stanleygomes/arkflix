package commands

import (
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/api"
	"github.com/stanleygomes/arkflix/cli/internal/app"
)

// Grupos do help, na ordem em que aparecem.
var groups = []*cobra.Group{
	{ID: "hd", Title: "Acervo no HD"},
	{ID: "send", Title: "Baixar e enviar pro servidor"},
	{ID: "server", Title: "Sincronizar com o servidor"},
	{ID: "api", Title: "Servidor pela API (login, acervo, usuários, métricas)"},
	{ID: "admin", Title: "Instalar e administrar o servidor"},
	{ID: "setup", Title: "Configuração"},
}

// Handles diz se os argumentos são da CLI (e não flags do app).
func Handles(args []string, extra ...func(*app.App) *cobra.Command) bool {
	if len(args) == 0 || strings.HasPrefix(args[0], "-") {
		return false
	}
	switch args[0] {
	case "help", "completion", "__complete", "__completeNoDesc":
		return true
	}
	for _, c := range newRoot(&app.App{}, extra...).Commands() {
		if c.Name() == args[0] {
			return true
		}
	}
	return false
}

// Execute roda os argumentos e devolve o exit code.
func Execute(a *app.App, args []string, extra ...func(*app.App) *cobra.Command) int {
	root := newRoot(a, extra...)
	root.SetArgs(args)
	root.SetIn(a.Stdin)
	root.SetOut(a.Stdout)
	root.SetErr(a.Stderr)
	cmd, err := root.ExecuteC()
	var usage app.UsageError
	var partial app.PartialError
	if err != nil && a.JSON {
		code := app.ExitError
		switch {
		case errors.As(err, &partial):
			code = app.ExitPartial
		case errors.As(err, &usage), isCobraUsage(err), api.IsUsage(err):
			code = app.ExitUsage
		}
		fmt.Fprintln(a.Stderr, app.ErrorJSON(err.Error(), code))
		return code
	}
	switch {
	case err == nil:
		return app.ExitOK
	case errors.As(err, &partial):
		fmt.Fprintln(a.Stdout, partial.Msg)
		a.Logf("⚠️ terminou com falha parcial")
		return app.ExitPartial
	case errors.As(err, &usage), isCobraUsage(err), api.IsUsage(err):
		// o caminho inteiro (arkflix users rm), não só a 1ª palavra
		fmt.Fprintf(a.Stderr, "❌ %v\n   Ajuda: %s --help\n", err, helpPath(root, cmd))
		return app.ExitUsage
	default:
		fmt.Fprintf(a.Stderr, "❌ %v\n", err)
		return app.ExitError
	}
}

// isCobraUsage: flag ou comando desconhecido, argumento faltando.
func isCobraUsage(err error) bool {
	msg := err.Error()
	for _, s := range []string{"unknown command", "unknown flag", "unknown shorthand", "accepts ", "requires at least", "invalid argument", "flag needs an argument", "required flag"} {
		if strings.Contains(msg, s) {
			return true
		}
	}
	return false
}

// helpPath: o comando que falhou; sem ele (erro antes de achar), a raiz.
func helpPath(root, cmd *cobra.Command) string {
	if cmd == nil {
		cmd = root
	}
	return cmd.CommandPath()
}

// newRoot monta a árvore de comandos. Os RunE chamam funções que devolvem o
// resumo (vai pro stdout) ou um erro.
func newRoot(a *app.App, extra ...func(*app.App) *cobra.Command) *cobra.Command {
	root := &cobra.Command{
		Use:           "arkflix",
		Short:         "linha de comando do acervo e do servidor",
		SilenceErrors: true,
		SilenceUsage:  true,
		Version:       a.Version,
		RunE:          func(cmd *cobra.Command, _ []string) error { return cmd.Help() },
	}
	root.AddGroup(groups...)
	root.PersistentFlags().BoolVar(&a.JSON, "json", os.Getenv("ARKFLIX_JSON") == "1",
		"saída em JSON (pra scripts e agentes); também ARKFLIX_JSON=1")
	root.SetHelpFunc(func(cmd *cobra.Command, args []string) { helpFunc(a, cmd, args) })
	root.CompletionOptions.HiddenDefaultCmd = true
	for _, c := range []*cobra.Command{
		cmdLibrary(a), cmdConvert(a), cmdOptimize(a),
		cmdDownload(a), cmdMovie(a), cmdMusic(a), cmdLyrics(a), cmdGames(a),
		cmdSync(a), cmdSaves(a), cmdMount(a), cmdUmount(a), cmdHealth(a),
		cmdLogin(a), cmdLogout(a), cmdWhoami(a), cmdStatus(a), cmdMetrics(a), cmdScan(a),
		cmdMedia(a), cmdUsers(a), cmdPlays(a), cmdTokens(a), cmdLists(a), cmdYouTube(a),
		cmdServer(a), cmdConfig(a), cmdDoctor(a), cmdGuide(a),
	} {
		root.AddCommand(c)
	}
	// comandos de quem embute a CLI (o app desktop põe o `emulators`)
	for _, mk := range extra {
		root.AddCommand(mk(a))
	}
	return root
}
