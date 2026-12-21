package admin

import (
	"log/slog"
	"net/http"
	"regexp"
	"sort"

	"github.com/stanleygomes/arkflix/server/internal/auth"
)

// castEvent é o que o app manda do lado do Chromecast (o servidor não vê a
// conversa entre o celular e a TV: sessão, erro do loadMedia, IDLE/ERROR).
type castEvent struct {
	Event  string         `json:"event"`
	ItemID string         `json:"itemId"`
	Data   map[string]any `json:"data"`
}

const (
	castLogMaxFields = 24
	castLogMaxValue  = 400
)

// tokens que possam vir dentro de uma URL no data (mediaPath etc.)
var castSecret = regexp.MustCompile(`(?i)((?:api_key|token|x-emby-token)=)[^&\s"]+`)

// POST /cast/log
func (a *api) castLog(w http.ResponseWriter, r *http.Request, u *auth.User) {
	var e castEvent
	if !readJSON(w, r, &e) {
		return
	}
	attrs := []any{"user", u.Name, "event", clip(e.Event), "item", clip(e.ItemID)}
	keys := make([]string, 0, len(e.Data))
	for k := range e.Data {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	if len(keys) > castLogMaxFields {
		keys = keys[:castLogMaxFields]
	}
	for _, k := range keys {
		// com prefixo: sem ele o app escolhia chaves como "user" e "level" na linha do log
		attrs = append(attrs, "data."+clip(k), castValue(e.Data[k]))
	}
	attrs = append(attrs, "ua", clip(r.UserAgent()))
	if e.Event == "load-failed" || e.Event == "session-failed" || e.Event == "idle-error" {
		slog.Warn("cast: app", attrs...)
	} else {
		slog.Info("cast: app", attrs...)
	}
	w.WriteHeader(http.StatusNoContent)
}

func castValue(v any) any {
	switch x := v.(type) {
	case string:
		return clip(x)
	case float64, bool, nil:
		return x
	default:
		return clip(slogString(x))
	}
}

func slogString(v any) string { return slog.AnyValue(v).String() }

func clip(s string) string {
	s = castSecret.ReplaceAllString(s, "${1}***")
	if len(s) > castLogMaxValue {
		return s[:castLogMaxValue] + "…"
	}
	return s
}
