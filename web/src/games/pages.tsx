import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dices, Pencil, Search } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  formatBytes,
  getPlatform,
  getPlatforms,
  getRoms,
  getStats,
  platformName,
  plural,
  releaseYear,
  renamePlatform,
  STATUS_LABEL,
  type Rom,
  type RomStatus,
} from './api'
import { firstName } from '../lib/profiles'
import { SketchArrow } from '../components/Sketch'
import { GamesLayout, PageTitle, useGamesSession } from './GamesLayout'
import { BatchBar, refreshGames } from './manage'
import { BoxArt, ConsoleTag, consoleColor, Empty, ErrorBox, GameCard, GameGrid, GameSelection, GridSkeleton, Hearts, PlatformCard, Score, toast } from './ui'

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** A biblioteca inteira numa chamada (RomM pagina até 500): filtros e prateleiras no navegador. */
export function useLibrary() {
  return useQuery({ queryKey: ['games', 'roms', 'all'], queryFn: () => getRoms({ limit: 500 }), staleTime: 60_000 })
}

function visible(roms: Rom[]): Rom[] {
  return roms.filter((r) => !r.rom_user.hidden)
}

function Shelf({ title, kicker, href, roms }: { title: string; kicker: string; href?: string; roms: Rom[] }) {
  if (!roms.length) return null
  return (
    <section className="am-shelf">
      <header className="flex items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="ag-pixel ag-kicker m-0">{kicker}</p>
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">{title}</h2>
        </div>
        {href && (
          <Link to={href} className="am-link shrink-0 inline-flex items-center">
            Ver tudo
            <SketchArrow />
          </Link>
        )}
      </header>
      <div className="am-shelf__track ag-shelf">
        {roms.map((r) => (
          <GameCard key={r.id} rom={r} />
        ))}
      </div>
    </section>
  )
}

// ---------- início ----------

