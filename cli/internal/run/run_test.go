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
