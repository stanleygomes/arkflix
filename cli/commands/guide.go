package commands

import (
	_ "embed"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
)

//go:embed guide.md
var guide string

func cmdGuide(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "guide",
		Short:   "guia pra agentes e scripts: login, --json, códigos de saída e receitas",
		GroupID: "setup",
		Args:    cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return a.Emit(map[string]string{"guide": guide}, func() string { return guide })
		},
	}
}
