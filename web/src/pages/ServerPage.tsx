import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { Shell } from '../components/Shell'
import {
  createArkUser,
  deleteArkUser,
  getArkHidden,
  getArkStatus,
  getArkUsers,
  patchArkUser,
  purgeArkHidden,
  restoreArkHidden,
  startArkScan,
} from '../lib/ark'
import { useArk } from '../lib/useArk'

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR') : 'nunca')
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Falha.')
const BTN = 'min-h-[40px] rounded-[10px] border border-outline bg-card px-3.5 text-sm font-semibold text-text cursor-pointer hover:border-control disabled:opacity-50'
const DANGER = `${BTN} !text-[var(--danger)]`
const INPUT = 'h-[40px] rounded-[10px] border border-outline bg-card/55 px-3 text-[15px] text-text outline-none focus:border-accent'

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="m-0 font-display text-[22px] font-semibold">{title}</h2>
      {hint && <p className="mt-1 mb-0 text-sm text-soft">{hint}</p>}
      <div className="mt-3 rounded-[14px] border border-outline bg-card p-4">{children}</div>
    </section>
  )
}

function Problem({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="m-0 mb-2 text-sm text-[var(--danger)]">
      {msg(error)}
    </p>
  ) : null
}

function StatusSection() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['ark', 'status'], queryFn: getArkStatus, refetchInterval: (s) => (s.state.data?.scan.running ? 2000 : 30_000) })
  const scan = useMutation({ mutationFn: startArkScan, onSuccess: () => qc.invalidateQueries({ queryKey: ['ark', 'status'] }) })
  const s = q.data
  return (
    <Section title="Servidor" hint={s ? `arkflix-server ${s.version}${s.writable ? ' · pode escrever na mídia' : ' · só leitura'}` : undefined}>
      <Problem error={q.error ?? scan.error} />
      {!s ? (
        q.isError ? null : <p className="m-0 text-soft">Carregando…</p>
      ) : (
        <>
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {s.libraries.map((l) => (
              <li key={l.id} className="rounded-[10px] border border-outline px-3 py-2">
                <strong>{l.name}</strong>: {l.count}
                {l.episodes != null && ` · ${l.episodes} episódios`}
                {l.albums != null && ` · ${l.albums} álbuns`}
                {l.platforms != null && ` · ${l.platforms} consoles`}
                {!l.online && <span className="text-[var(--danger)]"> · pasta fora do ar</span>}
              </li>
            ))}
          </ul>
          <p className="mt-3 mb-2 text-sm text-soft">
            {s.scan.running ? 'Escaneando…' : `Último scan: ${when(s.scan.finishedAt)}${s.scan.error ? ` (erro: ${s.scan.error})` : ''}`}
            {s.metadata.enabled && ` · metadados: ${s.metadata.running ? `buscando (${s.metadata.pending} na fila)` : 'em dia'}`}
          </p>
          <button type="button" className={BTN} disabled={s.scan.running || scan.isPending} onClick={() => scan.mutate()}>
            Escanear agora
          </button>
          {s.sessions.length > 0 && (
            <p className="mt-3 mb-0 text-sm text-soft">Conectados agora: {s.sessions.map((x) => `${x.user} (${x.client || x.device})`).join(', ')}</p>
          )}
        </>
      )}
    </Section>
  )
}

