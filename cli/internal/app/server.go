package app

import (
	"fmt"
	"io"
	"strings"

	"github.com/stanleygomes/arkflix/cli/internal/run"
)

// Local: a CLI roda no próprio servidor (config ssh = "local"): comando vira
// `sh -c` e o rsync copia entre pastas, sem SSH.
const Local = "local"

// IsLocal: a config aponta pro próprio servidor.
func (a *App) IsLocal() bool { return a.Config().SSH == Local }

// ShellArgs: o comando no servidor (ssh host cmd, ou sh -c cmd no modo local).
func ShellArgs(host, command string) []string {
	if host == Local {
		return []string{"sh", "-c", command}
	}
	return run.SSHArgs(host, command)
}

// SSH roda um comando no servidor e devolve o stdout.
func (a *App) SSH(command, stdin string) (string, error) {
	host := a.Config().SSH
	var in io.Reader
	if stdin != "" {
		in = strings.NewReader(stdin)
	}
	out, err := a.Exec.Output(in, ShellArgs(host, command)...)
	if err != nil {
		return out, fmt.Errorf("ssh %s falhou: %v", host, err)
	}
	return out, nil
}

// Sudo: "sudo " quando a escrita no servidor precisa (config remote_sudo).
func (a *App) Sudo() string {
	if a.Config().RemoteSudo {
		return "sudo "
	}
	return ""
}

// Remote: host:pasta pro rsync (no modo local, só a pasta).
func (a *App) Remote(path string) string {
	if a.IsLocal() {
		return path
	}
	return a.Config().SSH + ":" + path
}

// RemotePath junta pedaços debaixo da pasta de mídia do servidor.
func (a *App) RemotePath(parts ...string) string {
	return strings.Join(append([]string{a.Config().RemoteMedia}, parts...), "/")
}

// RsyncArgs: as opções de sempre (--update: nunca troca um arquivo mais novo
// do outro lado; nunca apaga) + ssh e sudo quando um lado é o servidor.
func (a *App) RsyncArgs(remote, dry bool, flags string) []string {
	args := []string{"rsync", flags, "--partial", "--update"}
	if a.IsLocal() && a.Config().RemoteSudo {
		args = append([]string{"sudo"}, args...) // a mídia é de outro usuário
	}
	if dry {
		args = append(args, "--dry-run")
	}
	if remote {
		args = append(args, "--timeout=60", "-e", run.SSHCommand())
		if a.Config().RemoteSudo {
			args = append(args, "--rsync-path=sudo rsync")
		}
	}
	return args
}

// Rsync de source pra target, mostrando o progresso. Devolve o exit code.
func (a *App) Rsync(source, target string, dry bool, extra ...string) (int, error) {
	args := a.RsyncArgs(run.IsRemote(source) || run.IsRemote(target), dry, "-avzP")
	args = append(append(args, extra...), source, target)
	a.Logf("🔄 %s → %s", source, target)
	return a.Exec.Run(args...)
}

// ServerScan pede pro arkflix-server reler as pastas. Falhar não derruba
// nada: o servidor também escaneia sozinho de hora em hora.
func (a *App) ServerScan() {
	name := a.Config().ScanContainer()
	if name == "" {
		return
	}
	if _, err := a.SSH(a.Sudo()+"docker exec "+run.Quote(name)+" arkflix-server scan", ""); err != nil {
		a.Logf("⚠ scan do arkflix-server não rodou: %v", err)
		return
	}
	a.Logf("🔎 arkflix-server: scan feito")
}

// rommScanScript: "Scan > Quick scan" do RomM, enfileirado direto (o watcher
// dele descarta arquivo de console que ainda não existe no banco).
const rommScanScript = `
from handler.redis_handler import scan_queue
from handler.scan_handler import ScanType, get_enabled_metadata_sources
from endpoints.sockets.scan import scan_platforms
from config import SCAN_TIMEOUT, TASK_RESULT_TTL
job = scan_queue.enqueue(
  scan_platforms, platform_ids=[], metadata_sources=get_enabled_metadata_sources(),
  scan_type=ScanType.QUICK, job_timeout=SCAN_TIMEOUT, result_ttl=TASK_RESULT_TTL)
print(job.id)
`

// RommScan: só com um RomM configurado (romm_container), ao lado do arkflix-server.
func (a *App) RommScan() error {
	name := a.Config().RommContainer
	if name == "" {
		return nil
	}
	_, err := a.SSH(a.Sudo()+"docker exec -i -w /backend "+run.Quote(name)+" python3 -W ignore -", rommScanScript)
	return err
}
