package library

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

// Um arquivo que trava o ffprobe não segura o scan: passou do tempo, é
// falha de probe daquele arquivo e o resto segue.
func TestProbeTimeout(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("script de shell")
	}
	bin := filepath.Join(t.TempDir(), "ffprobe")
	// o sleep é filho do shell e segura a saída aberta mesmo com o shell morto
	script := "#!/bin/sh\ncase \"$*\" in *trava*) sleep 30 ;; esac\necho '{\"format\":{\"duration\":\"1.5\"}}'\n"
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	old := probeTimeout
	probeTimeout = 300 * time.Millisecond
	t.Cleanup(func() { probeTimeout = old })

	start := time.Now()
	var warned []string
	got := probeAll(context.Background(), bin, []string{"/m/trava.mkv", "/m/ok.mkv"}, func(p string, err error) { warned = append(warned, p) })
	if d := time.Since(start); d > 10*time.Second {
		t.Fatalf("o ffprobe travado segurou %v", d)
	}
	if got["/m/trava.mkv"] != nil || len(warned) != 1 || warned[0] != "/m/trava.mkv" {
		t.Errorf("travado devia falhar: %v %v", got["/m/trava.mkv"], warned)
	}
	if p := got["/m/ok.mkv"]; p == nil || p.Duration != 1.5 {
		t.Errorf("o outro arquivo: %+v", p)
	}
}
