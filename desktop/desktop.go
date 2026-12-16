//go:build desktop

package main

import (
	"context"
	_ "embed"
	"io/fs"
	"log"
	"os/exec"
	goruntime "runtime"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
	"github.com/wailsapp/wails/v2/pkg/runtime"

	"github.com/stanleygomes/arkflix/desktop/internal/bt"
	"github.com/stanleygomes/arkflix/desktop/internal/core"
	"github.com/stanleygomes/arkflix/desktop/internal/gamepad"
	"github.com/stanleygomes/arkflix/desktop/internal/httpapi"
	"github.com/stanleygomes/arkflix/desktop/internal/launcher"
	"github.com/stanleygomes/arkflix/desktop/internal/settings"
)

// appIcon: ícone da janela (X11). No Wayland a doca usa o .desktop instalado
// pelo make (desktop-entry), que aponta pro mesmo PNG.
//
//go:embed assets/arkflix.png
var appIcon []byte

// window liga o core à janela do Wails. Antes do OnStartup não há contexto:
// eventos e chamadas de janela são ignorados.
type window struct {
	mu  sync.Mutex
	ctx context.Context
}

func (w *window) get() context.Context {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.ctx
}

// Emit manda o evento pro app web num nome só (arkflix:event), que ele
// escuta pelo runtime do Wails: SSE não passa pelo asset server em todo sistema.
func (w *window) Emit(name string, data any) {
	if ctx := w.get(); ctx != nil {
		runtime.EventsEmit(ctx, "arkflix:event", map[string]any{"name": name, "data": data})
	}
}

func (w *window) Hide() {
	if ctx := w.get(); ctx != nil {
		runtime.WindowHide(ctx)
	}
}

func (w *window) Show() {
	if ctx := w.get(); ctx != nil {
		runtime.WindowShow(ctx)
	}
}

func (w *window) ToggleFullscreen() {
	if ctx := w.get(); ctx != nil {
		if runtime.WindowIsFullscreen(ctx) {
			runtime.WindowUnfullscreen(ctx)
		} else {
			runtime.WindowFullscreen(ctx)
		}
	}
}

func (w *window) ToggleMaximise() {
	if ctx := w.get(); ctx != nil {
		runtime.WindowToggleMaximise(ctx)
	}
}

func (w *window) IsMaximised() bool {
	if ctx := w.get(); ctx != nil {
		return runtime.WindowIsMaximised(ctx)
	}
	return false
}

func (w *window) Minimize() {
	if ctx := w.get(); ctx != nil {
		runtime.WindowMinimise(ctx)
	}
}

func (w *window) IsFullscreen() bool {
	if ctx := w.get(); ctx != nil {
		return runtime.WindowIsFullscreen(ctx)
	}
	return false
}

func (w *window) Quit() {
	if ctx := w.get(); ctx != nil {
		runtime.Quit(ctx)
	}
}

// OpenFile abre no programa padrão do sistema, sem esperar.
func (w *window) OpenFile(path string) error {
	switch goruntime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", path).Start()
	case "darwin":
		return exec.Command("open", path).Start()
	}
	return exec.Command("xdg-open", path).Start()
}

func (w *window) PickFiles() ([]string, error) {
	ctx := w.get()
	if ctx == nil {
		return nil, nil
	}
	return runtime.OpenMultipleFilesDialog(ctx, runtime.OpenDialogOptions{
		Title: "Escolha ROMs pra importar",
		Filters: []runtime.FileFilter{
			{DisplayName: "ROMs e pacotes", Pattern: "*.zip;*.7z;*.rar;*.nes;*.sfc;*.smc;*.md;*.gen;*.bin;*.gb;*.gbc;*.z64;*.n64;*.v64;*.nds;*.cue;*.chd;*.pbp;*.m3u;*.iso;*.cso"},
			{DisplayName: "Todos os arquivos", Pattern: "*"},
		},
	})
}

func (w *window) PickAnyFiles(title string) ([]string, error) {
	ctx := w.get()
	if ctx == nil {
		return nil, nil
	}
	return runtime.OpenMultipleFilesDialog(ctx, runtime.OpenDialogOptions{Title: title})
}

func runDesktop(store *settings.Store, pads *gamepad.Manager, web fs.FS, smoke, fullscreen bool, emu launcher.Spec, blue bt.Backend) int {
	// janela maximizada por padrão; F11 e o menu de energia alternam a tela
	// cheia, e --fullscreen já abre assim
	start := options.Maximised
	if fullscreen {
		start = options.Fullscreen
	}
	win := &window{}
	svc, err := core.New(core.Options{Version: version, Mode: "desktop", Store: store, Pads: pads, Emitter: win, Window: win, MinPlay: minPlayDesktop, Cache: cacheDirDesktop(), Emulators: emu, Bluetooth: blue,
		Update: core.UpdateOptions{Check: !smoke}})
	if err != nil {
		log.Print(err)
		return 1
	}
	code := 0
	err = wails.Run(&options.App{
		Title:            "arkflix",
		Width:            1280,
		Height:           800,
		MinWidth:         960,
		MinHeight:        600,
		WindowStartState: start,
		// moldura do sistema: o app web não tem barra de título própria
		StartHidden:      smoke,
		BackgroundColour: &options.RGBA{R: 16, G: 14, B: 24, A: 255},
		// o app web e o núcleo (/api/call, /api/info, /media) pelo mesmo asset
		// server: a janela fala com o Go como o navegador fala com --web
		AssetServer: &assetserver.Options{Handler: httpapi.Handler(svc, httpapi.NewBroker(), httpapi.Options{Assets: web, Version: version})},
		Linux:       &linux.Options{ProgramName: "arkflix", Icon: appIcon},
		// atualização baixada instala ao fechar (nunca com o app aberto)
		OnShutdown: func(context.Context) { core.ApplyUpdateOnQuit(svc) },
		OnStartup: func(ctx context.Context) {
			win.mu.Lock()
			win.ctx = ctx
			win.mu.Unlock()
			if smoke {
				go func() {
					if !svc.WaitReady(45 * time.Second) {
						log.Print("smoke: a interface não ficou pronta em 45 s")
						code = 1
					} else {
						log.Print("smoke: interface pronta")
					}
					runtime.Quit(ctx)
				}()
			}
		},
	})
	if err != nil {
		log.Print(err)
		return 1
	}
	return code
}
