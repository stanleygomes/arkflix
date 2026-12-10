import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Globe, Lock, Pencil, Plus, RefreshCw, Trash } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AuditSection, DevicesSection, TasksSection, UsersSection } from './AdminSections'
import {
  assetUrl,
  deleteCollection,
  formatBytes,
  GamesError,
  getCollection,
  getCollections,
  getRoms,
  getSession,
  getStats,
  getTasks,
  getVersion,
  getVirtualCollections,
  plural,
  startScan,
  updateCollection,
  type Collection,
  type ScanType,
} from './api'
import { GamesLayout, PageTitle } from './GamesLayout'
import { BatchBar, confirmAction, openCollectionForm, refreshGames, useFavorites } from './manage'
import { CollectionCard, Empty, ErrorBox, GameCard, GameGrid, GameSelection, GridSkeleton, Score, toast } from './ui'

type VirtualType = 'franchise' | 'genre' | 'collection'

// ---------- lista ----------

export function CollectionsPage() {
  const mine = useQuery({ queryKey: ['games', 'collections'], queryFn: getCollections })
  const [type, setType] = useState<VirtualType>('franchise')
  const auto = useQuery({ queryKey: ['games', 'virtual', type], queryFn: () => getVirtualCollections(type), staleTime: 5 * 60_000 })
  const list = useMemo(() => [...(mine.data ?? [])].sort((a, b) => Number(!!b.is_favorite) - Number(!!a.is_favorite) || a.name.localeCompare(b.name)), [mine.data])
  return (
    <GamesLayout title="Coleções">
      <PageTitle kicker="INVENTORY" title="Coleções">
        <button type="button" className="am-btn am-btn--ink" onClick={() => openCollectionForm()}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Nova coleção
        </button>
      </PageTitle>
      {mine.isError && <ErrorBox error={mine.error} />}
      {mine.isLoading ? (
        <GridSkeleton count={5} />
      ) : list.length ? (
        <div className="am-grid">
          {list.map((c) => (
            <CollectionCard key={c.id} c={c} to={c.is_favorite ? '/games/favoritos' : `/games/colecao/${c.id}`} />
          ))}
        </div>
      ) : (
        <Empty title="EMPTY INVENTORY">Crie uma coleção ou marque jogos e use “Coleção”.</Empty>
      )}

      <section className="space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1.5">
            <p className="ag-pixel ag-kicker m-0">AUTO</p>
            <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Montadas pelo RomM</h2>
          </div>
          <div className="am-nav w-fit" role="group" aria-label="Tipo">
            {(
              [
                ['franchise', 'Franquias'],
                ['genre', 'Gêneros'],
                ['collection', 'Séries'],
              ] as Array<[VirtualType, string]>
            ).map(([k, label]) => (
              <a
                key={k}
                href="#"
                aria-current={type === k ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  setType(k)
                }}
              >
                {label}
              </a>
            ))}
          </div>
        </header>
        {auto.isLoading ? (
          <GridSkeleton count={5} />
        ) : (
          <div className="am-grid">
            {(auto.data ?? []).map((c) => (
              <CollectionCard key={String(c.id)} c={c} to={`/games/colecao-auto/${encodeURIComponent(String(c.id))}?nome=${encodeURIComponent(c.name)}`} />
            ))}
          </div>
        )}
      </section>
    </GamesLayout>
  )
}

// ---------- uma coleção ----------

