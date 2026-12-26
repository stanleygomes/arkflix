import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, LoaderCircle, MessageSquare, Play, Plus, Power, RefreshCw, ShieldCheck, Square, Trash, UserCog } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import {
  CinemaError,
  clock,
  createUser,
  deleteDevice,
  deviceId,
  deleteUser,
  getActivity,
  getDevices,
  getFolders,
  getSessions,
  getSystemInfo,
  getTasks,
  getUsers,
  refreshItem,
  restartServer,
  runTask,
  scanAll,
  sendMessage,
  setUserPassword,
  setUserPolicy,
  stopSession,
  stopTask,
  thumbUrl,
  TICKS,
  type Session,
  type Task,
  type User,
  type UserPolicy,
} from './api'
import { CinemaLayout, PageTitle, useCinemaSession } from './CinemaLayout'
import { confirmAction } from './manage'
import { ErrorBox, Img, Modal, Ticket, toast } from './ui'

const TABS: Array<[string, string]> = [
  ['painel', 'Painel'],
  ['usuarios', 'Usuários'],
  ['bibliotecas', 'Bibliotecas'],
  ['tarefas', 'Tarefas'],
  ['atividade', 'Atividade'],
  ['dispositivos', 'Dispositivos'],
]

const errText = (err: unknown, fallback: string) => (err instanceof CinemaError && err.message ? err.message : fallback)

export function AdminPage() {
  const session = useCinemaSession()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find(([k]) => k === params.get('aba'))?.[0] ?? 'painel'
  if (session && !session.isAdmin) return <Navigate to="/cinema/" replace />
  return (
    <CinemaLayout title="Administrar">
      <PageTitle kicker="Cabine de projeção" title="Administrar" />
      <div className="am-nav w-fit max-w-full" role="tablist" aria-label="Seções">
        {TABS.map(([k, label]) => (
          <a
            key={k}
            href={`?aba=${k}`}
            role="tab"
            aria-selected={tab === k}
            aria-current={tab === k ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault()
              setParams({ aba: k }, { replace: true })
            }}
          >
            {label}
          </a>
        ))}
      </div>
      {tab === 'painel' && <Dashboard />}
      {tab === 'usuarios' && <Users />}
      {tab === 'bibliotecas' && <Libraries />}
      {tab === 'tarefas' && <Tasks />}
      {tab === 'atividade' && <Activity />}
      {tab === 'dispositivos' && <Devices />}
    </CinemaLayout>
  )
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function ago(iso?: string): string {
  if (!iso) return '—'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'agora'
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  return new Date(iso).toLocaleDateString('pt-BR')
}

// ---------- painel ----------

