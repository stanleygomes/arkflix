import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Clapperboard, Download, FolderPlus, Heart, LoaderCircle, Pencil, Play, RefreshCw, Trash, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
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
import { HeroTrailer } from './HeroTrailer'
import { canPlayBackground, criticBadges, languages, peopleOf, ratingLabel, trailerEmbed, trailerKey } from './details'
import { CinemaLayout, useCinemaSession } from './CinemaLayout'
import { confirmAction, markFavorite, markPlayed, openCollection, refreshCinema } from './manage'
import { Empty, ErrorBox, Grid, Img, Modal, PosterCard, ProgressLine, Row, Ticket, toast } from './ui'

export function DetailPage() {
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: ['cinema', 'item', id], queryFn: () => getItem(id) })
  const item = q.data
  // episódio aberto direto: mostra a série
  if (item?.Type === 'Episode' && item.SeriesId) return <EpisodeRedirect seriesId={item.SeriesId} />
  return (
    <CinemaLayout title={item?.Name ?? 'Título'} bleed={item ? <TitleHero item={item} /> : <span className="skel-shimmer block aspect-[21/9] w-full rounded-[20px]" />}>
      {q.isError && <ErrorBox error={q.error} />}
      {item && <Body item={item} />}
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
  return (
    <section className={`cx-title ${bg ? '' : 'is-flat'}`}>
      {bg && <img src={bg} alt="" aria-hidden="true" className="cx-title__bg" />}
      {playBg && key && <HeroTrailer videoKey={key} hold={trailerOpen} onEnd={() => setBgDone(true)} />}
      <div className="cx-hero__shade" aria-hidden="true" />
      <div className="cx-title__body">
        <Img src={posterUrl(item, 500)} alt={`Pôster de ${item.Name}`} className="cx-title__poster" eager />
        <div className="space-y-4">
          <p className="cx-marquee cx-marquee--light m-0">
            <span>{item.Type === 'Series' ? 'Série' : isBox ? 'Coleção' : 'Filme'}</span>
          </p>
          {logo ? <img src={logo} alt={item.Name} className="cx-hero__logo" /> : <h1 className="cx-hero__title">{item.Name}</h1>}
          {logo && <h1 className="sr-only">{item.Name}</h1>}
          {item.Taglines?.[0] && <p className="m-0 font-display text-[19px] italic text-white/85">“{item.Taglines[0]}”</p>}
          <div className="flex flex-wrap gap-2">
            {item.ProductionYear && <Ticket tone="dark">{item.Type === 'Series' && item.EndDate ? `${item.ProductionYear}–${new Date(item.EndDate).getFullYear()}` : item.ProductionYear}</Ticket>}
            {item.RunTimeTicks && item.Type === 'Movie' ? <Ticket tone="dark">{runtime(item.RunTimeTicks)}</Ticket> : null}
            {item.OfficialRating && <Ticket tone="dark">{item.OfficialRating}</Ticket>}
            {criticBadges(item).map((b) => (
              <span key={b.key} aria-label={b.label} className="contents">
                <Ticket tone="dark">{b.text}</Ticket>
              </span>
            ))}
            {!item.ImdbRating && item.CommunityRating ? <Ticket tone="dark">★ {item.CommunityRating.toFixed(1)}</Ticket> : null}
            {item.Type === 'Series' && item.ChildCount ? <Ticket tone="dark">{plural(item.ChildCount, 'temporada', 'temporadas')}</Ticket> : null}
          </div>
          {item.Genres?.length ? <p className="m-0 text-white/75">{item.Genres.join(' · ')}</p> : null}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {item.Type === 'Movie' && (
              <Link to={`/cinema/assistir/${item.Id}`} className="am-btn cx-btn-light no-underline">
                <Play className="h-4 w-4 fill-current" aria-hidden="true" /> {pct ? `Continuar de ${Math.round(pct)}%` : 'Assistir'}
              </Link>
            )}
            {item.Type === 'Movie' && <CastButton item={item} />}
            {item.Type === 'Series' && <NextEpisodeButton series={item} />}
            <TrailerButton item={item} open={trailerOpen} setOpen={setTrailerOpen} />
            {!isBox && (
              <button type="button" className={`am-icon-btn cx-round ${played ? 'is-on' : ''}`} aria-pressed={played} title={played ? 'Marcar como não assistido' : 'Marcar como assistido'} aria-label={played ? 'Marcar como não assistido' : 'Marcar como assistido'} onClick={() => void markPlayed(qc, [item], !played)}>
                <Check className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}
            <button type="button" className={`am-icon-btn cx-round ${fav ? 'is-fav' : ''}`} aria-pressed={fav} title={fav ? 'Tirar dos favoritos' : 'Favoritar'} aria-label={fav ? 'Tirar dos favoritos' : 'Favoritar'} onClick={() => void markFavorite(qc, [item], !fav)}>
              <Heart className={`h-[18px] w-[18px] ${fav ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
            {item.Type === 'Movie' && <DownloadLink id={item.Id} name={item.Name} className="am-icon-btn cx-round" />}
            {!isBox && (
              <button type="button" className="am-icon-btn cx-round" title="Pôr numa coleção" aria-label="Pôr numa coleção" onClick={() => openCollection([item])}>
                <FolderPlus className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

function TrailerButton({ item, open, setOpen }: { item: Item; open: boolean; setOpen: (v: boolean) => void }) {
  const key = trailerKey(item)
  if (!key) return null
  return (
    <>
      <button type="button" className="am-btn cx-btn-ghost" onClick={() => setOpen(true)}>
        <Clapperboard className="h-4 w-4" aria-hidden="true" /> Trailer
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

function NextEpisodeButton({ series }: { series: Item }) {
  const q = useQuery({
    queryKey: ['cinema', 'series-next', series.Id],
    queryFn: async () => {
      const seasons = await getSeasons(series.Id)
      for (const s of seasons.Items) {
        const eps = await getEpisodes(series.Id, s.Id)
        const next = eps.Items.find((e) => !e.UserData?.Played)
        if (next) return next
      }
      return null
    },
  })
  const ep = q.data
  if (!ep) return null
  const pct = progressOf(ep)
  return (
    <>
      <Link to={`/cinema/assistir/${ep.Id}`} className="am-btn cx-btn-light no-underline">
        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
        {pct ? 'Continuar' : 'Assistir'} {episodeLabel(ep)}
      </Link>
      <CastButton item={ep} />
    </>
  )
}

function Body({ item }: { item: Item }) {
  const session = useCinemaSession()
  const similar = useQuery({ queryKey: ['cinema', 'similar', item.Id], queryFn: () => getSimilar(item.Id), enabled: item.Type !== 'BoxSet' })

  return (
    <>
      <Details item={item} />

      {item.Type === 'Series' && <Seasons series={item} />}
      {item.Type === 'BoxSet' && <BoxSetItems box={item} />}

      {!!similar.data?.Items.length && (
        <Row title="Se você gostou" kicker="Na mesma sessão">
          {similar.data.Items.map((i) => (
            <PosterCard key={i.Id} item={i} />
          ))}
        </Row>
      )}

      {session?.isAdmin && <AdminTools item={item} />}
    </>
  )
}

// ---------- detalhes em cartões ----------

function Details({ item }: { item: Item }) {
  const session = useCinemaSession()
  const [more, setMore] = useState(false)
  const source = item.MediaSources?.[0]
  const streams = source?.MediaStreams
  const video = streams?.find((s) => s.Type === 'Video')
  const audio = languages(streams, 'Audio')
  const subs = languages(streams, 'Subtitle')
  const groups: Array<[string, string[]]> = [
    [item.Type === 'Series' ? 'Criação' : 'Direção', peopleOf(item.People, item.Type === 'Series' ? 'Creator' : 'Director').map((p) => p.Name)],
    ['Roteiro', peopleOf(item.People, 'Writer').map((p) => p.Name)],
    ['Produção', peopleOf(item.People, 'Producer').map((p) => p.Name)],
    ['Elenco', peopleOf(item.People, 'Actor').map((p) => p.Name)],
    ['Estúdio', (item.Studios ?? []).map((s) => s.Name)],
  ]
  const credits = groups.filter(([, v]) => v.length > 0)
  const long = (item.Overview?.length ?? 0) > 320
  const facts = [
    item.ProductionYear ? String(item.ProductionYear) : '',
    item.Type === 'Movie' && item.RunTimeTicks ? runtime(item.RunTimeTicks) : '',
    item.Type === 'Series' && item.ChildCount ? plural(item.ChildCount, 'temporada', 'temporadas') : '',
    video?.Height ? `${video.Width}×${video.Height}` : '',
  ].filter(Boolean)

  return (
    <div className="cx-details">
      <div className="cx-details__main">
        <section className="cx-info" aria-label="Resumo">
          <h2 className="cx-info__h">Resumo</h2>
          <p className="m-0 font-display text-[22px] font-medium">{item.Name}</p>
          {item.OriginalTitle && item.OriginalTitle !== item.Name && <p className="m-0 text-soft">{item.OriginalTitle}</p>}
          <p className="m-0 text-soft">
            {[item.Genres?.join(', '), ...(item.ImdbRating || !item.CommunityRating ? [] : [`★ ${item.CommunityRating.toFixed(1)}`]), ...facts, ...criticBadges(item).map((b) => b.text)].filter(Boolean).join(' · ')}
          </p>
          {item.Overview ? (
            <>
              <p className={`m-0 whitespace-pre-line text-[16px] leading-relaxed text-body ${long && !more ? 'line-clamp-4' : ''}`}>{item.Overview}</p>
              {long && (
                <button type="button" className="cx-more" aria-expanded={more} onClick={() => setMore(!more)}>
                  {more ? 'Menos' : 'Mais'}
                </button>
              )}
            </>
          ) : (
            <p className="m-0 text-soft">Sem sinopse.</p>
          )}
        </section>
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
      </div>
      <div className="cx-details__side">
        {item.OfficialRating && (
          <section className="cx-info" aria-label="Classificação">
            <h2 className="cx-info__h">Classificação</h2>
            <p className="m-0 flex items-center gap-2.5">
              <span className="cx-rating" aria-hidden="true">
                {item.OfficialRating.toUpperCase() === 'L' ? 'L' : item.OfficialRating}
              </span>
              <span className="text-text">{ratingLabel(item.OfficialRating)}</span>
            </p>
            {!!item.RatingDescriptors?.length && <p className="m-0 text-soft">{item.RatingDescriptors.join(', ')}</p>}
          </section>
        )}
        {audio.length > 0 && (
          <section className="cx-info" aria-label="Idiomas de áudio">
            <h2 className="cx-info__h">Idiomas de áudio</h2>
            <p className="m-0 text-text">{audio.join(', ')}</p>
          </section>
        )}
        {subs.length > 0 && (
          <section className="cx-info" aria-label="Legendas">
            <h2 className="cx-info__h">Legendas</h2>
            <p className="m-0 text-text">{subs.join(', ')}</p>
          </section>
        )}
        <section className="cx-info" aria-label="Ficha técnica">
          <h2 className="cx-info__h">Ficha técnica</h2>
          <dl className="cx-credits">
            {item.PremiereDate && <Spec label="Estreia" value={new Date(item.PremiereDate).toLocaleDateString('pt-BR')} />}
            {video && <Spec label="Vídeo" value={`${video.Codec?.toUpperCase()} · ${video.Width}×${video.Height}`} />}
            {source?.Size ? <Spec label="Arquivo" value={`${source.Container?.toUpperCase()} · ${formatBytes(source.Size)}`} /> : null}
            {item.UserData?.PlayCount ? <Spec label="Você viu" value={`${item.UserData.PlayCount}×`} /> : null}
            {session?.isAdmin && item.Path && <Spec label="Caminho" value={item.Path} mono />}
          </dl>
        </section>
      </div>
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
function DownloadLink({ id, name, className }: { id: string; name?: string; className: string }) {
  return (
    <a href={downloadUrl(id)} download className={className} title="Baixar" aria-label={`Baixar ${name ?? ''}`.trim()}>
      <Download className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  )
}

// ---------- temporadas e episódios ----------

function Seasons({ series }: { series: Item }) {
  const seasons = useQuery({ queryKey: ['cinema', 'seasons', series.Id], queryFn: () => getSeasons(series.Id) })
  const [season, setSeason] = useState<string | null>(null)
  const current = season ?? seasons.data?.Items.find((s) => (s.UserData?.UnplayedItemCount ?? 0) > 0)?.Id ?? seasons.data?.Items[0]?.Id ?? null
  const eps = useQuery({ queryKey: ['cinema', 'episodes', series.Id, current], queryFn: () => getEpisodes(series.Id, current!), enabled: !!current })

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="cx-marquee m-0">
            <span>Programação</span>
          </p>
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Episódios</h2>
        </div>
      </header>
      {(seasons.data?.Items.length ?? 0) > 1 && (
        <div className="am-nav w-fit max-w-full" role="tablist" aria-label="Temporadas">
          {seasons.data!.Items.map((s) => (
            <a
              key={s.Id}
              href="#"
              role="tab"
              aria-selected={s.Id === current}
              aria-current={s.Id === current ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault()
                setSeason(s.Id)
              }}
            >
              {s.Name}
              {s.UserData?.UnplayedItemCount ? <span className="cx-count">{s.UserData.UnplayedItemCount}</span> : null}
            </a>
          ))}
        </div>
      )}
      {eps.isLoading && <span className="skel-shimmer block h-40 w-full rounded-[12px]" />}
      <ol className="cx-episodes">
        {eps.data?.Items.map((e) => (
          <li key={e.Id}>
            <Link to={`/cinema/assistir/${e.Id}`} className={`cx-ep ${e.UserData?.Played ? 'is-seen' : ''}`} aria-label={`Assistir episódio ${e.IndexNumber ?? ''}: ${e.Name}`}>
              <span className="cx-ep__thumb">
                <Img src={thumbUrl(e, 480)} />
                <span className="cx-wide__play" aria-hidden="true">
                  <Play className="fill-current" />
                </span>
                <ProgressLine pct={progressOf(e)} done={!!e.UserData?.Played} />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-dark">
                  Episódio {e.IndexNumber ?? '?'}
                  {e.RunTimeTicks ? ` · ${runtime(e.RunTimeTicks)}` : ''}
                </span>
                <span className="block text-[17px] font-semibold text-text">{e.Name}</span>
                {e.Overview && <span className="line-clamp-2 text-[14px] text-soft">{e.Overview}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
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
      {q.isLoading ? null : list.length ? (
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

