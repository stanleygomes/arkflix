package run

import "testing"

func TestHelpers(t *testing.T) {
	if !IsRemote("host:/x") || IsRemote("/a:b") || IsRemote(":x") {
		t.Error("IsRemote")
	}
	if Quote("it's") != `'it'\''s'` {
		t.Error("Quote")
	}
	args := SSHArgs("h", "true")
	if args[0] != "ssh" || args[len(args)-2] != "h" || args[len(args)-1] != "true" {
		t.Errorf("SSHArgs = %v", args)
	}
}

func TestIsRemoteWindowsDrive(t *testing.T) {
	for _, p := range []string{`C:\Users\x`, `c:/media`, `D:\`} {
		if IsRemote(p) {
			t.Errorf("IsRemote(%q) = true, é caminho do Windows", p)
		}
	}
	if !IsRemote("cd:/x") {
		t.Error("host de 2 letras continua remoto")
	}
	if !IsRemote("h:pasta") {
		t.Error("host de 1 letra sem barra continua remoto")
	}
}
