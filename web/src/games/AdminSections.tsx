// Administração do servidor (só admin): usuários, dispositivos, tokens, tarefas e auditoria.

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, LoaderCircle, Pencil, Play, Plus, Trash } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  createUser,
  deleteDevice,
  deleteUser,
  GamesError,
  getAudit,
  getClientTokens,
  getDevices,
  getSession,
  getTaskList,
  getUsers,
  revokeClientToken,
  runTask,
  updateUser,
  type GamesUser,
} from './api'
import { confirmAction } from './manage'
import { ErrorBox, GridSkeleton, Modal, toast } from './ui'

const errText = (err: unknown, fallback: string) => (err instanceof GamesError && err.message ? err.message : fallback)

function ago(iso?: string | null): string {
  if (!iso) return 'nunca'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'agora'
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  if (s < 86400 * 30) return `há ${Math.floor(s / 86400)} d`
  return new Date(iso).toLocaleDateString('pt-BR')
}

/** 403 numa sessão antiga = token sem os escopos novos: pede pra entrar de novo. */
function AdminError({ error }: { error: unknown }) {
  if (error instanceof GamesError && error.status === 403) {
    return (
      <div className="ag-window">
        <p className="m-0 text-[15px] text-text">Sua sessão é de antes da administração: saia e entre de novo pra liberar usuários e dispositivos.</p>
      </div>
    )
  }
  return <ErrorBox error={error} />
}

function Head({ title, kicker, action }: { title: string; kicker: string; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-1.5">
        <p className="ag-pixel ag-kicker m-0">{kicker}</p>
        <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
      </div>
      {action}
    </header>
  )
}

// só dois papéis
const ROLES: Array<[string, string]> = [
  ['user', 'Usuário (joga, salva, monta coleções)'],
  ['admin', 'Admin (tudo, inclusive usuários e varredura)'],
]

// ---------- usuários ----------

