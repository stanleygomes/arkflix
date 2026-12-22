package media

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/binary"
	"hash/crc32"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// pngChunk monta um pedaço do PNG com o CRC certo.
func pngChunk(kind string, data []byte) []byte {
	var b bytes.Buffer
	binary.Write(&b, binary.BigEndian, uint32(len(data)))
	b.WriteString(kind)
	b.Write(data)
	binary.Write(&b, binary.BigEndian, crc32.ChecksumIEEE(append([]byte(kind), data...)))
	return b.Bytes()
}

// bigPNG: arquivo de poucos bytes que diz ter w×h pixels (cinza, 8 bits).
func bigPNG(w, h uint32) []byte {
	var b bytes.Buffer
	b.WriteString("\x89PNG\r\n\x1a\n")
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 0 // 8 bits, cinza
	b.Write(pngChunk("IHDR", ihdr))
	var z bytes.Buffer
	zw := zlib.NewWriter(&z)
	zw.Write(make([]byte, 1+w)) // uma linha só
	zw.Close()
	b.Write(pngChunk("IDAT", z.Bytes()))
	b.Write(pngChunk("IEND", nil))
	return b.Bytes()
}

// Uma imagem de 20000×20000 no disco (poucos bytes) não pode alocar a
// imagem inteira: o cabeçalho é lido antes e passa do teto de pixels.
func TestDecodeRejectsHugeImage(t *testing.T) {
	file := filepath.Join(t.TempDir(), "bomba.png")
	if err := os.WriteFile(file, bigPNG(20000, 20000), 0o644); err != nil {
		t.Fatal(err)
	}
	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	_, err := (&Media{}).decode(context.Background(), "bomba.png", file)
	runtime.ReadMemStats(&after)
	if err == nil {
		t.Error("decodificou a imagem gigante")
	}
	if got := after.TotalAlloc - before.TotalAlloc; got > 32<<20 {
		t.Errorf("alocou %d MB antes de recusar", got>>20)
	}
	// imagem normal continua passando
	ok := filepath.Join(t.TempDir(), "ok.png")
	os.WriteFile(ok, bigPNG(300, 1), 0o644)
	if img, err := (&Media{}).decode(context.Background(), "ok.png", ok); err != nil || img.Bounds().Dx() != 300 {
		t.Errorf("imagem normal: %v", err)
	}
}
