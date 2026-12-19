// Command arkflix é a CLI sozinha, sem o app desktop: pra máquina que só
// manda mídia pro servidor (ou pro próprio servidor). Go puro, sem cgo.
// Com o app instalado, o binário dele já traz esta mesma CLI.
package main

import (
	"os"

	"github.com/stanleygomes/arkflix/cli"
)

// version: trocada no build (-ldflags "-X main.version=vX.Y.Z").
var version = "dev"

func main() { os.Exit(cli.RunStandalone(os.Args[1:], version)) }