export function UsersSection() {
  const qc = useQueryClient()
  const me = getSession()?.username
  const q = useQuery({ queryKey: ['games', 'admin', 'users'], queryFn: getUsers, retry: false })
  const [dialog, setDialog] = useState<{ user?: GamesUser } | null>(null)
  return (
    <section className="space-y-4">
      <Head
        title="Usuários"
        kicker="PLAYERS"
        action={
          <button type="button" className="am-btn am-btn--ink" onClick={() => setDialog({})}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Novo usuário
          </button>
        }
      />
      {q.isError && <AdminError error={q.error} />}
      {q.isLoading && <GridSkeleton count={2} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {(q.data ?? []).map((u, i) => (
          <article key={u.id} className={`ag-window flex items-center gap-4 ${u.enabled ? '' : 'opacity-60'}`}>
            <span className="ag-player" aria-hidden="true">
              {i + 1}P
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-[17px] font-semibold text-text">
                {u.username} {u.username === me && <span className="text-[13px] font-normal text-soft">(você)</span>}
              </p>
              <p className="m-0 text-[13px] text-soft">
                {ROLES.find(([k]) => k === u.role)?.[1].split(' (')[0] ?? u.role}
                {u.enabled ? '' : ' · desativado'} · ativo {ago(u.last_active)}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <button type="button" className="am-icon-btn text-soft" aria-label={`Editar ${u.username}`} title="Editar" onClick={() => setDialog({ user: u })}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              {u.username !== me && (
                <button
                  type="button"
                  className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                  aria-label={`Excluir ${u.username}`}
                  title="Excluir"
                  onClick={() =>
                    confirmAction('Excluir usuário?', `${u.username} perde o acesso, os saves e o progresso dele.`, 'Excluir', async () => {
                      await deleteUser(u.id)
                      void qc.invalidateQueries({ queryKey: ['games', 'admin', 'users'] })
                      toast(`${u.username} excluído.`)
                    })
                  }
                >
                  <Trash className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {dialog && <UserDialog user={dialog.user} self={dialog.user?.username === me} onClose={() => setDialog(null)} />}
    </section>
  )
}

function UserDialog({ user, self, onClose }: { user?: GamesUser; self: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [username, setUsername] = useState(user?.username ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState(user?.role ?? 'user')
  const [enabled, setEnabled] = useState(user?.enabled ?? true)
  const [busy, setBusy] = useState(false)
  const valid = user ? !!username.trim() : !!username.trim() && !!email.trim() && password.length >= 1

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    try {
      if (user) {
        await updateUser(user.id, {
          username: username.trim() !== user.username ? username.trim() : undefined,
          email: email.trim() !== (user.email ?? '') ? email.trim() : undefined,
          password: password || undefined,
          role: !self && role !== user.role ? role : undefined,
          enabled: !self && enabled !== user.enabled ? enabled : undefined,
        })
      } else {
        await createUser({ username: username.trim(), email: email.trim(), password, role })
      }
      void qc.invalidateQueries({ queryKey: ['games', 'admin', 'users'] })
      toast(user ? 'Usuário salvo.' : `${username.trim()} criado.`)
      onClose()
    } catch (err) {
      toast(errText(err, 'Não deu pra salvar.'), true)
      setBusy(false)
    }
  }

  return (
    <Modal title={user ? `Editar ${user.username}` : 'Novo usuário'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Usuário</span>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))} autoComplete="off" autoCapitalize="none" />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Email</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="grid gap-1.5">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-text">
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> {user ? 'Nova senha (vazio = mantém)' : 'Senha'}
          </span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Papel</span>
          <select className="input" value={role} disabled={self} onChange={(e) => setRole(e.target.value)}>
            {ROLES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          {self && <span className="text-[12px] text-soft">Não dá pra mudar o próprio papel.</span>}
        </label>
        {user && !self && (
          <label className="ag-check">
            <input type="checkbox" className="am-switch" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Conta ativa
          </label>
        )}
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

// ---------- dispositivos e tokens ----------

export function DevicesSection() {
  const qc = useQueryClient()
  const devices = useQuery({ queryKey: ['games', 'admin', 'devices'], queryFn: getDevices, retry: false })
  const tokens = useQuery({ queryKey: ['games', 'admin', 'tokens'], queryFn: getClientTokens, retry: false })
  return (
    <>
      <section className="space-y-4">
        <Head title="Dispositivos" kicker="CONTROLLERS" />
        <p className="m-0 -mt-2 text-sm text-soft">Navegadores e apps que sincronizam saves com o servidor.</p>
        {devices.isError && <AdminError error={devices.error} />}
        <ul className="am-panel list-none !p-2" hidden={devices.isError && !devices.data}>
          {(devices.data ?? []).map((d) => (
            <li key={d.id} className="am-row">
              <div className="min-w-0 flex-1">
                <p className="am-row__title m-0 truncate">{d.name}</p>
                <p className="m-0 truncate text-[13px] text-soft">
                  {[d.client, d.client_version].filter(Boolean).join(' ')} · {ago(d.last_seen)}
                  {d.ip_address ? ` · ${d.ip_address}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                aria-label={`Remover ${d.name}`}
                onClick={() =>
                  confirmAction('Remover dispositivo?', `${d.name} deixa de sincronizar até ser registrado de novo.`, 'Remover', async () => {
                    await deleteDevice(d.id)
                    void qc.invalidateQueries({ queryKey: ['games', 'admin', 'devices'] })
                    toast('Dispositivo removido.')
                  })
                }
              >
                <Trash className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
          {devices.isSuccess && !devices.data.length && <li className="p-3 text-sm text-soft">Nenhum dispositivo.</li>}
        </ul>
      </section>
      <section className="space-y-4">
        <Head title="Tokens de acesso" kicker="PASSWORDS" />
        <p className="m-0 -mt-2 text-sm text-soft">Chaves que apps e scripts usam. Revogar corta o acesso na hora.</p>
        {tokens.isError && <AdminError error={tokens.error} />}
        <ul className="am-panel list-none !p-2" hidden={tokens.isError && !tokens.data}>
          {(tokens.data ?? []).map((t) => (
            <li key={t.id} className="am-row">
              <div className="min-w-0 flex-1">
                <p className="am-row__title m-0 truncate">{t.name}</p>
                <p className="m-0 truncate text-[13px] text-soft">
                  {t.username} · usado {ago(t.last_used_at)} · {t.expires_at ? `vence ${new Date(t.expires_at).toLocaleDateString('pt-BR')}` : 'sem vencimento'} · {t.scopes.length} permissões
                </p>
              </div>
              <button
                type="button"
                className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                aria-label={`Revogar ${t.name}`}
                onClick={() =>
                  confirmAction('Revogar token?', `“${t.name}” para de funcionar agora. O app ou script que usa ele vai precisar de outro.`, 'Revogar', async () => {
                    await revokeClientToken(t.id)
                    void qc.invalidateQueries({ queryKey: ['games', 'admin', 'tokens'] })
                    toast('Token revogado.')
                  })
                }
              >
                <Trash className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
          {tokens.isSuccess && !tokens.data.length && <li className="p-3 text-sm text-soft">Nenhum token.</li>}
        </ul>
      </section>
    </>
  )
}

// ---------- tarefas ----------

export function TasksSection() {
  const q = useQuery({ queryKey: ['games', 'admin', 'tasklist'], queryFn: getTaskList, retry: false })
  const [busy, setBusy] = useState<string | null>(null)
  const groups: Array<[string, string]> = [
    ['manual', 'Manuais'],
    ['scheduled', 'Agendadas'],
  ]
  return (
    <>
      {q.isError && <AdminError error={q.error} />}
      {groups.map(([k, title]) => {
        const list = (q.data?.[k as 'manual' | 'scheduled'] ?? []) as Array<{ name: string; title: string; description?: string; enabled?: boolean; manual_run?: boolean; cron_string?: string | null }>
        if (!list.length) return null
        return (
          <section key={k} className="space-y-4">
            <Head title={title} kicker={k === 'manual' ? 'SPECIAL MOVES' : 'AUTO SAVE'} />
            <ul className="am-panel list-none !p-2">
              {list.map((t) => {
                const can = k === 'manual' || t.manual_run
                return (
                  <li key={t.name} className="am-row !items-start !py-3">
                    <div className="min-w-0 flex-1">
                      <p className="m-0 text-[15px] font-semibold text-text">{t.title}</p>
                      <p className="m-0 text-[13px] text-soft">
                        {t.description}
                        {k === 'scheduled' ? ` · ${t.enabled ? `ligada (${t.cron_string})` : 'desligada no servidor'}` : ''}
                      </p>
                    </div>
                    {can && (
                      <button
                        type="button"
                        className="am-btn !min-w-0 !min-h-[34px] !px-3 !text-[13px]"
                        disabled={busy !== null}
                        onClick={async () => {
                          setBusy(t.name)
                          try {
                            await runTask(t.name)
                            toast(`${t.title}: começou.`)
                          } catch (err) {
                            toast(errText(err, 'Não deu pra rodar.'), true)
                          } finally {
                            setBusy(null)
                          }
                        }}
                      >
                        {busy === t.name ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />}
                        Rodar
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </>
  )
}

// ---------- atividade (auditoria) ----------

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Entrou',
  'auth.logout': 'Saiu',
  'auth.login_failed': 'Senha errada',
}

export function AuditSection() {
  const q = useQuery({ queryKey: ['games', 'admin', 'audit'], queryFn: () => getAudit(60), refetchInterval: 20000, retry: false })
  return (
    <section className="space-y-4">
      <Head title="Atividade" kicker="HIGH SCORES" />
      {q.isError && <AdminError error={q.error} />}
      <ul className="am-panel list-none !p-2" hidden={q.isError && !q.data}>
        {(q.data ?? []).map((e) => (
          <li key={e.id} className="am-row">
            <span className={`ag-dot ${e.category === 'security' ? 'ag-dot--started' : 'ag-dot--finished'}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-[15px] text-text">
                <strong>{e.actor_name ?? 'sistema'}</strong> · {ACTION_LABEL[e.action] ?? e.action}
                {e.target_name ? ` · ${e.target_name}` : ''}
              </p>
              <p className="m-0 truncate text-[12px] text-soft">
                {e.category}
                {e.ip_address ? ` · ${e.ip_address}` : ''}
                {e.device_name ? ` · ${e.device_name}` : ''}
              </p>
            </div>
            <time className="shrink-0 text-[12px] text-soft" dateTime={e.occurred_at}>
              {ago(e.occurred_at)}
            </time>
          </li>
        ))}
      </ul>
    </section>
  )
}
