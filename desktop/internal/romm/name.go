package romm

import (
	"runtime"
	"strings"
)

// goos: o sistema cujas regras de nome valem (trocado nos testes).
var goos = runtime.GOOS

// LocalName é o nome que um arquivo do servidor (fs_name, arquivo de um jogo
// com vários arquivos, save) ganha neste PC. No Windows, <>:"|?* e controles
// viram "_" (o ":" abriria um fluxo alternativo, ADS, em vez do arquivo),
// ponto e espaço no fim saem e nomes reservados (CON, NUL, COM1...) ganham
// "_" na frente. Nos outros sistemas fica igual. Aplicar de novo não muda
// nada: o jogo baixado continua casando com o id do servidor.
func LocalName(name string) string { return localName(goos, name) }

func localName(goos, name string) string {
	if goos != "windows" {
		return name
	}
	name = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"|?*`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimRight(name, ". ")
	if name == "" {
		return "_"
	}
	base, _, _ := strings.Cut(name, ".")
	if reserved(strings.TrimRight(base, " ")) {
		name = "_" + name
	}
	return name
}

// reserved: nome de dispositivo do Windows (com ou sem extensão).
func reserved(base string) bool {
	switch strings.ToUpper(base) {
	case "CON", "PRN", "AUX", "NUL":
		return true
	}
	if len(base) == 4 {
		up := strings.ToUpper(base[:3])
		return (up == "COM" || up == "LPT") && base[3] >= '1' && base[3] <= '9'
	}
	return false
}
