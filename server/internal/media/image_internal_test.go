package media

import (
	"image"
	"testing"
)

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

// Só a largura (ou só a altura) pedida: o outro lado sai da proporção e
// também tem teto, senão uma imagem estreita e alta vira gigabytes.
func TestResizeClampsDerivedSide(t *testing.T) {
	tall := image.NewRGBA(image.Rect(0, 0, 4, 400))
	wide := image.NewRGBA(image.Rect(0, 0, 400, 4))
	for img, o := range map[*image.RGBA]ImageOpts{tall: {Width: 100}, wide: {Height: 100}} {
		b := resize(img, o).Bounds()
		if b.Dx() > maxImageSide || b.Dy() > maxImageSide {
			t.Fatalf("%+v: %v", o, b)
		}
	}
	if b := resize(tall, ImageOpts{Height: 200}).Bounds(); b.Dx() != 2 || b.Dy() != 200 {
		t.Fatalf("proporção: %v", b)
	}
}
