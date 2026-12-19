package commands

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"charm.land/huh/v2"
	"github.com/spf13/cobra"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/run"
	"github.com/stanleygomes/arkflix/cli/internal/stack"
	"github.com/stanleygomes/arkflix/cli/internal/ui"
)

// serverOptions: o options.json do servidor (o que não é segredo).
type serverOptions struct {
	Domain string `json:"domain,omitempty"`
	Email  string `json:"email,omitempty"`
	Data   string `json:"data"`
	Port   int    `json:"port"`
	Public bool   `json:"public,omitempty"`
	Image  string `json:"image,omitempty"`
	Ref    string `json:"ref"`
}

func cmdServer(a *app.App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "server",
		Short:   "instala, atualiza e administra o arkflix-server (Docker)",
		GroupID: "admin",
		Long: "Roda no servidor da config: por SSH, ou nele mesmo com `ssh: local`.\n" +
			"O `up` instala o Docker se faltar, builda a imagem do repo, gera a senha do\n" +
			"admin e sobe tudo; com --domain põe HTTPS (Caddy + Let's Encrypt).\n" +
			"Rodar de novo = atualizar (mantém as opções e a senha).",
		Example: `arkflix server up --domain midia.exemplo.com   # 1ª vez, com HTTPS
arkflix server up                              # atualiza com as mesmas opções
arkflix server status                          # contêineres e saúde
arkflix server password                        # troca a senha do admin
arkflix server logs`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error { return c.Help() },
	}
	cmd.AddCommand(cmdServerUp(a), cmdServerStatus(a), cmdServerLogs(a),
		cmdServerStop(a), cmdServerPassword(a), cmdServerUsers(a))
	return cmd
}

func cmdServerUp(a *app.App) *cobra.Command {
	var o serverOptions
	var tmdb, admin string
	var dry bool
	cmd := &cobra.Command{
		Use:   "up",
		Short: "instala ou atualiza e sobe o servidor",
		Long: "Pastas: a mídia é a remote_media da config (Movies, Shows, musicas, jogos);\n" +
			"compose e senha em server_dir (padrão /opt/arkflix, 600); banco em --data.\n" +
			"Sem --domain, a porta fica só em 127.0.0.1 (use um túnel SSH ou --public).",
		Example: `arkflix server up --domain midia.exemplo.com --email eu@exemplo.com
arkflix server up --public                    # sem HTTPS, porta aberta (rede local)
arkflix server up --image ghcr.io/voce/arkflix:v1   # imagem pronta, sem build
arkflix server up --dry-run                   # só mostra os arquivos`,
		Args: cobra.NoArgs,
		RunE: func(c *cobra.Command, _ []string) error {
			return a.Print(serverUp(a, c, o, tmdb, admin, dry))
		},
	}
	f := cmd.Flags()
	f.StringVar(&o.Domain, "domain", "", "domínio com HTTPS (o DNS já apontando pro servidor)")
	f.StringVar(&o.Email, "email", "", "email pro aviso do Let's Encrypt")
	f.StringVar(&o.Data, "data", "/var/lib/arkflix", "pasta do banco e dos caches")
	f.IntVar(&o.Port, "port", 8097, "porta do arkflix-server no host")
	f.BoolVar(&o.Public, "public", false, "sem domínio: abre a porta pra rede (senão só 127.0.0.1)")
	f.StringVar(&o.Image, "image", "", "imagem pronta (padrão: builda do repo no servidor)")
	f.StringVar(&o.Ref, "ref", "master", "branch ou tag do repo pro build")
	f.StringVar(&tmdb, "tmdb-key", "", "chave do TMDB (sinopse e pôster de filmes e séries)")
	f.StringVar(&admin, "admin", "admin", "nome do admin criado na 1ª subida")
	f.BoolVar(&dry, "dry-run", false, "só mostra o que instalaria")
	return cmd
}

// previous: o options.json da última subida (vazio na 1ª vez).
func previous(a *app.App) serverOptions {
	out, err := a.SSH(a.Sudo()+"cat "+dir(a)+"/options.json 2>/dev/null || true", "")
	var o serverOptions
	if err == nil {
		_ = json.Unmarshal([]byte(out), &o)
	}
	return o
}

// merge: flag dita agora > última subida > padrão.
func merge(c *cobra.Command, now, last serverOptions) serverOptions {
	set := func(name string) bool { return c.Flags().Changed(name) }
	if !set("domain") && last.Domain != "" {
		now.Domain = last.Domain
	}
	if !set("email") && last.Email != "" {
		now.Email = last.Email
	}
	if !set("data") && last.Data != "" {
		now.Data = last.Data
	}
	if !set("port") && last.Port != 0 {
		now.Port = last.Port
	}
	if !set("public") {
		now.Public = now.Public || last.Public
	}
	if !set("image") && last.Image != "" {
		now.Image = last.Image
	}
	if !set("ref") && last.Ref != "" {
		now.Ref = last.Ref
	}
	return now
}