function Dashboard() {
  const info = useQuery({ queryKey: ['cinema', 'admin', 'info'], queryFn: getSystemInfo })
  const sessions = useQuery({ queryKey: ['cinema', 'admin', 'sessions'], queryFn: getSessions, refetchInterval: 5000 })
  const watching = (sessions.data ?? []).filter((s) => s.NowPlayingItem)
  const idle = (sessions.data ?? []).filter((s) => !s.NowPlayingItem)
  const [msgFor, setMsgFor] = useState<Session | null>(null)
  return (
    <>
      <section className="cx-window space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="cx-marquee m-0">
              <span>Servidor</span>
            </p>
            {!info.isError && <p className="m-0 font-display text-[28px] font-medium text-text">{info.data?.ServerName ?? '…'}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {info.data && <Ticket tone="gold">Servidor {info.data.Version}</Ticket>}
            {info.data?.OperatingSystemDisplayName && <Ticket>{info.data.OperatingSystemDisplayName}</Ticket>}
            {info.data?.HasUpdateAvailable && <Ticket tone="gold">Atualização disponível</Ticket>}
          </div>
        </div>
        {info.isError && <ErrorBox error={info.error} />}
        {info.data?.HasPendingRestart && <p className="m-0 rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn-text)]">Tem configuração esperando reinício pra valer.</p>}
        {info.data?.CanSelfRestart && (
          <button
            type="button"
            className="am-btn"
            onClick={() =>
              confirmAction('Reiniciar o servidor?', 'Quem estiver assistindo perde a conexão por alguns segundos.', 'Reiniciar', async () => {
                await restartServer()
                toast('Reiniciando… volta em instantes.')
              })
            }
          >
            <Power className="h-4 w-4" aria-hidden="true" /> Reiniciar servidor
          </button>
        )}
      </section>

      <Section title={sessions.data ? `Assistindo agora (${watching.length})` : 'Assistindo agora'}>
        {sessions.isError && <ErrorBox error={sessions.error} />}
        {sessions.isError && !sessions.data ? null : !watching.length ? (
          <p className="m-0 text-soft">Sala vazia: ninguém assistindo neste momento.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {watching.map((s) => {
              const it = s.NowPlayingItem!
              const pos = (s.PlayState?.PositionTicks ?? 0) / TICKS
              const dur = (it.RunTimeTicks ?? 0) / TICKS
              return (
                <article key={s.Id} className="cx-now">
                  <Img src={thumbUrl(it, 480)} className="cx-now__img" />
                  <div className="space-y-1 p-4">
                    <p className="m-0 text-[13px] text-soft">
                      <strong className="text-text">{s.UserName}</strong> · {s.Client} · {s.DeviceName}
                    </p>
                    <p className="m-0 truncate text-[17px] font-semibold text-text">{it.SeriesName ? `${it.SeriesName} · ${it.Name}` : it.Name}</p>
                    <div className="cx-progress !static !mt-2">
                      <span style={{ width: `${dur ? (pos / dur) * 100 : 0}%` }} />
                    </div>
                    <p className="m-0 text-[12px] text-soft">
                      {s.PlayState?.IsPaused ? 'Pausado' : 'Tocando'} · {clock(pos)} / {clock(dur)} · {s.PlayState?.PlayMethod === 'DirectPlay' ? 'direto' : 'convertendo'}
                    </p>
                    <div className="flex gap-2 pt-2">
                      <button type="button" className="am-btn !min-w-0 !min-h-[34px] !px-3 !text-[13px]" onClick={() => setMsgFor(s)}>
                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> Mensagem
                      </button>
                      {s.SupportsRemoteControl && (
                        <button
                          type="button"
                          className="am-btn !min-w-0 !min-h-[34px] !px-3 !text-[13px]"
                          onClick={() =>
                            confirmAction('Parar a sessão?', `Interrompe ${it.Name} pra ${s.UserName}.`, 'Parar', async () => {
                              await stopSession(s.Id)
                              toast('Sessão parada.')
                            })
                          }
                        >
                          <Square className="h-3.5 w-3.5" aria-hidden="true" /> Parar
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </Section>

      <Section title="Conectados recentemente">
        <ul className="am-panel list-none !p-2" hidden={sessions.isError && !sessions.data}>
          {idle.slice(0, 12).map((s) => (
            <li key={s.Id} className="am-row">
              <span className="min-w-0 flex-1 truncate text-text">
                <strong>{s.UserName ?? '—'}</strong> <span className="text-soft">· {s.Client} · {s.DeviceName}</span>
              </span>
              <span className="text-[13px] text-soft">{ago(s.LastActivityDate)}</span>
            </li>
          ))}
          {sessions.data && !idle.length && <li className="p-3 text-sm text-soft">Ninguém.</li>}
        </ul>
      </Section>
      {msgFor && <MessageDialog session={msgFor} onClose={() => setMsgFor(null)} />}
    </>
  )
}

function MessageDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={`Mensagem pra ${session.UserName}`} onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!text.trim()) return
          setBusy(true)
          try {
            await sendMessage(session.Id, text.trim())
            toast('Mensagem enviada pra tela dele.')
            onClose()
          } catch (err) {
            toast(errText(err, 'Não deu pra enviar.'), true)
            setBusy(false)
          }
        }}
      >
        <input className="input" placeholder="Ex.: a pipoca chegou" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !text.trim()}>
            Enviar
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------- usuários ----------

function Users() {
  const me = useCinemaSession()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['cinema', 'admin', 'users'], queryFn: getUsers })
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'policy' | 'password'; user: User } | null>(null)
  return (
    <Section
      title="Usuários"
      action={
        <button type="button" className="am-btn am-btn--ink" onClick={() => setDialog({ kind: 'new' })}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Novo usuário
        </button>
      }
    >
      {q.isError && <ErrorBox error={q.error} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {(q.data ?? []).map((u) => (
          <article key={u.Id} className={`cx-user ${u.Policy.IsDisabled ? 'is-off' : ''}`}>
            <span className="cx-user__avatar" aria-hidden="true">
              {u.Name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 truncate text-[17px] font-semibold text-text">
                {u.Name} {u.Id === me?.userId && <span className="text-[13px] font-normal text-soft">(você)</span>}
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {u.Policy.IsAdministrator && <Ticket tone="gold">Admin</Ticket>}
                {u.Policy.IsDisabled && <Ticket>Desativado</Ticket>}
                {!u.HasPassword && <Ticket>Sem senha</Ticket>}
              </div>
              <p className="m-0 mt-1 text-[12px] text-soft">Última atividade {ago(u.LastActivityDate)}</p>
            </div>
            <div className="flex flex-col gap-1">
              <button type="button" className="am-icon-btn text-soft" title="Permissões" aria-label={`Permissões de ${u.Name}`} onClick={() => setDialog({ kind: 'policy', user: u })}>
                <UserCog className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              <button type="button" className="am-icon-btn text-soft" title="Trocar senha" aria-label={`Trocar senha de ${u.Name}`} onClick={() => setDialog({ kind: 'password', user: u })}>
                <KeyRound className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              {u.Id !== me?.userId && (
                <button
                  type="button"
                  className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                  title="Excluir"
                  aria-label={`Excluir ${u.Name}`}
                  onClick={() =>
                    confirmAction('Excluir usuário?', `${u.Name} perde o acesso e o histórico (vistos, minha lista).`, 'Excluir', async () => {
                      await deleteUser(u.Id)
                      void qc.invalidateQueries({ queryKey: ['cinema', 'admin', 'users'] })
                      toast(`${u.Name} excluído.`)
                    }, u.Name)
                  }
                >
                  <Trash className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {dialog?.kind === 'new' && <NewUserDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'password' && <PasswordDialog user={dialog.user} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'policy' && <PolicyDialog user={dialog.user} self={dialog.user.Id === me?.userId} onClose={() => setDialog(null)} />}
    </Section>
  )
}

function NewUserDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await createUser(name.trim(), password)
      void qc.invalidateQueries({ queryKey: ['cinema', 'admin', 'users'] })
      toast(`${name.trim()} criado. Ajuste as permissões no ícone de engrenagem.`)
      onClose()
    } catch (err) {
      toast(errText(err, 'Não deu pra criar.'), true)
      setBusy(false)
    }
  }
  return (
    <Modal title="Novo usuário" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Senha</span>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <span className="text-[12px] text-soft">Vazia = entra sem senha (não recomendado com acesso pela internet).</span>
        </label>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !name.trim()}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Criar
          </button>
        </div>
      </form>
    </Modal>
  )
}

function PasswordDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = password.length > 0 && password === confirm
  return (
    <Modal title={`Senha de ${user.Name}`} onClose={onClose}>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault()
          if (!ok) return
          setBusy(true)
          try {
            await setUserPassword(user.Id, password)
            toast('Senha trocada.')
            onClose()
          } catch (err) {
            toast(errText(err, 'Não deu pra trocar.'), true)
            setBusy(false)
          }
        }}
      >
        <input className="input" type="password" placeholder="Nova senha" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <input className="input" type="password" placeholder="Repita a senha" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        {confirm && password !== confirm && <p className="m-0 text-[13px] text-[var(--danger)]">As senhas não batem.</p>}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !ok}>
            Trocar senha
          </button>
        </div>
      </form>
    </Modal>
  )
}

const POLICY_FLAGS: Array<[keyof UserPolicy, string, string]> = [
  ['IsAdministrator', 'Administrador', 'Acessa esta cabine e muda tudo no servidor.'],
  ['IsDisabled', 'Desativado', 'Não consegue entrar.'],
  ['EnableMediaPlayback', 'Pode assistir', 'Tocar filmes e séries.'],
  ['EnableVideoPlaybackTranscoding', 'Pode converter vídeo', 'Usa CPU do servidor quando o aparelho não toca o arquivo.'],
  ['EnableContentDownloading', 'Pode baixar', 'Baixar os arquivos.'],
  ['EnableContentDeletion', 'Pode excluir', 'Apagar títulos (e arquivos) do servidor.'],
  ['EnableCollectionManagement', 'Gerencia coleções', 'Criar e editar coleções.'],
  ['EnableRemoteAccess', 'Acesso pela internet', 'Fora da rede de casa.'],
]

function PolicyDialog({ user, self, onClose }: { user: User; self: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const folders = useQuery({ queryKey: ['cinema', 'admin', 'folders'], queryFn: getFolders })
  const [policy, setPolicy] = useState<UserPolicy>(user.Policy)
  const [busy, setBusy] = useState(false)
  const flip = (k: keyof UserPolicy, v: boolean) => setPolicy((p) => ({ ...p, [k]: v }))
  return (
    <Modal title={`Permissões de ${user.Name}`} onClose={onClose} wide>
      <div className="grid gap-2">
        {POLICY_FLAGS.map(([k, label, hint]) => {
          const locked = self && (k === 'IsAdministrator' || k === 'IsDisabled')
          return (
            <label key={k} className={`flex items-center justify-between gap-3 rounded-[10px] border border-outline bg-bg px-3 py-2.5 ${locked ? 'opacity-50' : 'cursor-pointer'}`}>
              <span>
                <span className="block text-sm font-semibold text-text">{label}</span>
                <span className="block text-[13px] text-soft">{locked ? 'Não dá pra mudar em você mesmo (perderia o acesso).' : hint}</span>
              </span>
              <input type="checkbox" className="am-switch" disabled={locked} checked={!!policy[k]} onChange={(e) => flip(k, e.target.checked)} />
            </label>
          )
        })}
      </div>
      <div className="space-y-2">
        <p className="m-0 text-sm font-semibold text-text">Bibliotecas</p>
        <label className="flex cursor-pointer items-center gap-2 text-[15px] text-text">
          <input type="checkbox" className="h-[18px] w-[18px] accent-[var(--accent)]" checked={policy.EnableAllFolders} onChange={(e) => flip('EnableAllFolders', e.target.checked)} /> Todas
        </label>
        {!policy.EnableAllFolders &&
          folders.data?.map((f) => (
            <label key={f.ItemId} className="ml-6 flex cursor-pointer items-center gap-2 text-[15px] text-text">
              <input
                type="checkbox"
                className="h-[18px] w-[18px] accent-[var(--accent)]"
                checked={policy.EnabledFolders?.includes(f.ItemId)}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    EnabledFolders: e.target.checked ? [...(p.EnabledFolders ?? []), f.ItemId] : (p.EnabledFolders ?? []).filter((x) => x !== f.ItemId),
                  }))
                }
              />
              {f.Name}
            </label>
          ))}
      </div>
      <div className="flex justify-end gap-2.5">
        <button type="button" className="am-btn" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="am-btn am-btn--ink"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await setUserPolicy(user.Id, policy)
              void qc.invalidateQueries({ queryKey: ['cinema', 'admin', 'users'] })
              toast('Permissões salvas.')
              onClose()
            } catch (err) {
              toast(errText(err, 'Não deu pra salvar.'), true)
              setBusy(false)
            }
          }}
        >
          {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Salvar
        </button>
      </div>
    </Modal>
  )
}

