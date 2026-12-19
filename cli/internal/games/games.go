// Package games descobre de que console é um jogo (pela extensão, pelo que
// tem dentro do zip/7z/rar ou pelo cabeçalho do CHD) e arruma o que o
// emulador do navegador não lê (.cue com caminho do Windows).
package games

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// romExts: extensão -> pasta do console (o nome que o servidor reconhece).
// Ambíguas (.bin, .iso, .7z) ficam de fora: subpasta ou --console resolvem.
var romExts = map[string]string{
	".nes": "nes", ".fds": "fds", ".sfc": "snes", ".smc": "snes",
	".gb": "gb", ".gbc": "gbc", ".gba": "gba",
	".n64": "n64", ".z64": "n64", ".v64": "n64", ".nds": "nds",
	".md": "genesis", ".gen": "genesis", ".smd": "genesis", ".32x": "sega32",
	".sms": "sms", ".gg": "gamegear", ".pce": "tg16", ".a26": "atari2600",
	".lnx": "lynx", ".ngp": "neo-geo-pocket", ".ngc": "neo-geo-pocket-color",
	".ws": "wonderswan", ".wsc": "wonderswan-color", ".vb": "virtualboy",
	".cue": "psx", ".chd": "psx", ".pbp": "psx",
}

// só por subpasta: o navegador não roda PS2, e o resto não tem extensão própria
var folderOnly = []string{"arcade", "neogeoaes", "psp", "ps2", "segacd"}

// Consoles: as pastas aceitas, em ordem alfabética.
func Consoles() []string {
	set := map[string]bool{}
	for _, c := range folderOnly {
		set[c] = true
	}
	for _, c := range romExts {
		set[c] = true
	}
	out := make([]string, 0, len(set))
	for c := range set {
		out = append(out, c)
	}
	sort.Strings(out)
	return out
}

// IsConsole: o nome é uma pasta de console aceita.
func IsConsole(name string) bool {
	for _, c := range Consoles() {
		if c == name {
			return true
		}
	}
	return false
}

// ByExt: o console pela extensão ("" se ela não diz).
func ByExt(name string) string { return romExts[strings.ToLower(filepath.Ext(name))] }

var (
	sevenZipMagic = []byte("7z\xbc\xaf\x27\x1c")
	rarMagic      = []byte("Rar!\x1a\x07")
	// imagem de disco dentro de zip também é extraída: o navegador não devia
	// descompactar 1 GB de PSP cada vez que o jogo abre
	discExts    = map[string]bool{".iso": true, ".cso": true, ".cue": true, ".bin": true, ".ecm": true, ".chd": true, ".pbp": true, ".gdi": true}
	unsupported = map[string]string{".gdi": "Dreamcast (.gdi): não roda no navegador"}
	catalogNum  = regexp.MustCompile(`^\d{3,5} - `)
	cueFile     = regexp.MustCompile(`(?i)^(\s*FILE\s+)"(.+)"(\s+\w+\s*)$`)
	pathSep     = regexp.MustCompile(`[\\/]`)
)

// IsPacked: 7z ou rar pelo conteúdo (os sites trocam a extensão).
func IsPacked(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	head := make([]byte, 6)
	n, _ := f.Read(head)
	head = head[:n]
	return bytes.Equal(head, sevenZipMagic) || bytes.HasPrefix(head, rarMagic)
}

// HasDisc: algum dos nomes é imagem de disco (zip assim é extraído antes).
func HasDisc(names []string) bool {
	for _, n := range names {
		if discExts[strings.ToLower(filepath.Ext(n))] {
			return true
		}
	}
	return false
}

// Parse7zList lê a listagem técnica do `7z l -slt`: blocos "Path = ..."
// separados por linha vazia; pasta tem "Attributes = D...".
func Parse7zList(out string) []string {
	var names []string
	current, dir := "", false
	for _, line := range append(strings.Split(out, "\n"), "") {
		line = strings.TrimRight(line, "\r")
		switch {
		case strings.HasPrefix(line, "Path = "):
			current = line[len("Path = "):]
		case strings.HasPrefix(line, "Attributes = "):
			dir = strings.HasPrefix(line[len("Attributes = "):], "D")
		case line == "" && current != "":
			if !dir {
				names = append(names, current)
			}
			current, dir = "", false
		}
	}
	return names
}

// ConsoleOf: o console pelos nomes de dentro (um só console, senão o motivo).
func ConsoleOf(names []string) (console, why string) {
	exts := map[string]bool{}
	for _, n := range names {
		exts[strings.ToLower(filepath.Ext(n))] = true
	}
	for ext, why := range unsupported {
		if exts[ext] {
			return "", why
		}
	}
	hits := map[string]bool{}
	for ext := range exts {
		if c, ok := romExts[ext]; ok {
			hits[c] = true
		}
	}
	list := make([]string, 0, len(hits))
	for c := range hits {
		list = append(list, c)
	}
	sort.Strings(list)
	switch len(list) {
	case 1:
		return list[0], ""
	case 0:
		return "", "sem jogo reconhecível dentro (arcade? use a subpasta arcade/)"
	}
	return "", "mistura consoles (" + strings.Join(list, ", ") + ")"
}

// ChdIsDVD: CHD v5 guarda o tipo nos metadados: "DVD " (PS2/PSP) ou CD (PS1).
func ChdIsDVD(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	head := make([]byte, 124)
	if n, _ := f.Read(head); n < 56 || string(head[:8]) != "MComprHD" || binary.BigEndian.Uint32(head[12:16]) != 5 {
		return false
	}
	meta := binary.BigEndian.Uint64(head[48:56])
	for hops := 0; meta != 0 && hops < 64; hops++ {
		entry := make([]byte, 16)
		if n, _ := f.ReadAt(entry, int64(meta)); n < 16 {
			return false
		}
		if string(entry[:4]) == "DVD " {
			return true
		}
		meta = binary.BigEndian.Uint64(entry[8:16])
	}
	return false
}

// FixCue deixa o FILE do .cue só com o nome do arquivo ao lado (tem cue com
// "F:\pasta\X.BIN"). Devolve se mudou algo.
func FixCue(cue string) (bool, error) {
	entries, err := os.ReadDir(filepath.Dir(cue))
	if err != nil {
		return false, err
	}
	here := map[string]string{}
	for _, e := range entries {
		here[strings.ToLower(e.Name())] = e.Name()
	}
	data, err := os.ReadFile(cue)
	if err != nil {
		return false, err
	}
	lines := strings.Split(strings.TrimRight(string(data), "\n"), "\n")
	changed := false
	for i, line := range lines {
		m := cueFile.FindStringSubmatch(strings.TrimRight(line, "\r"))
		if m == nil {
			continue
		}
		parts := pathSep.Split(m[2], -1)
		name := parts[len(parts)-1]
		if real, ok := here[strings.ToLower(name)]; ok {
			name = real
		}
		if name != m[2] {
			lines[i] = m[1] + `"` + name + `"` + m[3]
			changed = true
		}
	}
	if changed {
		err = os.WriteFile(cue, []byte(strings.Join(lines, "\n")+"\n"), 0o644)
	}
	return changed, err
}

// CleanCatalog tira o número de catálogo da frente ("1571 - LEGO Batman (USA).iso").
func CleanCatalog(name string) string { return catalogNum.ReplaceAllString(name, "") }