func serverUp(a *app.App, c *cobra.Command, o serverOptions, tmdb, admin string, dry bool) (string, error) {
	cfg, err := a.NeedServer()
	if err != nil {
		return "", err
	}
	s := a.Err()
	sudo := a.Sudo()
	o = merge(c, o, previous(a))
	st := stack.Options{
		Dir: dir(a), Media: cfg.RemoteMedia, Data: strings.TrimRight(o.Data, "/"),
		Domain: strings.ToLower(o.Domain), Email: o.Email, Port: o.Port, Image: o.Image, Ref: o.Ref,
	}
	if !o.Public {
		st.Bind = "127.0.0.1:"
	}
	if st.Image == "" {
		st.Image = stack.LocalImage
	}
	if err := st.Validate(); err != nil {
		return "", app.UsageError{Msg: err.Error()}
	}

	a.Logf("%s", s.Step(1, 5, "Docker"))
	if _, err := a.SSH("command -v docker >/dev/null && "+sudo+"docker compose version >/dev/null", ""); err != nil {
		if dry {
			a.Logf("   instalaria docker.io, docker-compose-v2 e git (apt)")
		} else if err := installDocker(a); err != nil {
			return "", err
		}
	} else {
		a.Logf("   %s já instalado", s.Green("✔"))
	}

	// dono da mídia (se já existe) = dono dos dados e usuário do contêiner
	ids, _ := a.SSH("stat -c '%u %g' "+run.Quote(st.Media)+" 2>/dev/null || echo \"$(id -u) $(id -g)\"", "")
	if parts := strings.Fields(ids); len(parts) == 2 {
		st.UID, _ = strconv.Atoi(parts[0])
		st.GID, _ = strconv.Atoi(parts[1])
	}
	if st.UID == 0 {
		st.UID, st.GID = 1000, 1000 // nunca root no contêiner
	}

	compose, err := stack.Compose(st)
	if err != nil {
		return "", err
	}
	caddy := ""
	if st.Domain != "" {
		if caddy, err = stack.Caddyfile(st); err != nil {
			return "", err
		}
	}
	opts, _ := json.MarshalIndent(o, "", "  ")
	if dry {
		fmt.Fprintf(a.Stdout, "%s\n%s\n", s.Bold("# "+dir(a)+"/compose.yml"), compose)
		if caddy != "" {
			fmt.Fprintf(a.Stdout, "%s\n%s\n", s.Bold("# "+dir(a)+"/Caddyfile"), caddy)
		}
		return "🧪 nada instalado (dry-run)", nil
	}

	a.Logf("%s", s.Step(2, 5, "Pastas"))
	own := fmt.Sprintf("%d:%d", st.UID, st.GID)
	dirs := []string{st.Media + "/Movies", st.Media + "/Shows", st.Media + "/musicas",
		st.Media + "/jogos/roms", st.Media + "/jogos/bios", st.Media + "/saves", st.Data + "/caddy"}
	quoted := make([]string, len(dirs))
	for i, d := range dirs {
		quoted[i] = run.Quote(d)
	}
	script := strings.Join([]string{
		sudo + "install -d -m 700 " + dir(a),
		sudo + "mkdir -p " + strings.Join(quoted, " "),
		sudo + "chown " + own + " " + run.Quote(st.Media) + " " + strings.Join(quoted[:6], " "),
		sudo + "chown -R " + own + " " + run.Quote(st.Data),
	}, " && ")
	if _, err := a.SSH(script, ""); err != nil {
		return "", err
	}
	a.Logf("   %s mídia em %s, dados em %s", s.Green("✔"), st.Media, st.Data)

	a.Logf("%s", s.Step(3, 5, "Arquivos e senha"))
	write := func(name, content, mode string) error {
		_, err := a.SSH(sudo+"sh -c 'umask 077; cat > "+dir(a)+"/"+name+" && chmod "+mode+" "+dir(a)+"/"+name+"'", content)
		return err
	}
	if err := write("compose.yml", compose, "644"); err != nil {
		return "", err
	}
	if caddy != "" {
		if err := write("Caddyfile", caddy, "644"); err != nil {
			return "", err
		}
	}
	if err := write("options.json", string(opts)+"\n", "644"); err != nil {
		return "", err
	}
	password := ""
	if _, err := a.SSH(sudo+"test -f "+dir(a)+"/server.env", ""); err != nil {
		password = stack.Password()
		if err := write("server.env", stack.ServerEnv(admin, password, tmdb), "600"); err != nil {
			return "", err
		}
	} else if tmdb != "" {
		a.Logf("   %s --tmdb-key ignorada: server.env já existe (edite %s/server.env)", s.Yellow("⚠"), dir(a))
	}
	a.Logf("   %s %s", s.Green("✔"), dir(a))

	a.Logf("%s", s.Step(4, 5, "Imagem"))
	dc := sudo + "docker compose -f " + dir(a) + "/compose.yml"
	if st.Build() {
		a.Logf("   buildando %s#%s (uns minutos na 1ª vez)", stack.Repo, st.Ref)
		code, err := a.Exec.Run(app.ShellArgs(cfg.SSH, sudo+"docker build -t "+stack.LocalImage+
			" --build-arg VERSION="+run.Quote(st.Ref)+" "+run.Quote(stack.Repo+"#"+st.Ref))...)
		if err != nil || code != 0 {
			return "", fmt.Errorf("build da imagem falhou (exit %d): pouca memória? use --image", code)
		}
	} else if code, err := a.Exec.Run(app.ShellArgs(cfg.SSH, dc+" pull")...); err != nil || code != 0 {
		return "", fmt.Errorf("não baixou a imagem %s", st.Image)
	}

	a.Logf("%s", s.Step(5, 5, "Subindo"))
	if code, err := a.Exec.Run(app.ShellArgs(cfg.SSH, dc+" up -d --remove-orphans")...); err != nil || code != 0 {
		return "", errors.New("docker compose up falhou: arkflix server logs")
	}
	sp := s.Spin(a.Stderr, "esperando o /health")
	health := fmt.Sprintf("for i in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:%d/health && exit 0; sleep 2; done; exit 1", st.Port)
	_, herr := a.SSH(health, "")
	sp.End(herr == nil, map[bool]string{true: "servidor no ar", false: "o /health não respondeu: arkflix server logs"}[herr == nil])

	url := fmt.Sprintf("http://127.0.0.1:%d/app/ (túnel: ssh -L %d:127.0.0.1:%d <servidor>)", st.Port, st.Port, st.Port)
	if st.Domain != "" {
		url = "https://" + st.Domain + "/app/"
	} else if o.Public {
		url = fmt.Sprintf("http://<ip-do-servidor>:%d/app/", st.Port)
	}
	out := a.Out()
	rows := [][2]string{{"endereço", out.Bold(url)}, {"arquivos", dir(a)}, {"mídia", st.Media}, {"dados", st.Data}}
	if password != "" {
		rows = append(rows, [2]string{"admin", admin}, [2]string{"senha", out.Yellow(password) + out.Dim("  (anote: só aparece agora)")})
	} else {
		rows = append(rows, [2]string{"admin", out.Dim("o de antes (arkflix server password troca)")})
	}
	if herr != nil {
		return "", app.PartialError{Msg: out.Box("arkflix server", rows)}
	}
	return out.Box("arkflix server", rows), nil
}