// ---------- bibliotecas ----------

function Libraries() {
  const q = useQuery({
    queryKey: ['cinema', 'admin', 'folders'],
    queryFn: getFolders,
    refetchInterval: (query) => (query.state.data?.some((f) => f.RefreshStatus === 'Active') ? 2000 : false),
  })
  const [busy, setBusy] = useState<string | null>(null)
  async function run(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key)
    try {
      await fn()
      toast(done)
      setTimeout(() => void q.refetch(), 1000)
    } catch (err) {
      toast(errText(err, 'Não deu pra começar.'), true)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Section
      title="Bibliotecas"
      action={
        <button type="button" className="am-btn am-btn--ink" disabled={busy !== null} onClick={() => void run('all', scanAll, 'Escaneando todas as bibliotecas.')}>
          <RefreshCw className={`h-4 w-4 ${busy === 'all' ? 'animate-spin' : ''}`} aria-hidden="true" /> Escanear tudo
        </button>
      }
    >
      {q.isError && <ErrorBox error={q.error} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {(q.data ?? []).map((f) => (
          <article key={f.ItemId} className="cx-window space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="m-0 font-display text-[24px] font-medium text-text">{f.Name}</p>
              <Ticket>{f.CollectionType === 'movies' ? 'Filmes' : f.CollectionType === 'tvshows' ? 'Séries' : (f.CollectionType ?? 'Misto')}</Ticket>
            </div>
            {f.Locations.map((l) => (
              <p key={l} className="m-0 font-mono text-[12px] text-soft">
                {l}
              </p>
            ))}
            {f.RefreshStatus === 'Active' && (
              <div className="cx-progress !static">
                <span style={{ width: `${f.RefreshProgress ?? 5}%` }} />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="am-btn !min-w-0 !min-h-[36px] !px-3 !text-[13px]" disabled={busy !== null} onClick={() => void run(f.ItemId, () => refreshItem(f.ItemId), `Atualizando ${f.Name}.`)}>
                <RefreshCw className={`h-3.5 w-3.5 ${busy === f.ItemId ? 'animate-spin' : ''}`} aria-hidden="true" /> Procurar novos
              </button>
              <button
                type="button"
                className="am-btn !min-w-0 !min-h-[36px] !px-3 !text-[13px]"
                disabled={busy !== null}
                onClick={() =>
                  confirmAction('Substituir metadados?', `Rebaixa sinopse, pôster e fundo de tudo em ${f.Name}. Edições manuais não travadas se perdem.`, 'Substituir', () =>
                    run(f.ItemId + 'full', () => refreshItem(f.ItemId, true), `Substituindo metadados de ${f.Name}.`),
                  )
                }
              >
                Substituir metadados
              </button>
            </div>
          </article>
        ))}
      </div>
    </Section>
  )
}

// ---------- tarefas ----------

function Tasks() {
  const q = useQuery({
    queryKey: ['cinema', 'admin', 'tasks'],
    queryFn: getTasks,
    refetchInterval: (query) => (query.state.data?.some((t) => t.State !== 'Idle') ? 2000 : 15000),
  })
  const groups = new Map<string, Task[]>()
  for (const t of q.data ?? []) groups.set(t.Category, [...(groups.get(t.Category) ?? []), t])
  return (
    <>
      {q.isError && <ErrorBox error={q.error} />}
      {[...groups.entries()].map(([cat, tasks]) => (
        <Section key={cat} title={cat}>
          <ul className="am-panel list-none !p-2">
            {tasks.map((t) => (
              <li key={t.Id} className="am-row !items-start !py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="m-0 text-[15px] font-semibold text-text">{t.Name}</p>
                  {t.State === 'Running' ? (
                    <div className="cx-progress !static max-w-[320px]">
                      <span style={{ width: `${t.CurrentProgressPercentage ?? 2}%` }} />
                    </div>
                  ) : (
                    <p className="m-0 text-[12px] text-soft">
                      {t.LastExecutionResult?.EndTimeUtc ? `Última: ${ago(t.LastExecutionResult.EndTimeUtc)} · ${t.LastExecutionResult.Status === 'Completed' ? 'ok' : (t.LastExecutionResult.Status ?? '')}` : 'Nunca rodou'}
                    </p>
                  )}
                </div>
                {t.State === 'Running' ? (
                  <button type="button" className="am-btn !min-w-0 !min-h-[34px] !px-3 !text-[13px]" onClick={() => void stopTask(t.Id).then(() => q.refetch())}>
                    <Square className="h-3.5 w-3.5" aria-hidden="true" /> Parar {Math.round(t.CurrentProgressPercentage ?? 0)}%
                  </button>
                ) : (
                  <button
                    type="button"
                    className="am-btn !min-w-0 !min-h-[34px] !px-3 !text-[13px]"
                    onClick={async () => {
                      try {
                        await runTask(t.Id)
                        toast(`${t.Name}: começou.`)
                        void q.refetch()
                      } catch (err) {
                        toast(errText(err, 'Não deu pra rodar.'), true)
                      }
                    }}
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> Rodar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  )
}

// ---------- atividade e dispositivos ----------

function Activity() {
  const q = useQuery({ queryKey: ['cinema', 'admin', 'activity'], queryFn: () => getActivity(60), refetchInterval: 15000 })
  return (
    <Section title="Atividade">
      {q.isError && <ErrorBox error={q.error} />}
      <ol className="cx-log">
        {(q.data?.Items ?? []).map((e) => (
          <li key={e.Id} className={`cx-log__item is-${e.Severity.toLowerCase()}`}>
            <span className="cx-log__dot" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[15px] text-text">{e.Name}</p>
              {e.ShortOverview && <p className="m-0 text-[13px] text-soft">{e.ShortOverview}</p>}
            </div>
            <time className="shrink-0 text-[12px] text-soft" dateTime={e.Date}>
              {ago(e.Date)}
            </time>
          </li>
        ))}
      </ol>
    </Section>
  )
}

function Devices() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['cinema', 'admin', 'devices'], queryFn: getDevices })
  return (
    <Section title="Dispositivos">
      <p className="m-0 -mt-2 text-sm text-soft">Remover um dispositivo derruba o login dele (precisa entrar de novo).</p>
      {q.isError && <ErrorBox error={q.error} />}
      <ul className="am-panel list-none !p-2" hidden={q.isError && !q.data}>
        {(q.data?.Items ?? []).map((d) => (
          <li key={d.Id} className="am-row">
            <ShieldCheck className="h-4 w-4 shrink-0 text-soft" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-text">
              <strong>{d.Name}</strong>{' '}
              <span className="text-soft">
                · {d.AppName} {d.AppVersion} · {d.LastUserName}
              </span>
            </span>
            <span className="text-[12px] text-soft max-sm:hidden">{d.Id === deviceId() ? 'este aparelho' : ago(d.DateLastActivity)}</span>
            {d.Id !== deviceId() && (
            <button
              type="button"
              className="am-icon-btn text-soft hover:!text-[var(--danger)]"
              aria-label={`Remover ${d.Name}`}
              onClick={() =>
                confirmAction('Remover dispositivo?', `${d.Name} (${d.AppName}) vai precisar entrar de novo.`, 'Remover', async () => {
                  await deleteDevice(d.Id)
                  void qc.invalidateQueries({ queryKey: ['cinema', 'admin', 'devices'] })
                  toast('Dispositivo removido.')
                })
              }
            >
              <Trash className="h-4 w-4" aria-hidden="true" />
            </button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}