export function GamesHomePage() {
  const session = useGamesSession()
  const lib = useLibrary()
  const stats = useQuery({ queryKey: ['games', 'stats'], queryFn: getStats })
  const platforms = useQuery({ queryKey: ['games', 'platforms'], queryFn: getPlatforms })
  const roms = useMemo(() => visible(lib.data?.items ?? []), [lib.data])
  const [seed, setSeed] = useState(() => Math.random())

  const played = useMemo(
    () => roms.filter((r) => r.rom_user.last_played).sort((a, b) => (b.rom_user.last_played ?? '').localeCompare(a.rom_user.last_played ?? '')).slice(0, 12),
    [roms],
  )
  const playing = useMemo(() => roms.filter((r) => r.rom_user.now_playing || r.rom_user.status === 'incomplete'), [roms])
  const backlog = useMemo(() => roms.filter((r) => r.rom_user.backlogged), [roms])
  const added = useMemo(() => [...roms].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')).slice(0, 12), [roms])
  const pick = roms.length ? roms[Math.floor(seed * roms.length)] : null

  return (
    <GamesLayout title="Início">
      <header className="ag-hud">
        <div className="space-y-2">
          <p className="ag-pixel ag-kicker m-0">PLAYER 1 READY</p>
          <h1 className="font-display text-[40px] sm:text-[52px] font-medium leading-[1.02] tracking-tight m-0">
            Bora jogar, <span className="giz giz--sublinhado">{firstName(session?.username)}</span>
          </h1>
        </div>
        <div className="ag-scoreboard" aria-label="Placar da biblioteca">
          <Score label="JOGOS" value={stats.data?.ROMS ?? 0} />
          <Score label="CONSOLES" value={stats.data?.PLATFORMS ?? 0} pad={2} />
          <Score label="SAVES" value={(stats.data?.SAVES ?? 0) + (stats.data?.STATES ?? 0)} pad={2} />
          <Score label="DISCO" value={formatBytes(stats.data?.TOTAL_FILESIZE_BYTES).replace(' ', '')} />
        </div>
      </header>

      {lib.isError && <ErrorBox error={lib.error} />}
      {lib.isLoading && <GridSkeleton count={5} />}

      {pick && (
        <section className="ag-pick" aria-label="Sorteio">
          <Link to={`/games/jogo/${pick.id}`} className="ag-pick__art">
            <BoxArt rom={pick} large />
          </Link>
          <div className="space-y-3">
            <p className="ag-pixel ag-kicker m-0">? RANDOM ?</p>
            <h2 className="font-display text-[30px] sm:text-[38px] font-medium leading-[1.05] tracking-tight m-0">{pick.name}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <ConsoleTag slug={pick.platform_slug} name={pick.platform_display_name} />
              {releaseYear(pick) && <span className="text-sm text-soft">{releaseYear(pick)}</span>}
              {pick.rom_user.rating > 0 && <Hearts value={pick.rom_user.rating} label="Sua nota" />}
            </div>
            {pick.summary && <p className="m-0 line-clamp-3 text-[15px] text-body">{pick.summary}</p>}
            <div className="flex flex-wrap gap-2.5 pt-1">
              <Link to={`/games/jogo/${pick.id}`} className="am-btn am-btn--ink no-underline">
                Ver jogo
              </Link>
              <button type="button" className="am-btn" onClick={() => setSeed(Math.random())}>
                <Dices className="h-4 w-4" aria-hidden="true" /> Sortear outro
              </button>
            </div>
          </div>
        </section>
      )}

      <Shelf title="Continue jogando" kicker="CONTINUE?" roms={played} href="/games/jogos?ordem=last_played" />
      <Shelf title="Jogando agora" kicker="NOW PLAYING" roms={playing} href="/games/jogos?status=incomplete" />
      <Shelf title="Na fila" kicker="NEXT STAGE" roms={backlog} href="/games/jogos?fila=1" />

      {!!platforms.data?.length && (
        <section className="am-shelf">
          <header className="flex items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="ag-pixel ag-kicker m-0">SELECT CONSOLE</p>
              <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Consoles</h2>
            </div>
            <Link to="/games/consoles" className="am-link shrink-0 inline-flex items-center">
              Ver tudo
              <SketchArrow />
            </Link>
          </header>
          <div className="am-shelf__track ag-consoles-track">
            {platforms.data.map((p) => (
              <PlatformCard key={p.id} platform={p} />
            ))}
          </div>
        </section>
      )}

      <Shelf title="Adicionados recentemente" kicker="NEW CHALLENGERS" roms={added} href="/games/jogos?ordem=created_at" />
    </GamesLayout>
  )
}

// ---------- jogos (filtros) ----------

const ORDERS: Array<[string, string]> = [
  ['name', 'A–Z'],
  ['created_at', 'Adicionados'],
  ['last_played', 'Jogados'],
  ['release', 'Lançamento'],
  ['rating', 'Sua nota'],
]

function sortRoms(roms: Rom[], order: string): Rom[] {
  const out = [...roms]
  if (order === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  if (order === 'created_at') out.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  if (order === 'last_played') out.sort((a, b) => (b.rom_user.last_played ?? '').localeCompare(a.rom_user.last_played ?? ''))
  if (order === 'release') out.sort((a, b) => (b.metadatum?.first_release_date ?? 0) - (a.metadatum?.first_release_date ?? 0))
  if (order === 'rating') out.sort((a, b) => b.rom_user.rating - a.rom_user.rating)
  return out
}

export function GamesListPage() {
  const lib = useLibrary()
  const platforms = useQuery({ queryKey: ['games', 'platforms'], queryFn: getPlatforms })
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const q = useDeferredValue(text)
  const order = params.get('ordem') ?? 'name'
  const platform = Number(params.get('console') || 0)
  const status = (params.get('status') || '') as RomStatus | ''
  const genre = params.get('genero') ?? ''
  const backlog = params.get('fila') === '1'
  const hidden = params.get('escondidos') === '1'

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const all = useMemo(() => lib.data?.items ?? [], [lib.data])
  const genres = useMemo(() => [...new Set(all.flatMap((r) => r.metadatum?.genres ?? []))].sort(), [all])
  const roms = useMemo(() => {
    const t = norm(q.trim())
    let list = all.filter((r) => (hidden ? r.rom_user.hidden : !r.rom_user.hidden))
    if (t) list = list.filter((r) => norm(`${r.name} ${r.platform_display_name} ${(r.metadatum?.franchises ?? []).join(' ')}`).includes(t))
    if (platform) list = list.filter((r) => r.platform_id === platform)
    if (status) list = list.filter((r) => r.rom_user.status === status || (status === 'incomplete' && r.rom_user.now_playing))
    if (genre) list = list.filter((r) => r.metadatum?.genres?.includes(genre))
    if (backlog) list = list.filter((r) => r.rom_user.backlogged)
    return sortRoms(list, order)
  }, [all, q, platform, status, genre, backlog, hidden, order])

  return (
    <GamesLayout title="Jogos">
      <PageTitle kicker="LIBRARY" title="Jogos">
        <label className="relative block w-full sm:w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-soft" aria-hidden="true" />
          <input type="search" className="input w-full !pl-9" placeholder="Filtrar jogos" aria-label="Filtrar jogos" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      </PageTitle>

      <div className="ag-filters">
        <select className="input ag-select" aria-label="Console" value={platform || ''} onChange={(e) => setParam('console', e.target.value)}>
          <option value="">Todos os consoles</option>
          {platforms.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {platformName(p)}
            </option>
          ))}
        </select>
        <select className="input ag-select" aria-label="Status" value={status} onChange={(e) => setParam('status', e.target.value)}>
          <option value="">Qualquer status</option>
          {(Object.keys(STATUS_LABEL) as RomStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select className="input ag-select" aria-label="Gênero" value={genre} onChange={(e) => setParam('genero', e.target.value)}>
          <option value="">Todos os gêneros</option>
          {genres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <label className="ag-check">
          <input type="checkbox" checked={backlog} onChange={(e) => setParam('fila', e.target.checked ? '1' : '')} /> Na fila
        </label>
        <label className="ag-check">
          <input type="checkbox" checked={hidden} onChange={(e) => setParam('escondidos', e.target.checked ? '1' : '')} /> Escondidos
        </label>
      </div>
      <div className="am-nav w-fit" role="group" aria-label="Ordenar">
        {ORDERS.map(([k, label]) => (
          <a
            key={k}
            href={`?ordem=${k}`}
            aria-current={order === k ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault()
              setParam('ordem', k === 'name' ? '' : k)
            }}
          >
            {label}
          </a>
        ))}
      </div>

      {lib.isError && <ErrorBox error={lib.error} />}
      {lib.isLoading ? (
        <GridSkeleton />
      ) : roms.length ? (
        <GameSelection roms={roms} bar={(picked, clear, allSel) => <BatchBar roms={picked} total={roms.length} onClear={clear} onAll={allSel} />}>
          <p className="ag-pixel ag-count m-0">{String(roms.length).padStart(3, '0')} / {String(all.length).padStart(3, '0')}</p>
          <GameGrid>
            {roms.map((r) => (
              <GameCard key={r.id} rom={r} />
            ))}
          </GameGrid>
        </GameSelection>
      ) : (
        <Empty title="GAME OVER">Nenhum jogo com esses filtros.</Empty>
      )}
    </GamesLayout>
  )
}

// ---------- consoles ----------

export function PlatformsPage() {
  const q = useQuery({ queryKey: ['games', 'platforms'], queryFn: getPlatforms })
  const list = useMemo(() => [...(q.data ?? [])].sort((a, b) => (a.generation ?? 0) - (b.generation ?? 0) || a.name.localeCompare(b.name)), [q.data])
  return (
    <GamesLayout title="Consoles">
      <PageTitle kicker="SELECT CONSOLE" title="Consoles" />
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <GridSkeleton count={6} />
      ) : (
        <div className="ag-consoles">
          {list.map((p) => (
            <PlatformCard key={p.id} platform={p} />
          ))}
        </div>
      )}
    </GamesLayout>
  )
}

