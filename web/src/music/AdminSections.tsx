// Administração do Navidrome (API nativa, só admin): servidor, usuários e players.

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, LoaderCircle, Pencil, Plus, ShieldCheck, Trash } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  createNdUser,
  deleteNdUser,
  deletePlayer,
  getLibraries,
  getNdUsers,
  getPlayers,
  getServerVersion,
  getSession,
  getTranscodings,
  MusicError,
  plural,
  updateNdUser,
  updatePlayer,
  type NdPlayer,
  type NdUser,
} from './api'
import { confirmAction, Modal } from './manage'
import { toast } from './toast'
import { ErrorBox, RowSkeletons } from './ui'

const errText = (err: unknown, fallback: string) => (err instanceof MusicError && err.message ? err.message : fallback)

function ago(iso?: string): string {
  if (!iso || iso.startsWith('0001')) return 'nunca'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'agora'
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  if (s < 86400 * 30) return `há ${Math.floor(s / 86400)} d`
  return new Date(iso).toLocaleDateString('pt-BR')
}

function bytes(n?: number): string {
  if (!n) return '—'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let i = 0
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toLocaleString('pt-BR', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`
}

/** Sessão antiga (antes da administração) não tem o JWT: pede pra entrar de novo. */
export function NeedsRelogin({ children }: { children: ReactNode }) {
  if (getSession()?.jwt) return <>{children}</>
  return (
    <div className="am-panel">
      <p className="m-0 text-[15px] text-text">Pra administrar, saia e entre de novo: sua sessão é de antes dessa função.</p>
    </div>
  )
}

function Head({ title, kicker, action }: { title: string; kicker: string; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="am-kicker m-0">{kicker}</p>
        <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
      </div>
      {action}
    </header>
  )
}

// ---------- servidor ----------

export function ServerPanel() {
  const version = useQuery({ queryKey: ['music', 'admin', 'version'], queryFn: getServerVersion, staleTime: 10 * 60_000 })
  const libs = useQuery({ queryKey: ['music', 'admin', 'libraries'], queryFn: getLibraries })
  return (
    <section className="space-y-4">
      <Head title="Servidor" kicker="Navidrome" />
      {libs.isError && <ErrorBox error={libs.error} />}
      <div className="am-panel">
        <p className="m-0 text-[15px] text-soft">
          Versão <strong className="text-text">{version.data || '…'}</strong>
        </p>
        {(libs.data ?? []).map((l) => (
          <div key={l.id} className="space-y-3">
            <p className="m-0 font-display text-[22px] font-medium text-text">
              {l.name} <span className="font-mono text-[12px] font-normal text-soft">{l.path}</span>
            </p>
            <dl className="am-stats">
              <div>
                <dt>Músicas</dt>
                <dd>{l.totalSongs ?? 0}</dd>
              </div>
              <div>
                <dt>Álbuns</dt>
                <dd>{l.totalAlbums ?? 0}</dd>
              </div>
              <div>
                <dt>Artistas</dt>
                <dd>{l.totalArtists ?? 0}</dd>
              </div>
              <div>
                <dt>Espaço</dt>
                <dd>{bytes(l.totalSize)}</dd>
              </div>
              <div>
                <dt>Faltando</dt>
                <dd>{l.totalMissingFiles ?? 0}</dd>
              </div>
            </dl>
            <p className="m-0 text-[13px] text-soft">Última leitura {ago(l.lastScanAt)}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

// ---------- usuários ----------

export function UsersSection() {
  const qc = useQueryClient()
  const me = getSession()?.username
  const q = useQuery({ queryKey: ['music', 'admin', 'users'], queryFn: getNdUsers })
  const [dialog, setDialog] = useState<{ user?: NdUser } | null>(null)
  return (
    <section className="space-y-4">
      <Head
        title="Usuários"
        kicker="Quem entra no Navidrome"
        action={
          <button type="button" className="am-btn am-btn--ink" onClick={() => setDialog({})}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Novo usuário
          </button>
        }
      />
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <RowSkeletons count={2} />
      ) : (
        <ul className="am-panel list-none !p-2">
          {(q.data ?? []).map((u) => (
            <li key={u.id} className="am-row">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink font-display text-[18px] text-on-ink" aria-hidden="true">
                {(u.name || u.userName).slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="am-row__title m-0 truncate">
                  {u.name || u.userName} <span className="text-[13px] font-normal text-soft">@{u.userName}</span>
                  {u.userName === me && <span className="text-[13px] font-normal text-soft"> (você)</span>}
                </p>
                <p className="m-0 truncate text-[13px] text-soft">
                  {u.isAdmin ? 'Admin · ' : ''}último acesso {ago(u.lastAccessAt)}
                </p>
              </div>
              <button type="button" className="am-icon-btn text-soft" aria-label={`Editar ${u.userName}`} title="Editar" onClick={() => setDialog({ user: u })}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              {u.userName !== me && (
                <button
                  type="button"
                  className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                  aria-label={`Excluir ${u.userName}`}
                  title="Excluir"
                  onClick={() =>
                    confirmAction('Excluir usuário?', `${u.userName} perde o acesso, as playlists e os favoritos dele.`, 'Excluir', async () => {
                      await deleteNdUser(u.id)
                      void qc.invalidateQueries({ queryKey: ['music', 'admin', 'users'] })
                      toast(`${u.userName} excluído.`)
                    })
                  }
                >
                  <Trash className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog && <UserDialog user={dialog.user} self={dialog.user?.userName === me} onClose={() => setDialog(null)} />}
    </section>
  )
}

function UserDialog({ user, self, onClose }: { user?: NdUser; self: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [userName, setUserName] = useState(user?.userName ?? '')
  const [name, setName] = useState(user?.name ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [password, setPassword] = useState('')
  const [isAdmin, setAdmin] = useState(!!user?.isAdmin)
  const [busy, setBusy] = useState(false)
  const valid = user ? true : !!userName.trim() && password.length >= 1

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    try {
      if (user) await updateNdUser(user, { name: name.trim(), email: email.trim(), isAdmin, password: password || undefined })
      else await createNdUser({ userName: userName.trim(), name: name.trim() || userName.trim(), email: email.trim(), password, isAdmin })
      void qc.invalidateQueries({ queryKey: ['music', 'admin', 'users'] })
      toast(user ? (password ? 'Usuário e senha salvos.' : 'Usuário salvo.') : `${userName.trim()} criado.`)
      onClose()
    } catch (err) {
      toast(errText(err, 'Não deu pra salvar.'), 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title={user ? `Editar ${user.userName}` : 'Novo usuário'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        {!user && (
          <label className="grid gap-1.5">
            <span className="text-sm font-semibold text-text">Usuário (login)</span>
            <input className="input" value={userName} onChange={(e) => setUserName(e.target.value.replace(/\s/g, ''))} autoComplete="off" autoCapitalize="none" />
          </label>
        )}
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Email (opcional)</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="grid gap-1.5">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-text">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> {user ? 'Nova senha (vazio = mantém)' : 'Senha'}
          </span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          {self && password && <span className="text-[12px] text-soft">Trocando a sua: depois saia e entre com a nova.</span>}
        </label>
        <label className={`flex items-center justify-between gap-3 rounded-[10px] border border-outline bg-bg px-3 py-2.5 ${self ? 'opacity-50' : 'cursor-pointer'}`}>
          <span>
            <span className="flex items-center gap-1.5 text-sm font-semibold text-text">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Administrador
            </span>
            <span className="block text-[13px] text-soft">{self ? 'Não dá pra tirar de você mesmo.' : 'Gerencia usuários, players e a biblioteca.'}</span>
          </span>
          <input type="checkbox" className="am-switch" disabled={self} checked={isAdmin} onChange={(e) => setAdmin(e.target.checked)} />
        </label>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !valid}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {user ? 'Salvar' : 'Criar'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------- players (dispositivos) ----------

const BITRATES = [0, 64, 96, 128, 160, 192, 256, 320]

export function PlayersSection() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['music', 'admin', 'players'], queryFn: getPlayers })
  const tr = useQuery({ queryKey: ['music', 'admin', 'transcodings'], queryFn: getTranscodings, staleTime: 10 * 60_000 })
  const [editing, setEditing] = useState<NdPlayer | null>(null)
  return (
    <section className="space-y-4">
      <Head title="Dispositivos" kicker={`${plural(q.data?.length ?? 0, 'player', 'players')} que já tocaram`} />
      <p className="m-0 -mt-2 text-sm text-soft">Cada app ou navegador que usou o Navidrome. Dá pra limitar a qualidade (economiza dados) ou remover.</p>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <RowSkeletons count={4} />
      ) : (
        <ul className="am-panel list-none !p-2">
          {(q.data ?? []).map((p) => (
            <li key={p.id} className="am-row">
              <div className="min-w-0 flex-1">
                <p className="am-row__title m-0 truncate">{p.name}</p>
                <p className="m-0 truncate text-[13px] text-soft">
                  {p.userName} · {ago(p.lastSeen)}
                  {p.maxBitRate ? ` · máx. ${p.maxBitRate} kbps` : ''}
                  {p.ip ? ` · ${p.ip}` : ''}
                </p>
              </div>
              <button type="button" className="am-icon-btn text-soft" aria-label={`Ajustar ${p.name}`} title="Qualidade" onClick={() => setEditing(p)}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                aria-label={`Remover ${p.name}`}
                title="Remover"
                onClick={() =>
                  confirmAction('Remover dispositivo?', `${p.name} some da lista (volta se o app tocar de novo).`, 'Remover', async () => {
                    await deletePlayer(p.id)
                    void qc.invalidateQueries({ queryKey: ['music', 'admin', 'players'] })
                    toast('Dispositivo removido.')
                  })
                }
              >
                <Trash className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <PlayerDialog player={editing} transcodings={tr.data ?? []} onClose={() => setEditing(null)} />}
    </section>
  )
}

function PlayerDialog({ player, transcodings, onClose }: { player: NdPlayer; transcodings: Array<{ id: string; name: string; targetFormat: string }>; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(player.name)
  const [maxBitRate, setMax] = useState(player.maxBitRate ?? 0)
  const [transcodingId, setTr] = useState(player.transcodingId ?? '')
  const [scrobble, setScrobble] = useState(player.scrobbleEnabled !== false)
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Ajustar dispositivo" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await updatePlayer({ ...player, name, maxBitRate, transcodingId, scrobbleEnabled: scrobble })
            void qc.invalidateQueries({ queryKey: ['music', 'admin', 'players'] })
            toast('Dispositivo salvo.')
            onClose()
          } catch (err) {
            toast(errText(err, 'Não deu pra salvar.'), 'error')
            setBusy(false)
          }
        }}
      >
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Qualidade máxima</span>
          <select className="input" value={maxBitRate} onChange={(e) => setMax(Number(e.target.value))}>
            {BITRATES.map((b) => (
              <option key={b} value={b}>
                {b ? `${b} kbps` : 'Original (sem limite)'}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Converter pra</span>
          <select className="input" value={transcodingId} onChange={(e) => setTr(e.target.value)}>
            <option value="">Formato original</option>
            {transcodings.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.targetFormat})
              </option>
            ))}
          </select>
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-outline bg-bg px-3 py-2.5">
          <span className="text-sm font-semibold text-text">Contar reproduções (scrobble)</span>
          <input type="checkbox" className="am-switch" checked={scrobble} onChange={(e) => setScrobble(e.target.checked)} />
        </label>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy}>
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  )
}
