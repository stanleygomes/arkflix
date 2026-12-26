import { useQuery } from '@tanstack/react-query'
import { Info, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  backdropUrl,
  getAllItems,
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
import { byNewest, clampIndex, genreRows, pickFeatured } from './details'
import { CinemaLayout, PageTitle } from './CinemaLayout'
import { BatchBar } from './manage'
import { Empty, ErrorBox, Grid, GridSkeleton, ItemSelection, PosterCard, Row, Ticket, WideCard } from './ui'

// ---------- destaque (carrossel) ----------

function Hero({ items }: { items: Item[] }) {
  const [current, setI] = useState(0)
  // a lista pode encolher num refetch: o índice guardado não pode passar do fim
  const i = clampIndex(current, items.length)
  const [paused, setPaused] = useState(false)
  // foco do teclado dentro do destaque também pausa: a troca remonta o texto e o link
  // focado ("Assistir", "Detalhes") sumia, jogando o foco pro <body>
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (paused || focused || items.length < 2) return
    const t = setInterval(() => setI((x) => (clampIndex(x, items.length) + 1) % items.length), 8000)
    return () => clearInterval(t)
  }, [items.length, paused, focused])
  // arrastar com o dedo troca o destaque (só toque; o rolar vertical continua livre)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const item = items[i]
  if (!item) return null
  const go = (step: number) => setI((x) => (clampIndex(x, items.length) + step + items.length) % items.length)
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
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
      }}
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
  const movies = useQuery({ queryKey: ['cinema', 'latest', 'Movie'], queryFn: () => getLatest('Movie') })
  const series = useQuery({ queryKey: ['cinema', 'latest', 'Series'], queryFn: () => getLatest('Series') })
  const resume = useQuery({ queryKey: ['cinema', 'resume'], queryFn: getResume })
  const nextUp = useQuery({ queryKey: ['cinema', 'nextup'], queryFn: getNextUp })
  const favs = useQuery({ queryKey: ['cinema', 'items', 'fav-home'], queryFn: () => getItems({ types: ['Movie', 'Series'], isFavorite: true, limit: 18 }) })
  const featured = useMemo(
    () => [...(movies.data ?? []), ...(series.data ?? [])].filter((i) => i.BackdropImageTags?.length).slice(0, 6),
    [movies.data, series.data],
  )

  return (
    <CinemaLayout title="Início">
      <h1 className="sr-only">Início</h1>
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
        <Row title="Minha lista" kicker="Lugar marcado" href="/cinema/minha-lista">
          {favs.data.Items.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
    </CinemaLayout>
  )
}

// ---------- filmes / séries ----------

const LIBRARY = {
  Movie: { label: 'Filmes', path: '/cinema/filmes', all: 'Todos os filmes', empty: 'Nenhum filme por aqui ainda.' },
  Series: { label: 'Séries', path: '/cinema/series', all: 'Todas as séries', empty: 'Nenhuma série por aqui ainda.' },
}
const ROW_MAX = 18

function SelectableGrid({ items }: { items: Item[] }) {
  return (
    <ItemSelection items={items} bar={(picked, clear, all) => <BatchBar items={picked} total={items.length} onClear={clear} onAll={all} />}>
      <Grid>
        {items.map((i) => (
          <PosterCard key={i.Id} item={i} />
        ))}
      </Grid>
    </ItemSelection>
  )
}

/** A vitrine do tipo: destaque, fileiras (recentes e gêneros) e o catálogo. "Ver tudo" abre a fileira inteira (?genero= ou ?ordem=DateCreated). */
export function LibraryPage({ type }: { type: 'Movie' | 'Series' }) {
  const [params] = useSearchParams()
  const genre = params.get('genero')
  const recent = params.get('ordem') === 'DateCreated'
  const { label, path, all, empty } = LIBRARY[type]
  const items = useQuery({ queryKey: ['cinema', 'items', type], queryFn: () => getAllItems({ types: [type] }) })
  const list = useMemo(() => items.data?.Items ?? [], [items.data])
  const newest = useMemo(() => byNewest(list), [list])
  const featured = useMemo(() => pickFeatured(list), [list])
  const rows = useMemo(() => genreRows(list), [list])
  // o layout só volta pro topo quando o caminho muda; aqui muda só a busca da URL
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [genre, recent])

  if (genre || recent) {
    const shown = genre ? list.filter((i) => i.Genres?.includes(genre)) : newest
    return (
      <CinemaLayout title={genre ?? 'Recém-chegados'}>
        <PageTitle kicker={label} title={genre ?? 'Recém-chegados'}>
          <Link to={path} className="am-link inline-flex min-h-[44px] items-center">
            {all}
          </Link>
        </PageTitle>
        {items.isError && <ErrorBox error={items.error} />}
        {items.isLoading ? <GridSkeleton /> : shown.length ? <SelectableGrid items={shown} /> : items.isError ? null : <Empty title="Sessão esgotada">Nenhum título aqui.</Empty>}
      </CinemaLayout>
    )
  }

  return (
    <CinemaLayout title={label}>
      <h1 className="sr-only">{label}</h1>
      {items.isError && <ErrorBox error={items.error} />}
      {items.isLoading ? (
        <>
          <span className="skel-shimmer block aspect-[21/9] w-full rounded-[20px]" />
          <GridSkeleton count={6} />
        </>
      ) : list.length ? (
        <>
          <Hero items={featured} />
          <Row title="Recém-chegados" href={`${path}?ordem=DateCreated`}>
            {newest.slice(0, ROW_MAX).map((i) => (
              <PosterCard key={i.Id} item={i} />
            ))}
          </Row>
          {rows.map((r) => (
            <Row key={r.genre} title={r.genre} href={`${path}?genero=${encodeURIComponent(r.genre)}`}>
              {r.items.slice(0, ROW_MAX).map((i) => (
                <PosterCard key={i.Id} item={i} />
              ))}
            </Row>
          ))}
          <section className="space-y-4" aria-labelledby="catalogo">
            <h2 id="catalogo" className="font-display text-[26px] font-medium tracking-tight m-0">
              {all}
            </h2>
            <SelectableGrid items={list} />
          </section>
        </>
      ) : items.isError ? null : (
        <Empty title="Sala vazia">{empty}</Empty>
      )}
    </CinemaLayout>
  )
}

// ---------- minha lista (os favoritos do servidor) e coleções ----------

export function MyListPage() {
  const q = useQuery({ queryKey: ['cinema', 'items', 'favs'], queryFn: () => getAllItems({ types: ['Movie', 'Series'], isFavorite: true }) })
  const list = q.data?.Items ?? []
  return (
    <CinemaLayout title="Minha lista">
      <h1 className="sr-only">Minha lista</h1>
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
      ) : q.isError ? null : (
        <Empty title="Sua lista está vazia">Abra um filme ou série e toque em “Minha lista”.</Empty>
      )}
    </CinemaLayout>
  )
}

export function CollectionsPage() {
  const q = useQuery({ queryKey: ['cinema', 'boxsets'], queryFn: () => getAllItems({ types: ['BoxSet'] }) })
  const list = q.data?.Items ?? []
  return (
    <CinemaLayout title="Coleções">
      <h1 className="sr-only">Coleções</h1>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading ? (
        <GridSkeleton count={6} />
      ) : list.length ? (
        <Grid>
          {list.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Grid>
      ) : q.isError ? null : (
        <Empty title="Nenhuma mostra">Marque filmes (caixinha no pôster) e use “Coleção” pra montar a primeira.</Empty>
      )}
    </CinemaLayout>
  )
}