function CollectionHeader({ c, editable }: { c: Collection; editable: boolean }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const covers = (c.path_covers_small ?? []).slice(0, 4)
  return (
    <section className="am-hero">
      <span className={`ag-stack am-hero-art ${covers.length >= 4 ? 'is-grid' : ''}`}>
        {covers.map((p, i) => (
          <img key={i} src={assetUrl(p) ?? ''} alt="" />
        ))}
      </span>
      <div className="space-y-3">
        <p className="ag-pixel ag-kicker m-0">{c.is_virtual ? 'AUTO' : c.is_favorite ? 'FAVORITES' : 'COLLECTION'}</p>
        <h1 className="font-display text-[34px] sm:text-[46px] font-medium leading-[1.04] tracking-tight m-0">{c.is_favorite ? 'Favoritos' : c.name}</h1>
        {c.description && <p className="m-0 text-[15px] text-body">{c.description}</p>}
        <p className="m-0 flex items-center gap-1.5 text-sm text-soft">
          {c.is_public ? <Globe className="h-3.5 w-3.5" aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
          {plural(c.rom_count ?? c.rom_ids.length, 'jogo', 'jogos')} · {c.is_public ? 'pública' : 'só você'}
        </p>
        {editable && (
          <div className="flex flex-wrap gap-2.5 pt-1">
            {!c.is_favorite && (
              <button type="button" className="am-btn" onClick={() => openCollectionForm(c)}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Editar
              </button>
            )}
            <button
              type="button"
              className="am-btn"
              onClick={async () => {
                try {
                  await updateCollection(c, { isPublic: !c.is_public })
                  refreshGames(qc)
                  toast(c.is_public ? 'Agora só você vê.' : 'Agora é pública.')
                } catch (err) {
                  toast(err instanceof GamesError ? err.message : 'Não deu pra mudar.', true)
                }
              }}
            >
              {c.is_public ? <Lock className="h-4 w-4" aria-hidden="true" /> : <Globe className="h-4 w-4" aria-hidden="true" />}
              {c.is_public ? 'Deixar privada' : 'Deixar pública'}
            </button>
            {!c.is_favorite && (
              <button
                type="button"
                className="am-btn hover:!text-[var(--danger)]"
                onClick={() =>
                  confirmAction('Excluir coleção?', `“${c.name}” some do RomM. Os jogos continuam na biblioteca.`, 'Excluir', async () => {
                    await deleteCollection(c.id)
                    refreshGames(qc)
                    toast('Coleção excluída.')
                    navigate('/games/colecoes', { replace: true })
                  })
                }
              >
                <Trash className="h-4 w-4" aria-hidden="true" /> Excluir
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function CollectionGames({ collection, virtualId }: { collection?: Collection; virtualId?: string }) {
  const q = useQuery({
    queryKey: ['games', 'roms', collection ? `c${collection.id}` : `v${virtualId}`, collection?.rom_ids.length],
    queryFn: () => getRoms(collection ? { collectionId: collection.id } : { virtualCollectionId: virtualId }),
    enabled: !!collection || !!virtualId,
  })
  const roms = q.data?.items ?? []
  if (q.isLoading) return <GridSkeleton />
  if (q.isError) return <ErrorBox error={q.error} />
  if (!roms.length) return <Empty title="EMPTY">Marque jogos em qualquer lista e use “Coleção”.</Empty>
  return (
    <GameSelection
      roms={roms}
      bar={(picked, clear, all) => <BatchBar roms={picked} total={roms.length} onClear={clear} onAll={all} collection={collection} />}
    >
      <GameGrid>
        {roms.map((r) => (
          <GameCard key={r.id} rom={r} />
        ))}
      </GameGrid>
    </GameSelection>
  )
}

export function CollectionPage() {
  const { id = '0' } = useParams()
  const q = useQuery({ queryKey: ['games', 'collection', Number(id)], queryFn: () => getCollection(Number(id)) })
  const c = q.data
  const me = getSession()?.username
  const editable = !!c && !c.is_virtual && (!c.owner_username || c.owner_username === me)
  return (
    <GamesLayout title={c?.name ?? 'Coleção'}>
      {q.isError && <ErrorBox error={q.error} />}
      {c && <CollectionHeader c={c} editable={editable} />}
      {c && <CollectionGames collection={editable ? c : { ...c, is_virtual: true }} />}
    </GamesLayout>
  )
}

export function VirtualCollectionPage() {
  const { id = '' } = useParams()
  const name = new URLSearchParams(location.search).get('nome') ?? 'Coleção'
  return (
    <GamesLayout title={name}>
      <PageTitle kicker="AUTO · MONTADA PELO RomM" title={name} />
      <CollectionGames virtualId={id} />
    </GamesLayout>
  )
}

export function FavoritesPage() {
  const fav = useFavorites()
  return (
    <GamesLayout title="Favoritos">
      {fav.isLoading ? (
        <GridSkeleton count={5} />
      ) : fav.data ? (
        <>
          <CollectionHeader c={fav.data} editable />
          <CollectionGames collection={fav.data} />
        </>
      ) : (
        <>
          <PageTitle kicker="♥ ♥ ♥" title="Favoritos" />
          <Empty title="NO FAVORITES YET">Toque no coração de um jogo (ou marque vários e use “Favoritar”).</Empty>
        </>
      )}
    </GamesLayout>
  )
}

// ---------- gerenciar ----------

const ADMIN_TABS: Array<[string, string]> = [
  ['painel', 'Painel'],
  ['usuarios', 'Usuários'],
  ['dispositivos', 'Dispositivos'],
  ['tarefas', 'Tarefas'],
  ['atividade', 'Atividade'],
]

const SCANS: Array<[ScanType, string, string]> = [
  ['quick', 'Procurar novos', 'Só arquivos novos. Rápido.'],
  ['unmatched', 'Identificar pendentes', 'Busca metadados dos não identificados.'],
  ['update', 'Atualizar metadados', 'Rebusca capa e dados de todos.'],
  ['complete', 'Varredura completa', 'Relê tudo, com hash. Demora.'],
]

export function ManagePage() {
  const admin = getSession()?.role === 'admin'
  const qc = useQueryClient()
  const stats = useQuery({ queryKey: ['games', 'stats'], queryFn: getStats })
  const tasks = useQuery({
    queryKey: ['games', 'tasks'],
    queryFn: getTasks,
    refetchInterval: (q) => (q.state.data?.some((t) => ['queued', 'started', 'running'].includes(t.status)) ? 2500 : 15000),
  })
  const running = !!tasks.data?.some((t) => ['queued', 'started', 'running'].includes(t.status))
  const prev = useRef(running)
  useEffect(() => {
    if (prev.current && !running) {
      refreshGames(qc)
      toast('Tarefa terminou: biblioteca recarregada.')
    }
    prev.current = running
  }, [running, qc])
  const [busy, setBusy] = useState<ScanType | null>(null)
  const [params, setParams] = useSearchParams()
  const tabs = admin ? ADMIN_TABS : ADMIN_TABS.slice(0, 1)
  const tab = tabs.find(([k]) => k === params.get('aba'))?.[0] ?? 'painel'
  const version = useQuery({ queryKey: ['games', 'version'], queryFn: getVersion, staleTime: 10 * 60_000 })

  return (
    <GamesLayout title="Gerenciar">
      <PageTitle kicker="OPTIONS" title="Gerenciar" />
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
      {tab === 'usuarios' && <UsersSection />}
      {tab === 'dispositivos' && <DevicesSection />}
      {tab === 'tarefas' && <TasksSection />}
      {tab === 'atividade' && <AuditSection />}
      {tab === 'painel' && (
      <>
      <section className="ag-window space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="ag-pixel ag-pixel--16 m-0">BIBLIOTECA</h2>
          {version.data && <span className="ag-pixel text-soft">ROMM V{version.data}</span>}
        </div>
        <div className="ag-scoreboard">
          <Score label="JOGOS" value={stats.data?.ROMS ?? 0} />
          <Score label="CONSOLES" value={stats.data?.PLATFORMS ?? 0} pad={2} />
          <Score label="SAVES" value={stats.data?.SAVES ?? 0} pad={2} />
          <Score label="STATES" value={stats.data?.STATES ?? 0} pad={2} />
          <Score label="DISCO" value={formatBytes(stats.data?.TOTAL_FILESIZE_BYTES).replace(' ', '')} />
        </div>
      </section>

      {admin && (
        <section className="space-y-4">
          <header className="space-y-1.5">
            <p className="ag-pixel ag-kicker m-0">ADMIN</p>
            <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Varrer a biblioteca</h2>
          </header>
          <div className="ag-scan">
            {SCANS.map(([type, label, hint]) => (
              <button
                key={type}
                type="button"
                className="ag-scan__btn"
                disabled={running || busy !== null}
                onClick={async () => {
                  setBusy(type)
                  try {
                    await startScan(type)
                    toast(`${label}: começou.`)
                    await tasks.refetch()
                  } catch (err) {
                    toast(err instanceof GamesError ? err.message : 'Não deu pra iniciar.', true)
                  } finally {
                    setBusy(null)
                  }
                }}
              >
                <RefreshCw className={`h-5 w-5 ${busy === type ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span className="font-semibold text-text">{label}</span>
                <span className="text-[13px] text-soft">{hint}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <header className="space-y-1.5">
          <p className="ag-pixel ag-kicker m-0">LOG</p>
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Tarefas recentes</h2>
        </header>
        {tasks.isError && <ErrorBox error={tasks.error} />}
        <ul className="am-panel list-none !p-2">
          {(tasks.data ?? []).slice(0, 8).map((t, i) => (
            <li key={t.task_id ?? i} className="am-row">
              <span className={`ag-dot ag-dot--${t.status}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[15px] text-text">{t.task_name}</span>
              <span className="ag-pixel text-soft">{t.status.toUpperCase()}</span>
              <span className="w-[120px] text-right text-[13px] text-soft max-sm:hidden">{t.created_at ? new Date(t.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>
            </li>
          ))}
          {!tasks.data?.length && <li className="p-3 text-sm text-soft">Nenhuma tarefa ainda.</li>}
        </ul>
      </section>
      </>
      )}
    </GamesLayout>
  )
}