// installDocker: Docker do apt (Ubuntu/Debian) + git, que o build usa.
func installDocker(a *app.App) error {
	sudo := a.Sudo()
	a.Logf("   instalando docker.io, docker-compose-v2 e git (apt)")
	cmd := "command -v apt-get >/dev/null || { echo 'sem apt: instale o Docker e rode de novo' >&2; exit 1; }; " +
		sudo + "apt-get update -qq && " + sudo + "env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io docker-compose-v2 git >/dev/null && " +
		sudo + "systemctl enable --now docker"
	code, err := a.Exec.Run(app.ShellArgs(a.Config().SSH, cmd)...)
	if err != nil || code != 0 {
		return errors.New("não instalou o Docker (instale na mão e rode de novo)")
	}
	return nil
}

// dir: a pasta do servidor (compose.yml, Caddyfile, server.env e options.json,
// as opções da última subida, pra rodar de novo sem repetir).
func dir(a *app.App) string { return a.Config().Dir() }

func compose(a *app.App) string {
	return a.Sudo() + "docker compose -f " + dir(a) + "/compose.yml"
}

func cmdServerStatus(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "status",
		Short: "contêineres e saúde do servidor",
		Args:  cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if _, err := a.NeedServer(); err != nil {
				return err
			}
			out, err := a.SSH(compose(a)+" ps --format '{{.Name}}\t{{.Status}}'", "")
			if err != nil {
				return fmt.Errorf("servidor não instalado? arkflix server up (%v)", err)
			}
			s := a.Out()
			var rows [][2]string
			for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
				if name, status, ok := strings.Cut(line, "\t"); ok {
					mark := s.Green("✔ ")
					if !strings.HasPrefix(status, "Up") {
						mark = s.Red("✘ ")
					}
					rows = append(rows, [2]string{name, mark + status})
				}
			}
			if len(rows) == 0 {
				return errors.New("nada rodando: arkflix server up")
			}
			return a.Print(s.Box("arkflix server", rows), nil)
		},
	}
}

