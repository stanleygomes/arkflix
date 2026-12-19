package ui

import (
	"fmt"
	"io"
	"time"
)

// Spinner gira no stderr enquanto algo demora (só em terminal), com as
// cores da paleta passando de um quadro pro outro.
type Spinner struct {
	stop, done chan struct{}
	w          io.Writer
	s          Style
}

// Spin começa a girar com o texto; End troca a linha pelo resultado.
func (s Style) Spin(w io.Writer, text string) *Spinner {
	sp := &Spinner{stop: make(chan struct{}), done: make(chan struct{}), w: w, s: s}
	if !s.On || !IsTerminal(w) {
		fmt.Fprintf(w, "… %s\n", text)
		close(sp.done)
		return sp
	}
	frames := []string{"⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"}
	c := s.Colors()
	colored := s.gradient(append(append([]string{}, frames...), frames...), c.Accent, c.Moss)
	go func() {
		defer close(sp.done)
		tick := time.NewTicker(80 * time.Millisecond)
		defer tick.Stop()
		for i := 0; ; i++ {
			// vai e volta no gradiente
			j := i % (2 * len(frames))
			fmt.Fprintf(w, "\r%s %s", colored[j], text)
			select {
			case <-sp.stop:
				fmt.Fprint(w, "\r\033[K")
				return
			case <-tick.C:
			}
		}
	}()
	return sp
}

// End para o spinner e escreve ✔/✘ + mensagem.
func (sp *Spinner) End(ok bool, msg string) {
	select {
	case <-sp.stop:
	default:
		close(sp.stop)
	}
	<-sp.done
	mark := sp.s.Green("✔")
	if !ok {
		mark = sp.s.Red("✘")
	}
	fmt.Fprintf(sp.w, "%s %s\n", mark, msg)
}
