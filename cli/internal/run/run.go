// Package run executa os programas de fora (ssh, rsync, ffmpeg, yt-dlp...).
// Os comandos usam a interface Runner; nos testes entra um falso.
package run

import (
	"bytes"
	"errors"
	"io"
	"os"
	"os/exec"
	"strings"
)

// Runner roda programas de fora.
type Runner interface {
	// Run herda o terminal (o progresso do rsync/yt-dlp aparece) e devolve o exit code.
	Run(args ...string) (int, error)
	// Output captura o stdout (stdin opcional) e falha com exit != 0.
	Output(stdin io.Reader, args ...string) (string, error)
	// LookPath: o programa está no PATH?
	LookPath(name string) (string, error)
}

// OS é o Runner de verdade.
type OS struct{}

func (OS) Run(args ...string) (int, error) {
	cmd := exec.Command(args[0], args[1:]...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stderr, os.Stderr
	err := cmd.Run()
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		return exit.ExitCode(), nil
	}
	if err != nil {
		return -1, err
	}
	return 0, nil
}

func (OS) Output(stdin io.Reader, args ...string) (string, error) {
	cmd := exec.Command(args[0], args[1:]...)
	cmd.Stdin = stdin
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errb.String())
		if msg == "" {
			msg = err.Error()
		}
		return out.String(), errors.New(msg)
	}
	return out.String(), nil
}

func (OS) LookPath(name string) (string, error) { return exec.LookPath(name) }

// sshOpts: sem senha (BatchMode), aceita a chave do host na 1ª vez e não
// trava se a rede cair no meio.
var sshOpts = []string{
	"-o", "BatchMode=yes",
	"-o", "StrictHostKeyChecking=accept-new",
	"-o", "ConnectTimeout=15",
	"-o", "ServerAliveInterval=15",
	"-o", "ServerAliveCountMax=4",
}

// SSHArgs: ssh <opções> host comando.
func SSHArgs(host, command string) []string {
	return append(append([]string{"ssh"}, sshOpts...), host, command)
}

// SSHCommand: o ssh como o rsync quer no -e.
func SSHCommand() string { return "ssh " + strings.Join(sshOpts, " ") }

// IsRemote: "host:/pasta" (e não um caminho local com ":" no nome nem
// um caminho do Windows, C:\ ou C:/).
func IsRemote(p string) bool {
	if isDrive(p) {
		return false
	}
	i := strings.Index(p, ":")
	return i > 0 && !strings.ContainsAny(p[:i], "/\\")
}

// Quote pra montar comando remoto com caminho que tem espaço ou aspas.
func Quote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

// FirstLine: a primeira linha da saída (ou o erro), pra mensagem curta.
func FirstLine(out string, err error) string {
	if s := strings.TrimSpace(out); s != "" {
		return strings.SplitN(s, "\n", 2)[0]
	}
	if err == nil {
		return ""
	}
	return err.Error()
}

// isDrive: letra de unidade seguida de barra (C:\pasta, c:/pasta).
func isDrive(p string) bool {
	if len(p) < 3 || p[1] != ':' || (p[2] != '\\' && p[2] != '/') {
		return false
	}
	c := p[0] | 0x20
	return c >= 'a' && c <= 'z'
}
