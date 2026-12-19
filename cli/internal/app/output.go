package app

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// Emit: com --json escreve v (ou raw, se vier) no stdout; senão, o texto.
func (a *App) Emit(v any, human func() string) error {
	if a.JSON {
		var out []byte
		if raw, ok := v.([]byte); ok {
			var buf bytes.Buffer
			if len(raw) == 0 {
				raw = []byte("{}")
			}
			if err := json.Indent(&buf, raw, "", "  "); err != nil {
				return err
			}
			out = buf.Bytes()
		} else {
			var err error
			if out, err = json.MarshalIndent(v, "", "  "); err != nil {
				return err
			}
		}
		_, err := fmt.Fprintln(a.Stdout, string(out))
		return err
	}
	if human == nil {
		return nil
	}
	if s := human(); s != "" {
		_, err := fmt.Fprintln(a.Stdout, s)
		return err
	}
	return nil
}

// ErrorJSON: o erro como o agente lê ({"error": "...", "exit": N}).
func ErrorJSON(msg string, exit int) string {
	b, _ := json.Marshal(map[string]any{"error": msg, "exit": exit})
	return string(b)
}
