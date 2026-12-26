import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Clapperboard, Download, FolderPlus, ListChecks, ListPlus, LoaderCircle, Pencil, Play, RefreshCw, Trash, X } from 'lucide-react'
import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  backdropUrl,
  CinemaError,
  deleteItem,
  editItem,
  episodeLabel,
  formatBytes,
  downloadUrl,
  getEpisodes,
  getItem,
  warmStream,
  getItems,
  getSeasons,
  getSimilar,
  logoUrl,
  posterUrl,
  plural,
  progressOf,
  refreshItem,
  removeFromCollection,
  runtime,
  thumbUrl,
  type Item,
} from './api'
import { CastButton, useCastState } from './cast/CastButton'
import { PlayLink } from './cast/PlayLink'
import { HeroTrailer } from './HeroTrailer'
import { canPlayBackground, criticBadges, currentEpisode, episodeTitle, languages, peopleOf, ratingLabel, sectionOf, trailerEmbed, trailerKey } from './details'
import { CinemaLayout, useCinemaSession } from './CinemaLayout'
import { confirmAction, markFavorite, markPlayed, openCollection, refreshCinema, SHOW_COLLECTIONS } from './manage'
import { Empty, ErrorBox, Grid, Img, Modal, PosterCard, ProgressLine, Row, toast } from './ui'

export function DetailPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['cinema', 'item', id], queryFn: () => getItem(id) })
  const item = q.data
  // quem abre um filme costuma dar play: o começo já fica pronto
  useEffect(() => {
    if (item?.Type === 'Movie') warmStream(item)
  }, [item])
  // episódio aberto direto: mostra a série
  if (item?.Type === 'Episode' && item.SeriesId) return <EpisodeRedirect seriesId={item.SeriesId} />
  return (
    <CinemaLayout title={item?.Name ?? 'Título'} section={sectionOf(item?.Type)} bleed={item ? <TitleHero item={item} /> : q.isError ? undefined : <span className="skel-shimmer block aspect-[21/9] w-full rounded-[20px]" />}>
      {q.isError && <ErrorBox error={q.error} />}
      {item && <Body key={item.Id} item={item} />}
    </CinemaLayout>
  )
}

function EpisodeRedirect({ seriesId }: { seriesId: string }) {
  const navigate = useNavigate()
  useEffect(() => {
    void navigate(`/cinema/titulo/${seriesId}`, { replace: true })
  }, [seriesId, navigate])
  return null
}

