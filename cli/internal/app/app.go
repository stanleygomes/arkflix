// Package app é o que todo comando usa: a config carregada, a saída, os
// erros com exit code, e o acesso ao servidor (ssh e rsync).
package app

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/stanleygomes/arkflix/cli/internal/config"
	"github.com/stanleygomes/arkflix/cli/internal/run"
	"github.com/stanleygomes/arkflix/cli/internal/sysinfo"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// Exit codes: 0 ok, 1 erro, 2 uso errado, 3 falha parcial (parte deu certo).
const (
	ExitOK      = 0
	ExitError   = 1
	ExitUsage   = 2
	ExitPartial = 3
)

// UsageError: argumento errado (exit 2).
type UsageError struct{ Msg string }

func (e UsageError) Error() string { return e.Msg }

// PartialError: rodou, mas parte falhou (1 música, 1 pasta do sync...): exit 3.
type PartialError struct{ Msg string }

func (e PartialError) Error() string { return e.Msg }

// Failure: algo deu certo = falha parcial (exit 3); nada deu certo = erro.
func Failure(done bool, msg string) error {
	if done {
		return PartialError{msg}
	}
	return errors.New(msg)
}

// App: o contexto de uma execução.
type App struct {
	CfgPath string
	Stdin   io.Reader
	Stdout  io.Writer
	Stderr  io.Writer
	Exec    run.Runner
	Version string
	// Desktop: a CLI está dentro do app (`arkflix` sozinho abre a janela).
	Desktop bool
	// JSON: saída em JSON pra máquina (--json ou ARKFLIX_JSON=1): resultado no
	// stdout, erro como {"error": ...} no stderr, nada de cor nem pergunta.
	JSON   bool
	cfg    *config.Config // carregada sob demanda
	cfgErr error          // cli.json existe mas não deu pra ler
}

// New: o App de verdade (terminal, processos do sistema, config do usuário).
func New(version string) *App {
	return &App{CfgPath: config.Path(), Stdin: os.Stdin, Stdout: os.Stdout, Stderr: os.Stderr, Exec: run.OS{}, Version: version}
}

// Out e Err: o estilo (cor ou não) de cada saída.
func (a *App) Out() ui.Style { return ui.New(a.Stdout) }
func (a *App) Err() ui.Style { return ui.New(a.Stderr) }

// Logf: progresso no stderr (o resumo final vai pro stdout).
func (a *App) Logf(format string, args ...any) {
	fmt.Fprintf(a.Stderr, format+"\n", args...)
}

// Print escreve o resumo no stdout (ou devolve o erro).
func (a *App) Print(out string, err error) error {
	if err != nil {
		return err
	}
	if out != "" {
		fmt.Fprintln(a.Stdout, out)
	}
	return nil
}

// Interactive: dá pra perguntar (stdin é terminal e não é --json: com --json
// nada pergunta, nem num terminal).
func (a *App) Interactive() bool { return !a.JSON && ui.IsTerminal(a.Stdin) }

// Config: a config carregada, sem exigir nada (o que não existe fica no padrão).
func (a *App) Config() *config.Config {
	if a.cfg == nil {
		if c, err := config.Load(a.CfgPath); err == nil {
			a.cfg = c
		} else {
			a.cfg = config.Default()
			if !errors.Is(err, os.ErrNotExist) {
				a.cfgErr = err
			}
		}
	}
	return a.cfg
}

// SetConfig troca a config da execução (depois do assistente).
func (a *App) SetConfig(c *config.Config) { a.cfg = c }

// NeedServer: a config com a conexão SSH. Primeira vez num terminal: abre o
// assistente; fora de terminal (hook, cron): erro dizendo o que rodar.
func (a *App) NeedServer() (*config.Config, error) {
	c, err := config.Load(a.CfgPath)
	if errors.Is(err, os.ErrNotExist) {
		if !a.Interactive() {
			return nil, fmt.Errorf("sem configuração em %s: rode `arkflix config` num terminal", a.CfgPath)
		}
		a.Logf("%s", a.Err().Yellow("👋 Primeiro uso: antes de mexer no servidor, diga qual é ele."))
		if c, err = a.Wizard(config.Default()); err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	}
	if c.SSH == "" {
		return nil, fmt.Errorf("conexão SSH vazia em %s: rode `arkflix config`", a.CfgPath)
	}
	a.cfg = c
	return c, nil
}

// NeedMediaRoot: a raiz do HD configurada e existindo.
func (a *App) NeedMediaRoot() (string, error) {
	root := a.Config().MediaRoot
	if a.cfgErr != nil {
		return "", a.cfgErr
	}
	if root == "" {
		return "", errors.New("HD não configurado: arkflix config set media_root /caminho/do/hd")
	}
	if !IsDir(root) {
		return "", fmt.Errorf("HD não encontrado em %s: monte o disco ou ajuste com `arkflix config`", root)
	}
	return root, nil
}

// HDMounted: HD de verdade é pasta E ponto de montagem (pasta vazia criada à
// toa não conta).
func (a *App) HDMounted() bool {
	root := a.Config().MediaRoot
	return root != "" && IsDir(root) && sysinfo.IsMountPoint(root)
}

// RequireBins falha dizendo o que falta (e como instalar).
func (a *App) RequireBins(names ...string) error {
	var missing []string
	for _, n := range names {
		if _, err := a.Exec.LookPath(n); err != nil {
			missing = append(missing, n)
		}
	}
	if len(missing) > 0 {
		return fmt.Errorf("faltando: %s. Rode: arkflix doctor", strings.Join(missing, ", "))
	}
	return nil
}

// Has: o programa está instalado.
func (a *App) Has(name string) bool {
	_, err := a.Exec.LookPath(name)
	return err == nil
}

// IsDir: existe e é pasta.
func IsDir(p string) bool {
	info, err := os.Stat(p)
	return err == nil && info.IsDir()
}

// Exists: o caminho existe.
func Exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

// DryTag: " (dry-run)" no fim do resumo.
func DryTag(dry bool) string {
	if dry {
		return " (dry-run)"
	}
	return ""
}

// JoinOr: a lista separada por vírgula, ou o texto de vazio.
func JoinOr(items []string, empty string) string {
	if len(items) == 0 {
		return empty
	}
	return strings.Join(items, ", ")
}

// JoinNonEmpty: junta só as partes que têm texto.
func JoinNonEmpty(sep string, parts ...string) string {
	var out []string
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, sep)
}
