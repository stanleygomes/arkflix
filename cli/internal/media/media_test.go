package media

import "testing"

func TestCleanName(t *testing.T) {
	cases := map[string]string{
		"Filme Dublado [dQw4w9WgXcQ]": "Filme",
		"Show - @canal (2)":           "Show",
		"Moana.Dublado.2016":          "Moana 2016",
		"Título：Parte 2":              "Título - Parte 2",
		"Nada  pra   limpar":          "Nada pra limpar",
		"O Natal Mágico de Franklin ｜ Filme Infantil Completo em Português de Portugal": "O Natal Mágico de Franklin",
		"Moana - Filme Completo Dublado [dQw4w9WgXcQ]":                                  "Moana",
	}
	for in, want := range cases {
		if got := CleanName(in); got != want {
			t.Errorf("CleanName(%q) = %q, quer %q", in, got, want)
		}
	}
}

func TestParseAndRules(t *testing.T) {
	ok := Parse([]byte(`{"format":{"duration":"62.5"},"streams":[
		{"codec_type":"video","codec_name":"h264","profile":"High","level":41,"pix_fmt":"yuv420p","height":1080},
		{"codec_type":"audio","codec_name":"aac","profile":"LC","channels":2}]}`))
	if ok.Duration != 62.5 || !ok.VideoOK() || !ok.AudioOK() || !ok.Compatible("a.mp4") || ok.Compatible("a.mkv") {
		t.Fatalf("1080p h264 + aac estéreo devia ser compatível: %+v", ok)
	}
	if got := ok.VideoArgs(); got[1] != "copy" {
		t.Errorf("vídeo no padrão devia copiar: %v", got)
	}
	bad := Parse([]byte(`{"streams":[
		{"codec_type":"video","codec_name":"hevc","height":2160,"pix_fmt":"yuv420p10le"},
		{"codec_type":"audio","codec_name":"aac","profile":"LC","channels":6}]}`))
	if bad.VideoOK() || bad.AudioOK() {
		t.Fatalf("hevc 4K e 5.1 não são compatíveis: %+v", bad)
	}
	if got := bad.VideoArgs(); got[0] != "-vf" || got[1] != "scale=-2:1080" {
		t.Errorf("4K devia reduzir pra 1080p: %v", got)
	}
	if got := bad.AudioArgs(); got[len(got)-1] != "2" {
		t.Errorf("5.1 devia virar estéreo: %v", got)
	}
	if empty := Parse([]byte("lixo")); empty.VCodec != "desconhecido" {
		t.Errorf("JSON inválido devia dar desconhecido: %+v", empty)
	}
}

func TestFormat(t *testing.T) {
	if got := HumanSize(1536); got != "1.5 KB" {
		t.Errorf("HumanSize = %q", got)
	}
	if got := FmtTime(3725); got != "01:02:05" {
		t.Errorf("FmtTime = %q", got)
	}
	if !IsURL("https://x") || IsURL("arquivo.mkv") {
		t.Error("IsURL")
	}
}
