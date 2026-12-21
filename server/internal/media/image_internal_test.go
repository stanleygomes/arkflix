package media

import "testing"

// As rotas de imagem do Jellyfin não pedem login: sem teto, fillWidth=60000
// aloca gigabytes e derruba o servidor.
func TestNormalizeClampsSize(t *testing.T) {
	o := normalize(ImageOpts{MaxWidth: 60000, MaxHeight: -5, Width: 60000, Height: 60000}, "capa.jpg")
	if o.MaxWidth != maxImageSide || o.MaxHeight != 0 || o.Width != maxImageSide || o.Height != maxImageSide {
		t.Fatalf("sem teto: %+v", o)
	}
	if o := normalize(ImageOpts{Width: 300, Height: 450}, "capa.jpg"); o.Width != 300 || o.Height != 450 {
		t.Fatalf("tamanho normal mudou: %+v", o)
	}
}
