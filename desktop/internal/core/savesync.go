package core

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
)

// Última sincronização de saves com o servidor, por jogo (sync.json do
// perfil). É o que separa "o servidor está mais novo" de "conflito".
// O envio que falhou (sem rede) fica em sync-pending.json: desde quando há
// saves por subir. O próximo envio manda desde ali, não só a sessão nova.
var syncMu sync.Mutex

func (u *user) syncFile() string    { return filepath.Join(u.dir, "sync.json") }
func (u *user) pendingFile() string { return filepath.Join(u.dir, "sync-pending.json") }

func readSyncMap(file string) map[string]int64 {
	out := map[string]int64{}
	if b, err := os.ReadFile(file); err == nil {
		json.Unmarshal(b, &out)
	}
	return out
}

func writeSyncMap(file string, m map[string]int64) {
	if len(m) == 0 {
		os.Remove(file)
		return
	}
	if b, err := json.Marshal(m); err == nil {
		os.WriteFile(file, b, 0o644)
	}
}

func (u *user) syncLog() map[string]int64 { return readSyncMap(u.syncFile()) }

func (u *user) lastSync(game string) int64 {
	syncMu.Lock()
	defer syncMu.Unlock()
	return u.syncLog()[game]
}

func (u *user) setSync(game string, at int64) {
	syncMu.Lock()
	defer syncMu.Unlock()
	log := u.syncLog()
	log[game] = at
	writeSyncMap(u.syncFile(), log)
}

// pushSince: desde quando enviar os saves do jogo (o começo da sessão, ou o
// de um envio que falhou antes, o que for mais antigo).
func (u *user) pushSince(game string, session int64) int64 {
	syncMu.Lock()
	defer syncMu.Unlock()
	if p := readSyncMap(u.pendingFile())[game]; p > 0 && p < session {
		return p
	}
	return session
}

// setPending marca (since > 0) ou limpa (0) o envio pendente do jogo.
func (u *user) setPending(game string, since int64) {
	syncMu.Lock()
	defer syncMu.Unlock()
	m := readSyncMap(u.pendingFile())
	if since > 0 {
		m[game] = since
	} else {
		delete(m, game)
	}
	writeSyncMap(u.pendingFile(), m)
}
