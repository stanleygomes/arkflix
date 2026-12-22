package store

import (
	"fmt"
	"strings"
	"time"
)

// TimeFormat é como toda data vai pro banco: UTC, sempre com 9 casas. Com
// largura fixa a ordem do texto é a do tempo (no RFC3339Nano, que corta os
// zeros, "10:00:00Z" ficava depois de "10:00:00.5Z").
const TimeFormat = "2006-01-02T15:04:05.000000000Z"

// Stamp formata t no TimeFormat.
func Stamp(t time.Time) string { return t.UTC().Format(TimeFormat) }

// NormalizeStampsSQL reescreve no TimeFormat as datas já gravadas nas
// colunas (RFC3339Nano em UTC ou o CURRENT_TIMESTAMP do SQLite). O que não
// tem cara de data fica como está. Pra migração de cada pacote.
func NormalizeStampsSQL(table string, cols ...string) string {
	const day = `[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]`
	const clock = `[0-9][0-9]:[0-9][0-9]:[0-9][0-9]`
	var b strings.Builder
	for _, c := range cols {
		// "AAAA-MM-DD HH:MM:SS" (CURRENT_TIMESTAMP, já UTC) ou "...THH:MM:SSZ"
		whole := fmt.Sprintf(`substr(%[1]s,1,10)||'T'||substr(%[1]s,12,8)||'.000000000Z'`, c)
		// "...THH:MM:SS.fZ" com 1 a 9 casas: completa com zeros
		frac := fmt.Sprintf(`substr(%[1]s,1,19)||'.'||substr(substr(%[1]s,21,length(%[1]s)-21)||'000000000',1,9)||'Z'`, c)
		fmt.Fprintf(&b, `UPDATE %[1]s SET %[2]s = CASE
  WHEN %[2]s GLOB '%[3]s[T ]%[4]s' OR %[2]s GLOB '%[3]sT%[4]sZ' THEN %[5]s
  WHEN %[2]s GLOB '%[3]sT%[4]s.[0-9]*Z' AND length(%[2]s) BETWEEN 22 AND 30
    AND substr(%[2]s,21,length(%[2]s)-21) NOT GLOB '*[^0-9]*' THEN %[6]s
  ELSE %[2]s END
WHERE %[2]s IS NOT NULL;
`, table, c, day, clock, whole, frac)
	}
	return b.String()
}
