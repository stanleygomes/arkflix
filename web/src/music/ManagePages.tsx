import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, LoaderCircle, Pencil, Play, Plus, RefreshCw, Trash } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  deleteBookmark,
  deleteRadio,
  formatTime,
  getBookmarks,
  getRadios,
  getScanStatus,
  isAdmin,
  MusicError,
  saveRadio,
  startScan,
  type RadioStation,
} from './api'
import { NeedsRelogin, PlayersSection, ServerPanel, UsersSection } from './AdminSections'
import { confirmAction, Modal } from './manage'
import { Link, useSearchParams } from 'react-router-dom'
import { useNd } from '../lib/useArk'
import { MusicLayout, PageTitle } from './MusicLayout'
import { currentSong, playAt, playList, toggle, usePlayer } from './store'
import { toast } from './toast'
import { Bars, Cover, Empty, ErrorBox, RowSkeletons } from './ui'

function useAdmin() {
  return useQuery({ queryKey: ['music', 'admin'], queryFn: isAdmin, staleTime: 10 * 60_000 }).data ?? false
}

function when(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// ---------- rádios ----------

/** Página em https não toca stream http (o navegador bloqueia: conteúdo misto). */
function blocked(url: string): boolean {
  return location.protocol === 'https:' && url.startsWith('http://')
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

export function RadiosPage() {
  const nd = useNd()
  const qc = useQueryClient()
  const admin = useAdmin()
  const q = useQuery({ queryKey: ['music', 'radios'], queryFn: getRadios })
  const [editing, setEditing] = useState<RadioStation | 'new' | null>(null)
  const nowId = usePlayer((s) => currentSong(s)?.id)
  const playing = usePlayer((s) => s.playing)

  function play(r: RadioStation) {
    const id = `radio-${r.id}`
    if (nowId === id) return toggle()
    playList([{ id, title: r.name, artist: 'Rádio online', radioUrl: r.streamUrl }], 0, { shuffle: false })
  }

  return (
    <MusicLayout title="Rádios">
      <PageTitle kicker="Ao vivo" title="Rádios">
        {admin && (
          <button type="button" className="am-btn am-btn--ink" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nova rádio
          </button>
        )}
      </PageTitle>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <RowSkeletons count={4} />
      ) : !q.data?.length ? (
        <Empty title="Nenhuma rádio cadastrada">
          {admin ? 'Cadastre uma com o endereço do stream (https).' : `Peça pra um admin ${nd.do} cadastrar.`}
        </Empty>
      ) : (
        <div className="am-radio-grid">
          {q.data.map((r) => {
            const on = nowId === `radio-${r.id}`
            const off = blocked(r.streamUrl)
            return (
              <article key={r.id} className={`am-radio ${on ? 'is-on' : ''}`}>
                <button type="button" className="am-radio__tile" onClick={() => play(r)} disabled={off} aria-label={on && playing ? `Pausar ${r.name}` : `Tocar ${r.name}`}>
                  <span className="am-radio__initials">{initials(r.name)}</span>
                  <span className="am-radio__play">{on && playing ? <Bars /> : <Play className="h-5 w-5 fill-current" aria-hidden="true" />}</span>
                </button>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[15px] font-semibold text-text">{r.name}</p>
                  <p className="m-0 truncate font-mono text-[12px] text-soft">{off ? 'http: o navegador bloqueia aqui' : r.streamUrl.replace(/^https?:\/\//, '')}</p>
                  {r.homePageUrl && (
                    <a href={r.homePageUrl} target="_blank" rel="noopener noreferrer" className="am-link inline-flex items-center gap-1 text-[13px]">
                      <Globe className="h-3.5 w-3.5" aria-hidden="true" /> Site
                    </a>
                  )}
                </div>
                {admin && (
                  <div className="flex shrink-0 gap-0.5">
                    <button type="button" className="am-icon-btn text-soft" aria-label={`Editar ${r.name}`} onClick={() => setEditing(r)}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                      aria-label={`Excluir ${r.name}`}
                      onClick={() =>
                        confirmAction('Excluir rádio?', `“${r.name}” sai ${nd.do}.`, 'Excluir', async () => {
                          await deleteRadio(r.id)
                          void qc.invalidateQueries({ queryKey: ['music', 'radios'] })
                          toast('Rádio excluída.')
                        })
                      }
                    >
                      <Trash className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
      {editing && <RadioDialog station={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </MusicLayout>
  )
}

function RadioDialog({ station, onClose }: { station?: RadioStation; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(station?.name ?? '')
  const [streamUrl, setStreamUrl] = useState(station?.streamUrl ?? '')
  const [homePageUrl, setHome] = useState(station?.homePageUrl ?? '')
  const [busy, setBusy] = useState(false)
  const valid = name.trim() && /^https?:\/\/\S+$/i.test(streamUrl.trim())

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    setBusy(true)
    try {
      await saveRadio({ id: station?.id, name: name.trim(), streamUrl: streamUrl.trim(), homePageUrl: homePageUrl.trim() })
      void qc.invalidateQueries({ queryKey: ['music', 'radios'] })
      toast(station ? 'Rádio atualizada.' : 'Rádio cadastrada.')
      onClose()
    } catch (err) {
      toast(err instanceof MusicError ? err.message : 'Não deu pra salvar a rádio.', 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title={station ? 'Editar rádio' : 'Nova rádio'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Endereço do stream</span>
          <input className="input font-mono text-[14px]" type="url" placeholder="https://…/stream.mp3" value={streamUrl} onChange={(e) => setStreamUrl(e.target.value)} required spellCheck={false} />
          {blocked(streamUrl.trim()) && <span className="text-[12px] text-[var(--warn-text)]">Stream http não toca no portal (https). Procure a versão https.</span>}
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Site (opcional)</span>
          <input className="input" type="url" value={homePageUrl} onChange={(e) => setHome(e.target.value)} spellCheck={false} />
        </label>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !valid}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------- gerenciar ----------

const TABS: Array<[string, string, boolean]> = [
  ['painel', 'Painel', true],
  ['usuarios', 'Usuários', true],
  ['dispositivos', 'Dispositivos', true],
  ['marcadores', 'Marcadores', false],
]

export function ManagePage() {
  const admin = useAdmin()
  const nd = useNd()
  const isArk = nd.isArk
  const [params, setParams] = useSearchParams()
  // no arkflix-server a administração fica em /servidor (API própria)
  const tabs = TABS.filter(([, , onlyAdmin]) => (admin && !isArk) || !onlyAdmin)
  // sem Painel pra quem não administra: abre direto em Marcadores
  const tab = tabs.find(([k]) => k === params.get('aba'))?.[0] ?? tabs[0][0]
  // só sobrou Marcadores: a página vira Marcadores, sem seletor de uma aba só
  const single = tabs.length === 1
  const pageTitle = single ? 'Marcadores' : 'Gerenciar'
  return (
    <MusicLayout title={pageTitle}>
      <PageTitle kicker={single ? 'Pontos salvos no Tocando agora' : `Direto ${nd.no}`} title={pageTitle} />
      {admin && isArk && (
        <p className="m-0 text-soft">
          A administração deste servidor fica em <Link to="/servidor">Servidor</Link>.
        </p>
      )}
      {!single && (
        <div className="am-nav w-fit max-w-full" role="tablist" aria-label="Seções">
          {tabs.map(([k, label]) => (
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
      )}
      {tab === 'painel' && (
        <>
          <NeedsRelogin>
            <ServerPanel />
          </NeedsRelogin>
          <LibrarySection />
        </>
      )}
      {tab === 'usuarios' && (
        <NeedsRelogin>
          <UsersSection />
        </NeedsRelogin>
      )}
      {tab === 'dispositivos' && (
        <NeedsRelogin>
          <PlayersSection />
        </NeedsRelogin>
      )}
      {tab === 'marcadores' && <BookmarksSection bare={single} />}
    </MusicLayout>
  )
}

function Section({ title, kicker, children, bare = false }: { title: string; kicker: string; children: React.ReactNode; bare?: boolean }) {
  if (bare) return <section className="space-y-4">{children}</section>
  return (
    <section className="space-y-4">
      <header>
        <p className="am-kicker m-0">{kicker}</p>
        <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
      </header>
      {children}
    </section>
  )
}

function LibrarySection() {
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['music', 'scan'],
    queryFn: getScanStatus,
    refetchInterval: (query) => (query.state.data?.scanning ? 2000 : false),
  })
  const [starting, setStarting] = useState(false)
  const s = q.data

  async function scan(full: boolean) {
    setStarting(true)
    try {
      await startScan(full)
      await q.refetch()
      toast(full ? 'Varredura completa começou.' : 'Atualização começou.')
    } catch (err) {
      toast(err instanceof MusicError ? err.message : 'Não deu pra iniciar.', 'error')
    } finally {
      setStarting(false)
    }
  }

  // terminou de varrer: o resto do app recarrega a biblioteca
  const scanning = !!s?.scanning
  const prev = useRef(scanning)
  useEffect(() => {
    if (prev.current && !scanning) {
      void qc.invalidateQueries({ queryKey: ['music'], predicate: (x) => x.queryKey[1] !== 'scan' })
      toast('Biblioteca atualizada.')
    }
    prev.current = scanning
  }, [scanning, qc])

  return (
    <Section title="Biblioteca" kicker="Admin">
      <div className="am-panel">
        <dl className="am-stats">
          <div>
            <dt>Músicas</dt>
            <dd>{s?.count ?? '—'}</dd>
          </div>
          <div>
            <dt>Pastas</dt>
            <dd>{s?.folderCount ?? '—'}</dd>
          </div>
          <div>
            <dt>Última leitura</dt>
            <dd className="!text-[15px]">{when(s?.lastScan)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className="am-btn am-btn--ink" disabled={starting || s?.scanning} onClick={() => void scan(false)}>
            <RefreshCw className={`h-4 w-4 ${s?.scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
            {s?.scanning ? 'Lendo arquivos…' : 'Procurar novidades'}
          </button>
          <button type="button" className="am-btn" disabled={starting || s?.scanning} onClick={() => void scan(true)}>
            Varredura completa
          </button>
          <p className="m-0 text-[13px] text-soft">A completa relê tudo (tags e capas) e demora mais.</p>
        </div>
      </div>
    </Section>
  )
}

function BookmarksSection({ bare = false }: { bare?: boolean }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['music', 'bookmarks'], queryFn: getBookmarks })
  return (
    <Section title="Marcadores" kicker="Pontos salvos no Tocando agora" bare={bare}>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <RowSkeletons count={2} />
      ) : !q.data?.length ? (
        <Empty title="Nenhum marcador">No Tocando agora, o botão “Marcar” guarda o ponto da música.</Empty>
      ) : (
        <ul className="am-panel list-none !p-2">
          {q.data.map((b) => (
            <li key={b.entry.id} className="am-row">
              <Cover art={b.entry.coverArt} size={96} className="h-11 w-11 shrink-0 rounded-[6px]" />
              <div className="min-w-0 flex-1">
                <p className="am-row__title m-0 truncate">{b.entry.title}</p>
                <p className="m-0 truncate text-[13px] text-soft">
                  {b.entry.artist} · em {formatTime(b.position / 1000)} de {formatTime(b.entry.duration)}
                </p>
              </div>
              <button type="button" className="am-btn !min-w-0 !min-h-[36px] !px-3 !text-[13px]" onClick={() => playAt(b.entry, b.position / 1000)}>
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> Continuar
              </button>
              <button
                type="button"
                className="am-icon-btn text-soft hover:!text-[var(--danger)]"
                aria-label={`Apagar marcador de ${b.entry.title}`}
                onClick={async () => {
                  try {
                    await deleteBookmark(b.entry.id)
                    void qc.invalidateQueries({ queryKey: ['music', 'bookmarks'] })
                  } catch {
                    toast('Não deu pra apagar.', 'error')
                  }
                }}
              >
                <Trash className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

