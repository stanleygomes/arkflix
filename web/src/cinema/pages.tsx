import { useQuery } from '@tanstack/react-query'
import { Info, Play, Search } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  backdropUrl,
  getCounts,
  getGenres,
  getItems,
  getLatest,
  getNextUp,
  getResume,
  logoUrl,
  posterUrl,
  progressOf,
  runtime,
  type Item,
} from './api'
import { firstName } from '../lib/profiles'
import { CinemaLayout, PageTitle, useCinemaSession } from './CinemaLayout'
import { BatchBar } from './manage'
import { Empty, ErrorBox, Grid, GridSkeleton, ItemSelection, PosterCard, Row, Ticket, WideCard } from './ui'

// ---------- destaque (carrossel) ----------

function Hero({ items }: { items: Item[] }) {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || items.length < 2) return
    const t = setInterval(() => setI((x) => (x + 1) % items.length), 8000)
    return () => clearInterval(t)
  }, [items.length, paused])
  // arrastar com o dedo troca o destaque (só toque; o rolar vertical continua livre)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const item = items[i]
  if (!item) return null
  const go = (step: number) => setI((x) => (x + step + items.length) % items.length)
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]
    swipe.current = { x: t.clientX, y: t.clientY }
    setPaused(true)
  }
  const onTouchEnd = (e: TouchEvent) => {
    const start = swipe.current
    swipe.current = null
    setPaused(false)
    const t = e.changedTouches[0]
    if (!start || !t || items.length < 2) return
    const dx = t.clientX - start.x
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(t.clientY - start.y)) go(dx < 0 ? 1 : -1)
  }
  const logo = logoUrl(item)
  const pct = progressOf(item)
  return (
    <section
      className="cx-hero"
      aria-roledescription="carrossel"
      aria-label="Em destaque"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => {
        swipe.current = null
        setPaused(false)
      }}
    >
      {items.map((it, k) => (
        // celular: pôster em pé (o fundo largo cortado no vertical fica ruim)
        <picture key={it.Id}>
          {posterUrl(it, 720) && <source media="(max-width: 639px)" srcSet={posterUrl(it, 720) ?? ''} />}
          <img src={backdropUrl(it, 1600) ?? ''} alt="" aria-hidden="true" className={`cx-hero__bg ${k === i ? 'is-on' : ''}`} loading={k === 0 ? 'eager' : 'lazy'} />
        </picture>
      ))}
      <div className="cx-hero__shade" aria-hidden="true" />
      <div className="cx-hero__body" key={item.Id}>
        <p className="cx-marquee cx-marquee--light m-0">
          <span>{item.Type === 'Series' ? 'Série em cartaz' : 'Em cartaz'}</span>
        </p>
        {logo ? <img src={logo} alt={item.Name} className="cx-hero__logo" /> : <h2 className="cx-hero__title">{item.Name}</h2>}
        <div className="flex flex-wrap gap-2 max-sm:hidden">
          {item.ProductionYear && <Ticket tone="dark">{item.ProductionYear}</Ticket>}
          {item.RunTimeTicks ? <Ticket tone="dark">{runtime(item.RunTimeTicks)}</Ticket> : null}
          {item.OfficialRating && <Ticket tone="dark">{item.OfficialRating}</Ticket>}
          {item.Genres?.slice(0, 2).map((g) => (
            <Ticket key={g} tone="dark">
              {g}
            </Ticket>
          ))}
        </div>
        {item.Overview && <p className="cx-hero__overview">{item.Overview}</p>}
        <div className="flex flex-wrap gap-2.5">
          <Link to={item.Type === 'Series' ? `/cinema/titulo/${item.Id}` : `/cinema/assistir/${item.Id}`} className="am-btn cx-btn-light no-underline">
            <Play className="h-4 w-4 fill-current" aria-hidden="true" /> {pct ? 'Continuar' : item.Type === 'Series' ? 'Ver episódios' : 'Assistir'}
          </Link>
          <Link to={`/cinema/titulo/${item.Id}`} className="am-btn cx-btn-glass no-underline">
            <Info className="h-4 w-4" aria-hidden="true" /> Detalhes
          </Link>
        </div>
      </div>
      {items.length > 1 && (
        <div className="cx-hero__dots" role="tablist" aria-label="Escolher destaque">
          {items.map((it, k) => (
            <button key={it.Id} type="button" role="tab" aria-selected={k === i} aria-label={it.Name} onClick={() => setI(k)} />
          ))}
        </div>
      )}
    </section>
  )
}