export function PlatformPage() {
  const { id = '0' } = useParams()
  const pid = Number(id)
  const qc = useQueryClient()
  const session = useGamesSession()
  const p = useQuery({ queryKey: ['games', 'platform', pid], queryFn: () => getPlatform(pid) })
  const lib = useLibrary()
  const roms = useMemo(() => sortRoms(visible((lib.data?.items ?? []).filter((r) => r.platform_id === pid)), 'name'), [lib.data, pid])
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const platform = p.data
  const color = consoleColor(platform?.slug)

  return (
    <GamesLayout title={platform ? platformName(platform) : 'Console'}>
      {p.isError && <ErrorBox error={p.error} />}
      <section className="ag-console-hero" style={{ '--ag-c': color } as React.CSSProperties}>
        <div className="ag-console-hero__logo">{platform?.url_logo ? <img src={platform.url_logo} alt="" /> : null}</div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="ag-pixel ag-kicker m-0 !text-white/80">{platform?.generation && platform.generation > 0 ? `GEN ${platform.generation}` : 'CONSOLE'}</p>
          {renaming && platform ? (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={async (e) => {
                e.preventDefault()
                try {
                  await renamePlatform(platform.id, name.trim())
                  refreshGames(qc)
                  toast(name.trim() ? 'Nome do console salvo.' : 'Nome original de volta.')
                  setRenaming(false)
                } catch {
                  toast('Não deu pra renomear.', true)
                }
              }}
            >
              <input className="input min-w-[240px]" value={name} placeholder={platform.display_name} onChange={(e) => setName(e.target.value)} aria-label="Nome do console" />
              <button type="submit" className="am-btn am-btn--ink">
                Salvar
              </button>
              <button type="button" className="am-btn" onClick={() => setRenaming(false)}>
                Cancelar
              </button>
            </form>
          ) : (
            <h1 className="font-display text-[40px] sm:text-[54px] font-medium leading-[1] tracking-tight m-0 !text-white">{platform ? platformName(platform) : '…'}</h1>
          )}
          <p className="m-0 text-white/80">
            {plural(platform?.rom_count ?? 0, 'jogo', 'jogos')} · {formatBytes(platform?.fs_size_bytes)}
            {platform?.custom_name ? ` · ${platform.display_name}` : ''}
          </p>
        </div>
        {session?.role === 'admin' && platform && !renaming && (
          <button
            type="button"
            className="am-icon-btn !h-11 !w-11 !text-white bg-white/15"
            aria-label="Renomear console"
            title="Renomear (só aqui; a pasta não muda)"
            onClick={() => {
              setName(platform.custom_name ?? '')
              setRenaming(true)
            }}
          >
            <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}
      </section>
      {lib.isLoading ? (
        <GridSkeleton />
      ) : roms.length ? (
        <GameSelection roms={roms} bar={(picked, clear, all) => <BatchBar roms={picked} total={roms.length} onClear={clear} onAll={all} />}>
          <GameGrid>
            {roms.map((r) => (
              <GameCard key={r.id} rom={r} showPlatform={false} />
            ))}
          </GameGrid>
        </GameSelection>
      ) : (
        <Empty title="NO GAMES">Nenhum jogo visível neste console.</Empty>
      )}
    </GamesLayout>
  )
}