function UsersSection() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['ark', 'users'], queryFn: getArkUsers })
  const refresh = () => qc.invalidateQueries({ queryKey: ['ark', 'users'] })
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [admin, setAdmin] = useState(false)
  const create = useMutation({
    mutationFn: () => createArkUser({ name: name.trim(), password, admin }),
    onSuccess: () => {
      setName('')
      setPassword('')
      setAdmin(false)
      void refresh()
    },
  })
  const toggle = useMutation({ mutationFn: (u: { id: string; admin: boolean }) => patchArkUser(u.id, { admin: u.admin }), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: string) => deleteArkUser(id), onSuccess: refresh })
  const reset = useMutation({ mutationFn: (u: { id: string; password: string }) => patchArkUser(u.id, { password: u.password }) })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim() && password) create.mutate()
  }
  return (
    <Section title="Usuários" hint="Uma conta abre Music, Games e Cinema.">
      <Problem error={q.error ?? create.error ?? toggle.error ?? remove.error ?? reset.error} />
      <ul className="m-0 list-none p-0">
        {q.data?.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-2 border-b border-outline py-2 last:border-0">
            <span className="min-w-[8ch] flex-1">
              <strong>{u.name}</strong> {u.admin && <span className="text-sm text-soft">· admin</span>}
              <span className="block text-[13px] text-soft">Último acesso: {when(u.lastLogin)}</span>
            </span>
            <button type="button" className={BTN} onClick={() => toggle.mutate({ id: u.id, admin: !u.admin })}>
              {u.admin ? 'Tirar admin' : 'Tornar admin'}
            </button>
            <button
              type="button"
              className={BTN}
              onClick={() => {
                const p = window.prompt(`Nova senha de ${u.name}`)
                if (p) reset.mutate({ id: u.id, password: p })
              }}
            >
              Trocar senha
            </button>
            <button
              type="button"
              className={DANGER}
              onClick={() => {
                if (window.confirm(`Apagar o usuário ${u.name}?`)) remove.mutate(u.id)
              }}
            >
              Apagar
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-2" aria-label="Novo usuário">
        <label className="grid gap-1 text-sm">
          Usuário
          <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        <label className="grid gap-1 text-sm">
          Senha
          <input className={INPUT} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="flex min-h-[40px] items-center gap-2 text-sm">
          <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> Admin
        </label>
        <button type="submit" className={BTN} disabled={create.isPending || !name.trim() || !password}>
          Criar usuário
        </button>
      </form>
    </Section>
  )
}

function HiddenSection() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['ark', 'hidden'], queryFn: getArkHidden })
  const refresh = () => qc.invalidateQueries({ queryKey: ['ark'] })
  const restore = useMutation({ mutationFn: (id: string) => restoreArkHidden(id), onSuccess: refresh })
  const purge = useMutation({ mutationFn: (id: string) => purgeArkHidden(id), onSuccess: refresh })
  const writable = q.data?.writable ?? false
  return (
    <Section title="Escondidos" hint="Itens tirados da biblioteca, mas ainda no disco. Restaurar devolve pro lugar de origem; apagar remove de vez.">
      <Problem error={q.error ?? restore.error ?? purge.error} />
      {q.data && !q.data.items.length && <p className="m-0 text-soft">Nada escondido.</p>}
      {!writable && q.data && <p className="m-0 mb-2 text-sm text-soft">O servidor está em modo só leitura: restaurar e apagar ficam desligados.</p>}
      <ul className="m-0 list-none p-0">
        {q.data?.items.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center gap-2 border-b border-outline py-2 last:border-0">
            <span className="min-w-[8ch] flex-1">
              <strong>{h.name}</strong> <span className="text-sm text-soft">· {h.kind}</span>
              <span className="block text-[13px] text-soft">
                Escondido em {when(h.hiddenAt)} por {h.hiddenBy}
              </span>
            </span>
            <button type="button" className={BTN} disabled={!writable || restore.isPending} onClick={() => restore.mutate(h.id)}>
              Restaurar
            </button>
            <button
              type="button"
              className={DANGER}
              disabled={!writable || purge.isPending}
              onClick={() => {
                if (window.confirm(`Apagar “${h.name}” do disco de vez? Não tem volta.`)) purge.mutate(h.id)
              }}
            >
              Apagar de vez
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

/** Administração do arkflix-server, toda pela API própria (/api/v1). */
export function ServerPage() {
  const a = useArk()
  if (!a.loading && !a.isAdmin) return <Navigate to="/" replace />
  return (
    <Shell wide>
      <div className="pt-8">
        <h1 className="m-0 font-display text-[36px] font-medium tracking-tight">Servidor</h1>
        {a.isAdmin ? (
          <>
            <StatusSection />
            <UsersSection />
            <HiddenSection />
          </>
        ) : (
          <p className="text-soft">Carregando…</p>
        )}
      </div>
    </Shell>
  )
}