export function CinemaHomePage() {
  const session = useCinemaSession()
  const movies = useQuery({ queryKey: ['cinema', 'latest', 'Movie'], queryFn: () => getLatest('Movie') })
  const series = useQuery({ queryKey: ['cinema', 'latest', 'Series'], queryFn: () => getLatest('Series') })
  const resume = useQuery({ queryKey: ['cinema', 'resume'], queryFn: getResume })
  const nextUp = useQuery({ queryKey: ['cinema', 'nextup'], queryFn: getNextUp })
  const favs = useQuery({ queryKey: ['cinema', 'items', 'fav-home'], queryFn: () => getItems({ types: ['Movie', 'Series'], isFavorite: true, limit: 18 }) })
  const counts = useQuery({ queryKey: ['cinema', 'counts'], queryFn: getCounts })
  const featured = useMemo(
    () => [...(movies.data ?? []), ...(series.data ?? [])].filter((i) => i.BackdropImageTags?.length).slice(0, 6),
    [movies.data, series.data],
  )
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Matinê' : hour < 18 ? 'Sessão da tarde' : 'Sessão da noite'

  return (
    <CinemaLayout title="Início">
      {/* no celular vai direto pro conteúdo: sem saudação nem contagens */}
      <header className="flex flex-wrap items-end justify-between gap-4 max-sm:hidden">
        <div className="space-y-2">
          <p className="cx-marquee m-0">
            <span>{hello}</span>
          </p>
          <h1 className="font-display text-[40px] sm:text-[52px] font-medium leading-[1.02] tracking-tight m-0">
            Pipoca pronta, <span className="giz giz--sublinhado">{firstName(session?.username)}</span>?
          </h1>
        </div>
        {counts.data && (
          <div className="flex flex-wrap gap-2">
            <Ticket tone="gold">{counts.data.MovieCount} filmes</Ticket>
            <Ticket tone="gold">{counts.data.SeriesCount} séries</Ticket>
            <Ticket tone="gold">{counts.data.EpisodeCount} episódios</Ticket>
          </div>
        )}
      </header>

      {movies.isError && <ErrorBox error={movies.error} />}
      {movies.isLoading ? <span className="skel-shimmer block aspect-[21/9] w-full rounded-[20px]" /> : <Hero items={featured} />}

      {!!resume.data?.Items.length && (
        <Row title="Continuar assistindo" kicker="Intervalo acabou">
          {resume.data.Items.map((i) => (
            <WideCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
      {!!nextUp.data?.Items.length && (
        <Row title="Próximos episódios" kicker="No próximo capítulo">
          {nextUp.data.Items.map((i) => (
            <WideCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
      {!!movies.data?.length && (
        <Row title="Filmes recém-chegados" kicker="Estreias" href="/cinema/filmes?ordem=DateCreated">
          {movies.data.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
      {!!series.data?.length && (
        <Row title="Séries recém-chegadas" kicker="Nova temporada" href="/cinema/series?ordem=DateCreated">
          {series.data.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
      {!!favs.data?.Items.length && (
        <Row title="Seus favoritos" kicker="Lugar marcado" href="/cinema/favoritos">
          {favs.data.Items.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
    </CinemaLayout>
  )
}

// ---------- filmes / séries ----------

const SORTS: Array<[string, string, 'Ascending' | 'Descending']> = [
  ['SortName', 'A–Z', 'Ascending'],
  ['DateCreated', 'Chegada', 'Descending'],
  ['PremiereDate', 'Lançamento', 'Descending'],
  ['CommunityRating', 'Nota', 'Descending'],
  ['DatePlayed', 'Vistos', 'Descending'],
]

function norm(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function LibraryPage({ type }: { type: 'Movie' | 'Series' }) {
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState('')
  const q = useDeferredValue(text)
  const sort = SORTS.find(([k]) => k === params.get('ordem')) ?? SORTS[0]
  const genre = params.get('genero') ?? ''
  const seen = params.get('visto') ?? ''
  const fav = params.get('favoritos') === '1'
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }
  const items = useQuery({
    queryKey: ['cinema', 'items', type, sort[0], genre, seen, fav],
    queryFn: () =>
      getItems({
        types: [type],
        sortBy: sort[0],
        sortOrder: sort[2],
        genres: genre ? [genre] : undefined,
        isPlayed: seen === 'sim' ? true : seen === 'nao' ? false : undefined,
        isFavorite: fav || undefined,
      }),
  })
  const genres = useQuery({ queryKey: ['cinema', 'genres', type], queryFn: () => getGenres([type]), staleTime: 10 * 60_000 })
  const list = useMemo(() => {
    const t = norm(q.trim())
    const all = items.data?.Items ?? []
    return t ? all.filter((i) => norm(`${i.Name} ${i.OriginalTitle ?? ''} ${i.ProductionYear ?? ''}`).includes(t)) : all
  }, [items.data, q])
  const label = type === 'Movie' ? 'Filmes' : 'Séries'

  return (
    <CinemaLayout title={label}>
      <PageTitle kicker={type === 'Movie' ? 'Programação' : 'Maratona'} title={label}>
        <label className="relative block w-full sm:w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-soft" aria-hidden="true" />
          <input type="search" className="input w-full !pl-9" placeholder={`Filtrar ${label.toLowerCase()}`} aria-label={`Filtrar ${label.toLowerCase()}`} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      </PageTitle>
      <div className="flex flex-wrap items-center gap-3">
        <select className="input cx-select" aria-label="Gênero" value={genre} onChange={(e) => set('genero', e.target.value)}>
          <option value="">Todos os gêneros</option>
          {genres.data?.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select className="input cx-select" aria-label="Assistido" value={seen} onChange={(e) => set('visto', e.target.value)}>
          <option value="">Vistos e não vistos</option>
          <option value="nao">Não assistidos</option>
          <option value="sim">Assistidos</option>
        </select>
        <label className="flex cursor-pointer items-center gap-2 text-[15px] text-text">
          <input type="checkbox" className="h-[18px] w-[18px] accent-[var(--accent)]" checked={fav} onChange={(e) => set('favoritos', e.target.checked ? '1' : '')} /> Só favoritos
        </label>
      </div>
      <div className="am-nav w-fit" role="group" aria-label="Ordenar">
        {SORTS.map(([k, l]) => (
          <a
            key={k}
            href={`?ordem=${k}`}
            aria-current={sort[0] === k ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault()
              set('ordem', k === 'SortName' ? '' : k)
            }}
          >
            {l}
          </a>
        ))}
      </div>
      {items.isError && <ErrorBox error={items.error} />}
      {items.isLoading ? (
        <GridSkeleton />
      ) : list.length ? (
        <ItemSelection items={list} bar={(picked, clear, all) => <BatchBar items={picked} total={list.length} onClear={clear} onAll={all} />}>
          <Grid>
            {list.map((i) => (
              <PosterCard key={i.Id} item={i} />
            ))}
          </Grid>
        </ItemSelection>
      ) : (
        <Empty title="Sessão esgotada">Nenhum título com esses filtros.</Empty>
      )}
    </CinemaLayout>
  )
}

// ---------- favoritos e coleções ----------

export function FavoritesPage() {
  const q = useQuery({ queryKey: ['cinema', 'items', 'favs'], queryFn: () => getItems({ types: ['Movie', 'Series'], isFavorite: true }) })
  const list = q.data?.Items ?? []
  return (
    <CinemaLayout title="Favoritos">
      <PageTitle kicker="Lugar marcado" title="Favoritos" />
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <GridSkeleton />
      ) : list.length ? (
        <ItemSelection items={list} bar={(picked, clear, all) => <BatchBar items={picked} total={list.length} onClear={clear} onAll={all} />}>
          <Grid>
            {list.map((i) => (
              <PosterCard key={i.Id} item={i} />
            ))}
          </Grid>
        </ItemSelection>
      ) : (
        <Empty title="Nenhum favorito">Toque no coração de um filme ou série.</Empty>
      )}
    </CinemaLayout>
  )
}

export function CollectionsPage() {
  const q = useQuery({ queryKey: ['cinema', 'boxsets'], queryFn: () => getItems({ types: ['BoxSet'] }) })
  const list = q.data?.Items ?? []
  return (
    <CinemaLayout title="Coleções">
      <PageTitle kicker="Mostras" title="Coleções" />
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <GridSkeleton count={6} />
      ) : list.length ? (
        <Grid>
          {list.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Grid>
      ) : (
        <Empty title="Nenhuma mostra">Marque filmes (caixinha no pôster) e use “Coleção” pra montar a primeira.</Empty>
      )}
    </CinemaLayout>
  )
}