function TitleHero({ item }: { item: Item }) {
  const qc = useQueryClient()
  const logo = logoUrl(item)
  const [logoOk, setLogoOk] = useState(true)
  const bg = backdropUrl(item, 1800)
  const fav = !!item.UserData?.IsFavorite
  const played = !!item.UserData?.Played
  const pct = progressOf(item)
  const isBox = item.Type === 'BoxSet'
  const [trailerOpen, setTrailerOpen] = useState(false)
  const [bgDone, setBgDone] = useState(false)
  const cast = useCastState()
  const key = trailerKey(item)
  const playBg =
    !bgDone &&
    canPlayBackground({
      key,
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
      saveData: (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ?? false,
      castActive: cast.phase !== 'off',
    })
  const showLogo = !!logo && logoOk
  const scores = scoresOf(item)
  return (
    <section className={`cx-title ${bg ? '' : 'is-flat'}`}>
      {bg && <img src={bg} alt="" aria-hidden="true" className="cx-title__bg" />}
      {playBg && key && <HeroTrailer videoKey={key} hold={trailerOpen} onEnd={() => setBgDone(true)} />}
      <div className="cx-hero__shade" aria-hidden="true" />
      <div className="cx-title__body">
        <Img src={posterUrl(item, 500)} alt={`Pôster de ${item.Name}`} className="cx-title__poster" eager />
        <div className="cx-title__info">
          {/* logo só na tela larga: no celular o nome em texto lê melhor que logo escura sobre o fundo */}
          {showLogo && <img src={logo} alt="" aria-hidden="true" className="cx-title__logo" onError={() => setLogoOk(false)} />}
          <h1 className={`cx-title__name ${showLogo ? 'has-logo' : ''}`}>{item.Name}</h1>
          <p className="cx-title__meta">
            {metaOf(item).map((m, i) => (
              <span key={i}>{m}</span>
            ))}
            {item.OfficialRating && (
              <span className="cx-title__age" title={ratingLabel(item.OfficialRating)} aria-label={`Classificação: ${ratingLabel(item.OfficialRating)}`}>
                {item.OfficialRating}
              </span>
            )}
          </p>
          {scores.length > 0 && (
            <p className="cx-title__scores">
              {scores.map((s) => (
                <span key={s.key} aria-label={s.label}>
                  <b>{s.name}</b> {s.value}
                </span>
              ))}
            </p>
          )}

          {/* na série a sinopse mora aqui, curta: embaixo do hero vêm direto os episódios */}
          {item.Type === 'Series' && item.Overview && <p className="cx-title__overview">{item.Overview}</p>}

          <div className="cx-title__cta">
            {item.Type === 'Movie' && (
              <>
                <PlayLink id={item.Id} className="am-btn cx-btn-light cx-play no-underline">
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" /> {pct ? `Continuar de ${Math.round(pct)}%` : 'Assistir'}
                </PlayLink>
                <CastButton item={item} />
              </>
            )}
            {item.Type === 'Series' && <NextEpisodeButton series={item} />}
          </div>

          <div className="cx-acts" role="group" aria-label="Ações">
            <TrailerButton item={item} open={trailerOpen} setOpen={setTrailerOpen} />
            {!isBox && (
              <button type="button" className={`cx-act ${played ? 'is-on' : ''}`} aria-pressed={played} title={played ? 'Marcar como não assistido' : 'Marcar como assistido'} onClick={() => void markPlayed(qc, [item], !played)}>
                <Check aria-hidden="true" />
                <span>Assistido</span>
              </button>
            )}
            <button type="button" className={`cx-act ${fav ? 'is-fav' : ''}`} aria-pressed={fav} title={fav ? 'Tirar da minha lista' : 'Pôr na minha lista'} onClick={() => void markFavorite(qc, [item], !fav)}>
              {fav ? <ListChecks aria-hidden="true" /> : <ListPlus aria-hidden="true" />}
              <span>Minha lista</span>
            </button>
            {SHOW_COLLECTIONS && !isBox && (
              <button type="button" className="cx-act" title="Pôr numa coleção" onClick={() => openCollection([item])}>
                <FolderPlus aria-hidden="true" />
                <span>Coleção</span>
              </button>
            )}
            {item.Type === 'Movie' && <DownloadLink id={item.Id} name={item.Name} />}
          </div>
        </div>
      </div>
    </section>
  )
}

/** Linha de fatos do hero: série diz o que é; filme não precisa. */
function metaOf(item: Item): string[] {
  const year = item.ProductionYear
    ? item.Type === 'Series' && item.EndDate
      ? `${item.ProductionYear}–${new Date(item.EndDate).getFullYear()}`
      : String(item.ProductionYear)
    : ''
  return [
    item.Type === 'Series' ? 'Série' : item.Type === 'BoxSet' ? 'Coleção' : '',
    year,
    item.Type === 'Movie' && item.RunTimeTicks ? runtime(item.RunTimeTicks) : '',
    item.Type === 'Series' && item.ChildCount ? plural(item.ChildCount, 'temporada', 'temporadas') : '',
  ].filter(Boolean)
}

/** Notas com o nome escrito (o emoji sozinho não diz de onde vem). */
function scoresOf(item: Item): Array<{ key: string; name: string; value: string; label: string }> {
  const names = { imdb: 'IMDb', rt: 'Rotten', mc: 'Metacritic' } as const
  const out: Array<{ key: string; name: string; value: string; label: string }> = criticBadges(item).map((b) => ({ key: b.key, name: names[b.key], value: b.value, label: b.label }))
  if (!item.ImdbRating && item.CommunityRating) {
    const v = item.CommunityRating.toFixed(1).replace('.', ',')
    out.unshift({ key: 'community', name: '★', value: v, label: `Nota do público: ${v} de 10` })
  }
  return out
}

function TrailerButton({ item, open, setOpen }: { item: Item; open: boolean; setOpen: (v: boolean) => void }) {
  const key = trailerKey(item)
  if (!key) return null
  return (
    <>
      <button type="button" className="cx-act" onClick={() => setOpen(true)}>
        <Clapperboard aria-hidden="true" />
        <span>Trailer</span>
      </button>
      {open && (
        <Modal title={`Trailer: ${item.Name}`} onClose={() => setOpen(false)} wide>
          <div className="cx-trailer">
            <iframe
              src={trailerEmbed(key)}
              title={`Trailer de ${item.Name}`}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </Modal>
      )}
    </>
  )
}

/** O episódio da vez: o botão "Continuar" e a temporada que abre primeiro. */
function useCurrentEpisode(seriesId: string) {
  return useQuery({ queryKey: ['cinema', 'series-next', seriesId], queryFn: async () => currentEpisode((await getEpisodes(seriesId)).Items) })
}

function NextEpisodeButton({ series }: { series: Item }) {
  const q = useCurrentEpisode(series.Id)
  const ep = q.data
  useEffect(() => {
    if (ep) void getItem(ep.Id).then(warmStream, () => {})
  }, [ep])
  if (q.isLoading) return <span className="skel-shimmer cx-play rounded-[12px]" aria-hidden="true" />
  if (!ep) return null
  const pct = progressOf(ep)
  return (
    <>
      <PlayLink id={ep.Id} className="am-btn cx-btn-light cx-play no-underline">
        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
        {pct ? 'Continuar' : 'Assistir'} {episodeLabel(ep)}
      </PlayLink>
      <CastButton item={ep} />
    </>
  )
}

function Body({ item }: { item: Item }) {
  const session = useCinemaSession()
  const similar = useQuery({ queryKey: ['cinema', 'similar', item.Id], queryFn: () => getSimilar(item.Id), enabled: item.Type !== 'BoxSet' })

  const related = similar.data?.Items ?? []

  if (item.Type === 'Series') return <SeriesTabs series={item} related={related} isAdmin={!!session?.isAdmin} />

  return (
    <>
      <Synopsis item={item} />
      {item.Type === 'BoxSet' && <BoxSetItems box={item} />}
      <Details item={item} />
      {related.length > 0 && (
        <Row title="Se você gostou" kicker="Na mesma sessão">
          {related.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Row>
      )}
      {session?.isAdmin && <AdminTools item={item} />}
    </>
  )
}

// ---------- série: abas ----------

const seasonKey = (s: Item) => String(s.IndexNumber ?? s.Id)

type SeriesTab = 'episodios' | 'relacionados' | 'detalhes'

/** Episódios primeiro; o resto da informação fica a um toque, sem empurrar a lista pra baixo. */
function SeriesTabs({ series, related, isAdmin }: { series: Item; related: Item[]; isAdmin: boolean }) {
  const [tab, setTab] = useState<SeriesTab>('episodios')
  // a temporada mora no endereço (?temporada=2): voltar do player cai na mesma
  const [params, setParams] = useSearchParams()
  const now = useCurrentEpisode(series.Id)
  const seasons = useQuery({ queryKey: ['cinema', 'seasons', series.Id], queryFn: () => getSeasons(series.Id) })
  const list = seasons.data?.Items ?? []
  const wanted = params.get('temporada')
  const season = (list.find((s) => seasonKey(s) === wanted) ?? list.find((s) => s.Id === now.data?.SeasonId) ?? list[0])?.Id ?? null
  const keepSeason = (id: string | null) => {
    const s = list.find((x) => x.Id === id)
    if (s && seasonKey(s) !== wanted) setParams((p) => (p.set('temporada', seasonKey(s)), p), { replace: true })
  }

  const tabs: Array<[SeriesTab, string]> = [['episodios', 'Episódios']]
  if (related.length) tabs.push(['relacionados', 'Relacionados'])
  tabs.push(['detalhes', 'Detalhes'])

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = tabs.findIndex(([id]) => id === tab)
    const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setTab(tabs[to][0])
    document.getElementById(`aba-${tabs[to][0]}`)?.focus()
  }

  return (
    <div className="tabs cx-tabs">
      <div className="cx-tabs__bar">
        <div role="tablist" aria-label="Seções da série" onKeyDown={onKey}>
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`aba-${id}`}
              aria-selected={tab === id}
              aria-controls={tab === id ? `painel-${id}` : undefined}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'episodios' && list.length > 1 && (
          <span className="cx-season">
            <select className="input w-full min-h-[44px] !appearance-none !bg-none !pr-10 !font-semibold" aria-label="Temporada" value={season ?? ''} onChange={(e) => keepSeason(e.target.value)}>
              {list.map((s) => (
                <option key={s.Id} value={s.Id}>
                  {s.Name}
                  {s.UserData?.UnplayedItemCount ? ` · ${s.UserData.UnplayedItemCount} pra ver` : ''}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </span>
        )}
      </div>
      <div role="tabpanel" id={`painel-${tab}`} aria-labelledby={`aba-${tab}`}>
        {tab === 'episodios' && (seasons.isError ? <ErrorBox error={seasons.error} /> : <Episodes seriesId={series.Id} seasonId={season} loading={seasons.isLoading || (!wanted && now.isLoading)} onPlay={() => keepSeason(season)} />)}
        {tab === 'relacionados' && (
          <Grid>
            {related.map((i) => (
              <PosterCard key={i.Id} item={i} />
            ))}
          </Grid>
        )}
        {tab === 'detalhes' && (
          <div className="space-y-10">
            <Synopsis item={series} />
            <Details item={series} />
            {isAdmin && <AdminTools item={series} />}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------- sinopse ----------

function Synopsis({ item }: { item: Item }) {
  const [more, setMore] = useState(false)
  // na série esta é a aba Detalhes: o texto curto já está no hero, aqui vai inteiro
  const long = item.Type !== 'Series' && (item.Overview?.length ?? 0) > 280
  const tagline = item.Taglines?.[0]
  if (!item.Overview && !tagline && !item.Genres?.length) return null
  return (
    <section className="cx-synopsis" aria-label="Sinopse">
      {tagline && <p className="cx-synopsis__tag">“{tagline}”</p>}
      {item.Overview ? (
        <>
          <p className={`m-0 whitespace-pre-line text-[16px] leading-relaxed text-body ${long && !more ? 'line-clamp-4' : ''}`}>{item.Overview}</p>
          {long && (
            <button type="button" className="cx-more" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? 'Menos' : 'Ler mais'}
            </button>
          )}
        </>
      ) : (
        <p className="m-0 text-soft">Sem sinopse.</p>
      )}
      {(!!item.Genres?.length || (item.OriginalTitle && item.OriginalTitle !== item.Name)) && (
        <p className="m-0 text-[14px] text-soft">
          {[item.Genres?.join(' · '), item.OriginalTitle && item.OriginalTitle !== item.Name ? `Título original: ${item.OriginalTitle}` : ''].filter(Boolean).join('  —  ')}
        </p>
      )}
    </section>
  )
}

// ---------- créditos e ficha ----------

function Details({ item }: { item: Item }) {
  const session = useCinemaSession()
  const source = item.MediaSources?.[0]
  const streams = source?.MediaStreams
  const video = streams?.find((s) => s.Type === 'Video')
  const audio = languages(streams, 'Audio')
  const subs = languages(streams, 'Subtitle')
  const groups: Array<[string, string[]]> = [
    [item.Type === 'Series' ? 'Criação' : 'Direção', peopleOf(item.People, item.Type === 'Series' ? 'Creator' : 'Director').map((p) => p.Name)],
    ['Elenco', peopleOf(item.People, 'Actor').map((p) => p.Name)],
    ['Roteiro', peopleOf(item.People, 'Writer').map((p) => p.Name)],
    ['Produção', peopleOf(item.People, 'Producer').map((p) => p.Name)],
    ['Estúdio', (item.Studios ?? []).map((s) => s.Name)],
  ]
  const credits = groups.filter(([, v]) => v.length > 0)
  const rating = item.OfficialRating ? [ratingLabel(item.OfficialRating), ...(item.RatingDescriptors ?? [])].join(' · ') : ''
  const specs: Array<[string, string, boolean?]> = [
    ['Classificação', rating],
    ['Áudio', audio.join(', ')],
    ['Legendas', subs.join(', ')],
    ['Estreia', item.PremiereDate ? new Date(item.PremiereDate).toLocaleDateString('pt-BR') : ''],
    ['Vídeo', video ? `${video.Codec?.toUpperCase()} · ${video.Width}×${video.Height}` : ''],
    ['Arquivo', source?.Size ? `${source.Container?.toUpperCase()} · ${formatBytes(source.Size)}` : ''],
    ['Você viu', item.UserData?.PlayCount ? `${item.UserData.PlayCount}×` : ''],
    ['Caminho', session?.isAdmin && item.Path ? item.Path : '', true],
  ]
  const facts = specs.filter(([, v]) => !!v)
  if (!credits.length && !facts.length) return null

  return (
    <div className="cx-details">
      {credits.length > 0 && (
        <section className="cx-info" aria-label="Criadores e elenco">
          <h2 className="cx-info__h">Criadores e elenco</h2>
          <dl className="cx-credits">
            {credits.map(([label, names]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{names.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {facts.length > 0 && (
        // detalhe técnico fica recolhido: quase ninguém precisa dele pra decidir o que ver
        <details className="cx-info cx-fold">
          <summary className="cx-info__h">Ficha técnica</summary>
          <dl className="cx-credits cx-credits--pairs">
            {facts.map(([label, value, mono]) => (
              <Spec key={label} label={label} value={value} mono={mono} />
            ))}
          </dl>
        </details>
      )}
    </div>
  )
}

function Spec({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={mono ? 'font-mono text-[12px] break-all' : ''}>{value}</dd>
    </div>
  )
}

/** Baixa o arquivo original; o servidor manda como anexo, então não sai da página. */
function DownloadLink({ id, name }: { id: string; name?: string }) {
  return (
    <a href={downloadUrl(id)} download className="cx-act" title="Baixar" aria-label={`Baixar ${name ?? ''}`.trim()}>
      <Download aria-hidden="true" />
      <span aria-hidden="true">Baixar</span>
    </a>
  )
}

// ---------- episódios ----------

function Episodes({ seriesId, seasonId, loading, onPlay }: { seriesId: string; seasonId: string | null; loading: boolean; onPlay: () => void }) {
  const eps = useQuery({ queryKey: ['cinema', 'episodes', seriesId, seasonId], queryFn: () => getEpisodes(seriesId, seasonId!), enabled: !!seasonId })
  if (loading || eps.isLoading) return <span className="skel-shimmer block h-40 w-full rounded-[12px]" />
  if (eps.isError) return <ErrorBox error={eps.error} />
  if (!eps.data?.Items.length) return <p className="m-0 text-soft">Nenhum episódio por aqui ainda.</p>
  return (
    <ol className="cx-episodes" onClickCapture={onPlay}>
      {eps.data.Items.map((e) => (
        <li key={e.Id}>
          <PlayLink id={e.Id} className={`cx-ep ${e.UserData?.Played ? 'is-seen' : ''}`}>
            <span className="cx-ep__thumb">
              <Img src={thumbUrl(e, 480)} />
              <span className="cx-wide__play" aria-hidden="true">
                <Play className="fill-current" />
              </span>
              <ProgressLine pct={progressOf(e)} done={!!e.UserData?.Played} />
            </span>
            <span className="cx-ep__text">
              <span className="line-clamp-2 text-[16px] font-semibold leading-snug text-text">{episodeTitle(e)}</span>
              {e.UserData?.Played && <span className="sr-only">Já visto</span>}
              {e.RunTimeTicks ? <span className="block text-[13px] text-soft">{runtime(e.RunTimeTicks)}</span> : null}
              {e.Overview && <span className="line-clamp-2 text-[14px] text-soft">{e.Overview}</span>}
            </span>
          </PlayLink>
        </li>
      ))}
    </ol>
  )
}

// ---------- coleção (BoxSet) ----------

function BoxSetItems({ box }: { box: Item }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['cinema', 'box', box.Id], queryFn: () => getItems({ types: ['Movie', 'Series'], parentId: box.Id, sortBy: 'PremiereDate' }) })
  const list = q.data?.Items ?? []
  return (
    <section className="space-y-4">
      <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Nesta coleção</h2>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading || (q.isError && !q.data) ? null : list.length ? (
        <Grid>
          {list.map((i) => (
            <div key={i.Id} className="relative">
              <PosterCard item={i} />
              <button
                type="button"
                className="cx-remove"
                aria-label={`Tirar ${i.Name} da coleção`}
                title="Tirar da coleção"
                onClick={async () => {
                  try {
                    await removeFromCollection(box.Id, [i.Id])
                    refreshCinema(qc)
                    toast(`${i.Name} saiu da coleção.`)
                  } catch {
                    toast('Não deu pra tirar.', true)
                  }
                }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </Grid>
      ) : (
        <Empty title="Mostra vazia">Use “Coleção” num filme pra trazer ele pra cá.</Empty>
      )}
    </section>
  )
}

// ---------- ferramentas de admin do título ----------

function AdminTools({ item }: { item: Item }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  async function refresh(full: boolean) {
    setBusy(full ? 'full' : 'quick')
    try {
      await refreshItem(item.Id, full)
      toast(full ? 'Substituindo metadados e imagens: leva alguns segundos.' : 'Atualizando metadados.')
      setTimeout(() => refreshCinema(qc), 4000)
    } catch (err) {
      toast(err instanceof CinemaError ? err.message : 'Não deu pra atualizar.', true)
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="cx-window space-y-4" aria-label="Sala de projeção">
      <header className="space-y-1">
        <p className="cx-marquee m-0">
          <span>Sala de projeção · admin</span>
        </p>
        <h2 className="font-display text-[24px] font-medium tracking-tight m-0">Gerenciar este título</h2>
      </header>
      <div className="flex flex-wrap gap-2.5">
        {item.Type !== 'BoxSet' && (
          <>
          <button type="button" className="am-btn" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" aria-hidden="true" /> Editar metadados
          </button>
          <button type="button" className="am-btn" disabled={busy !== null} onClick={() => void refresh(false)}>
            <RefreshCw className={`h-4 w-4 ${busy === 'quick' ? 'animate-spin' : ''}`} aria-hidden="true" /> Atualizar
          </button>
          <button type="button" className="am-btn" disabled={busy !== null} onClick={() => void refresh(true)}>
            <RefreshCw className={`h-4 w-4 ${busy === 'full' ? 'animate-spin' : ''}`} aria-hidden="true" /> Substituir tudo
          </button>
          </>
        )}
        {item.CanDelete !== false && (
          <button
            type="button"
            className="am-btn hover:!text-[var(--danger)]"
            onClick={() =>
              confirmAction(
                'Excluir do servidor?',
                item.Type === 'BoxSet'
                  ? `A coleção “${item.Name}” some. Os filmes continuam.`
                  : `Apaga “${item.Name}” do servidor E os arquivos do disco. Não tem volta.`,
                'Excluir de vez',
                async () => {
                  await deleteItem(item.Id)
                  refreshCinema(qc)
                  toast(`“${item.Name}” excluído.`)
                  navigate(item.Type === 'Series' ? '/cinema/series' : item.Type === 'BoxSet' ? '/cinema/colecoes' : '/cinema/filmes', { replace: true })
                },
                item.Type === 'BoxSet' ? undefined : item.Name,
              )
            }
          >
            <Trash className="h-4 w-4" aria-hidden="true" /> Excluir
          </button>
        )}
      </div>
      <p className="m-0 text-[13px] text-soft">“Atualizar” completa o que falta; “Substituir tudo” rebaixa sinopse, pôster e fundo do zero (perde edições manuais não travadas).</p>
      {editing && <EditDialog item={item} onClose={() => setEditing(false)} />}
    </section>
  )
}

function EditDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(item.Name)
  const [original, setOriginal] = useState(item.OriginalTitle ?? '')
  const [year, setYear] = useState(item.ProductionYear ? String(item.ProductionYear) : '')
  const [rating, setRating] = useState(item.OfficialRating ?? '')
  const [genres, setGenres] = useState((item.Genres ?? []).join(', '))
  const [tagline, setTagline] = useState(item.Taglines?.[0] ?? '')
  const [overview, setOverview] = useState(item.Overview ?? '')
  const [lock, setLock] = useState(!!item.LockData)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await editItem(item.Id, {
        Name: name.trim(),
        OriginalTitle: original.trim() || undefined,
        ProductionYear: year ? Number(year) : undefined,
        OfficialRating: rating.trim() || undefined,
        Genres: genres.split(',').map((g) => g.trim()).filter(Boolean),
        Taglines: tagline.trim() ? [tagline.trim()] : [],
        Overview: overview,
        LockData: lock,
      })
      refreshCinema(qc)
      toast('Metadados salvos no servidor.')
      onClose()
    } catch (err) {
      toast(err instanceof CinemaError ? err.message : 'Não deu pra salvar.', true)
      setBusy(false)
    }
  }
  return (
    <Modal title="Editar metadados" onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label="Título">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Título original">
          <input className="input" value={original} onChange={(e) => setOriginal(e.target.value)} />
        </Field>
        <Field label="Ano">
          <input className="input" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </Field>
        <Field label="Classificação">
          <input className="input" placeholder="Ex.: L, 10, 14" value={rating} onChange={(e) => setRating(e.target.value)} />
        </Field>
        <Field label="Gêneros (separados por vírgula)" wide>
          <input className="input" value={genres} onChange={(e) => setGenres(e.target.value)} />
        </Field>
        <Field label="Frase de efeito" wide>
          <input className="input" value={tagline} onChange={(e) => setTagline(e.target.value)} />
        </Field>
        <Field label="Sinopse" wide>
          <textarea className="input min-h-[140px] resize-y" value={overview} onChange={(e) => setOverview(e.target.value)} />
        </Field>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-outline bg-bg px-3 py-2.5 sm:col-span-2">
          <span>
            <span className="block text-sm font-semibold text-text">Travar metadados</span>
            <span className="block text-[13px] text-soft">A próxima atualização automática não sobrescreve suas edições.</span>
          </span>
          <input type="checkbox" className="am-switch" checked={lock} onChange={(e) => setLock(e.target.checked)} />
        </label>
        <div className="flex justify-end gap-2.5 sm:col-span-2">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !name.trim()}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Field({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`grid gap-1.5 ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="text-sm font-semibold text-text">{label}</span>
      {children}
    </label>
  )
}

