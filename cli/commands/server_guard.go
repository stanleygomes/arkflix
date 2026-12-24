package commands

import (
	"fmt"
	"strings"

	"github.com/stanleygomes/arkflix/cli/internal/app"
)

// project: o -p do compose() (os contêineres dele levam esse label).
const project = "arkflix"

// stackContainers: os container_name fixos do infra/compose.yml. Outro
// contêiner com o mesmo nome faz o `compose up` falhar no meio da subida.
var stackContainers = []string{"arkflix-server", "arkflix-proxy"}

// guardOther: recusa subir se a máquina já roda esses contêineres fora do
// projeto do server up (outro compose, ou docker run). Antes de criar
// qualquer pasta ou arquivo, pra não deixar uma instalação pela metade.
func guardOther(a *app.App) error {
	format := `{{index .Config.Labels "com.docker.compose.project"}}|` +
		`{{index .Config.Labels "com.docker.compose.project.working_dir"}}`
	parts := make([]string, len(stackContainers))
	for i, c := range stackContainers {
		parts[i] = fmt.Sprintf("p=$(%sdocker inspect -f '%s' %s 2>/dev/null) && echo \"%s|$p\"",
			a.Sudo(), format, c, c)
	}
	out, err := a.SSH(strings.Join(parts, "; ")+"; true", "")
	if err != nil {
		return nil // sem docker ainda: nada rodando
	}
	return foreign(out)
}

// foreign: lê as linhas "contêiner|projeto|pasta" e acusa a primeira que não
// é do projeto do server up.
func foreign(out string) error {
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		f := strings.SplitN(line, "|", 3)
		if len(f) != 3 || f[1] == project {
			continue
		}
		where := "fora do Docker Compose (docker run)"
		if f[1] != "" {
			where = fmt.Sprintf("no compose %q, em %s", f[1], f[2])
		}
		return fmt.Errorf("já tem um %s rodando nessa máquina %s\n"+
			"   o server up não mexe nele: atualize por lá, ou pare e remova o contêiner antes", f[0], where)
	}
	return nil
}