func cmdServerLogs(a *app.App) *cobra.Command {
	var lines int
	var follow bool
	cmd := &cobra.Command{
		Use:   "logs",
		Short: "últimas linhas do log (--follow acompanha)",
		Args:  cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			cfg, err := a.NeedServer()
			if err != nil {
				return err
			}
			cmd := compose(a) + " logs --tail " + strconv.Itoa(lines)
			if follow {
				cmd += " -f"
			}
			_, err = a.Exec.Run(app.ShellArgs(cfg.SSH, cmd)...)
			return err
		},
	}
	cmd.Flags().IntVarP(&lines, "lines", "n", 100, "quantas linhas")
	cmd.Flags().BoolVarP(&follow, "follow", "f", false, "acompanha ao vivo")
	return cmd
}

func cmdServerStop(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "stop",
		Short: "para o servidor (nada se apaga; volta com arkflix server up)",
		Args:  cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if _, err := a.NeedServer(); err != nil {
				return err
			}
			if _, err := a.SSH(compose(a)+" stop", ""); err != nil {
				return err
			}
			return a.Print("⏹  servidor parado", nil)
		},
	}
}

func cmdServerPassword(a *app.App) *cobra.Command {
	var generate bool
	cmd := &cobra.Command{
		Use:   "password [usuário]",
		Short: "troca a senha de um usuário (padrão: admin)",
		Long:  "Pergunta a senha nova (Enter vazio = gera uma). Fora de terminal, lê do stdin.",
		Example: `arkflix server password
arkflix server password maria --generate`,
		Args: cobra.MaximumNArgs(1),
		RunE: func(_ *cobra.Command, args []string) error {
			user := "admin"
			if len(args) == 1 {
				user = args[0]
			}
			return a.Print(setPassword(a, user, generate))
		},
	}
	cmd.Flags().BoolVar(&generate, "generate", false, "gera uma senha aleatória")
	return cmd
}

func setPassword(a *app.App, user string, generate bool) (string, error) {
	if _, err := a.NeedServer(); err != nil {
		return "", err
	}
	password := ""
	if !generate && ui.IsTerminal(a.Stdin) {
		// senha escondida, com confirmação; vazia = gerar uma
		var again string
		err := huh.NewForm(huh.NewGroup(
			huh.NewInput().Title("Senha nova de "+user).Description("Enter vazio gera uma aleatória.").
				EchoMode(huh.EchoModePassword).Value(&password).Validate(func(v string) error {
				if v != "" && len(v) < 8 {
					return errors.New("pelo menos 8 caracteres")
				}
				return nil
			}),
			huh.NewInput().Title("Repita a senha").EchoMode(huh.EchoModePassword).Value(&again).
				Validate(func(v string) error {
					if v != password {
						return errors.New("não confere com a de cima")
					}
					return nil
				}),
		)).WithTheme(a.Err().Theme()).WithInput(a.Stdin).WithOutput(a.Stderr).
			WithWidth(ui.FormWidth(a.Stderr)).Run()
		if errors.Is(err, huh.ErrUserAborted) {
			return "", errors.New("cancelado: a senha continua a mesma")
		} else if err != nil {
			return "", err
		}
	} else if !generate {
		line, _ := bufio.NewReader(a.Stdin).ReadString('\n')
		password = strings.TrimSpace(line)
	}
	if password == "" {
		password = stack.Password()
		generate = true
	}
	if len(password) < 8 {
		return "", app.UsageError{Msg: "senha curta: pelo menos 8 caracteres"}
	}
	cmd := a.Sudo() + "docker exec -i arkflix-server arkflix-server user passwd " + run.Quote(user)
	if _, err := a.SSH(cmd, password+"\n"); err != nil {
		return "", err
	}
	s := a.Out()
	if generate {
		return fmt.Sprintf("%s senha de %s: %s %s", s.Green("✔"), s.Bold(user), s.Yellow(password), s.Dim("(anote: só aparece agora)")), nil
	}
	return fmt.Sprintf("%s senha de %s trocada", s.Green("✔"), s.Bold(user)), nil
}

func cmdServerUsers(a *app.App) *cobra.Command {
	return &cobra.Command{
		Use:   "users",
		Short: "lista os usuários do servidor",
		Args:  cobra.NoArgs,
		RunE: func(*cobra.Command, []string) error {
			if _, err := a.NeedServer(); err != nil {
				return err
			}
			out, err := a.SSH(a.Sudo()+"docker exec arkflix-server arkflix-server user list", "")
			return a.Print(strings.TrimSpace(out), err)
		},
	}
}
