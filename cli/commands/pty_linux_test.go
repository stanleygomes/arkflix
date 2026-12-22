package commands

import (
	"os"
	"strconv"
	"testing"
	"time"

	"golang.org/x/sys/unix"

	"github.com/stanleygomes/arkflix/cli/internal/app"
	"github.com/stanleygomes/arkflix/cli/internal/config"
)

// openPTY: um pseudo-terminal (mestre, escravo), pra testar o que só acontece
// num terminal de verdade (sem precisar de um). O que se escreve no mestre
// chega no escravo como digitado.
func openPTY(t *testing.T) (*os.File, *os.File) {
	t.Helper()
	master, err := os.OpenFile("/dev/ptmx", os.O_RDWR, 0)
	if err != nil {
		t.Skip("sem /dev/ptmx:", err)
	}
	t.Cleanup(func() { master.Close() })
	fd := int(master.Fd())
	if err := unix.IoctlSetPointerInt(fd, unix.TIOCSPTLCK, 0); err != nil {
		t.Skip("unlockpt:", err)
	}
	n, err := unix.IoctlGetInt(fd, unix.TIOCGPTN)
	if err != nil {
		t.Skip("ptsname:", err)
	}
	slave, err := os.OpenFile("/dev/pts/"+strconv.Itoa(n), os.O_RDWR|unix.O_NOCTTY, 0)
	if err != nil {
		t.Skip("pts:", err)
	}
	t.Cleanup(func() { slave.Close() })
	return master, slave
}

// Com --json nada pergunta, nem com o stdin num terminal.
func TestJSONNeverPromptsInTerminal(t *testing.T) {
	for _, args := range [][]string{
		{"sync", "--json"},               // sem config: abriria o assistente
		{"config", "--json"},             // o assistente
		{"server", "password", "--json"}, // a senha nova
	} {
		var c *config.Config
		if args[0] == "server" {
			c = &config.Config{SSH: "host"}
		}
		a, _, _, errb := newApp(t, c)
		master, slave := openPTY(t)
		a.Stdin = slave
		if args[0] == "server" {
			master.Write([]byte("senha-nova-boa\n")) // lida da entrada, sem formulário
		}
		done := make(chan int, 1)
		go func() { done <- Execute(a, args) }()
		select {
		case code := <-done:
			if (code == app.ExitOK) != (args[0] == "server") {
				t.Errorf("%v: exit %d: %s", args, code, errb)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%v: ficou perguntando com --json: %s", args, errb)
		}
	}
}
