package commands

import (
	"fmt"
	"path/filepath"

	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/media"
)

// resolveDir: relativo = relativo à raiz do HD.
func resolveDir(root, value, def string) string {
	if value == "" {
		value = def
	}
	value = config.ExpandHome(value)
	if filepath.IsAbs(value) {
		return value
	}
	return filepath.Join(root, value)
}

func cmdConvert(a *app.App) *cobra.Command {
	var src, dest string
	var skip, keep bool
	cmd := &cobra.Command{
		Use:     "convert",
		Short:   "vídeos soltos na raiz do HD → filmes no formato do acervo",
		GroupID: "hd",
		Long: "Formato do acervo (o que o Chromecast toca direto): MP4 com faststart,\n" +
			"H.264 8-bit até High@4.1 e 1080p, AAC-LC estéreo. Copia o que já está\n" +
			"no padrão, recodifica só o resto. Nunca apaga o original.",
		Example: `arkflix convert                        # raiz do HD → Movies
arkflix convert --src Downloads --skip-compatible`,
		Args: cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			root, err := a.NeedMediaRoot()
			if err != nil {
				return err
			}
			st, err := a.Convert(resolveDir(root, src, "."), resolveDir(root, dest, media.HDMovies), skip, !keep)
			if err == nil && st.Failed > 0 {
				err = app.Failure(st.Converted > 0, "convert com falhas: "+st.String())
			}
			return a.Print("🎬 "+st.String(), err)
		},
	}
	cmd.Flags().StringVar(&src, "src", "", "pasta de origem (padrão: raiz do HD; relativo = ao HD)")
	cmd.Flags().StringVar(&dest, "dest", "", "pasta de destino (padrão: "+media.HDMovies+")")
	cmd.Flags().BoolVar(&skip, "skip-compatible", false, "não copia o que já está no formato")
	cmd.Flags().BoolVar(&keep, "keep-names", false, "não tira \"Dublado\" e o [id] do nome")
	return cmd
}

func cmdOptimize(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:     "optimize <pasta>",
		Short:   "deixa uma pasta qualquer compatível com Chromecast",
		GroupID: "hd",
		Long:    "Só os incompatíveis vão pra <pasta>/optimized, com os mesmos nomes.",
		Example: `arkflix optimize .                     # a pasta atual
arkflix optimize ~/Downloads/series`,
		Args: cobra.ExactArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			dir, err := filepath.Abs(config.ExpandHome(args[0]))
			if err != nil || !app.IsDir(dir) {
				return fmt.Errorf("pasta não existe: %s", args[0])
			}
			st, err := a.Convert(dir, filepath.Join(dir, "optimized"), true, false)
			if err == nil && st.Failed > 0 {
				err = app.Failure(st.Converted > 0, "optimize com falhas: "+st.String())
			}
			return a.Print("🎬 "+st.String(), err)
		},
	}
}
