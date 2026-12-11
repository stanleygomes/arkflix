import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Download, Eye, EyeOff, FolderPlus, Heart, LoaderCircle, Pencil, Play, RefreshCw, Trash, X } from 'lucide-react'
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
import { CastButton } from './cast/CastButton'
import { CinemaLayout, useCinemaSession } from './CinemaLayout'
import { confirmAction, markFavorite, markPlayed, openCollection, refreshCinema } from './manage'
import { Empty, ErrorBox, Grid, Img, Modal, PersonCard, PosterCard, ProgressLine, Row, Ticket, toast } from './ui'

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
  return (
    <section className={`cx-title ${bg ? '' : 'is-flat'}`}>
      {bg && <img src={bg} alt="" aria-hidden="true" className="cx-title__bg" />}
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
            {item.CommunityRating ? <Ticket tone="dark">★ {item.CommunityRating.toFixed(1)}</Ticket> : null}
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
  const cast = (item.People ?? []).filter((p) => p.Type === 'Actor').slice(0, 16)
  const crew = [
    ...(item.People ?? []).filter((p) => p.Type === 'Director').slice(0, 3),
    ...(item.People ?? []).filter((p) => p.Type === 'Writer').slice(0, 3),
  ]
  const source = item.MediaSources?.[0]
  const video = source?.MediaStreams?.find((s) => s.Type === 'Video')
  const audio = source?.MediaStreams?.find((s) => s.Type === 'Audio')

  return (
    <>
      <div className="grid gap-10 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Sinopse</h2>
          {item.Overview ? <p className="m-0 whitespace-pre-line text-[17px] leading-relaxed text-body">{item.Overview}</p> : <p className="m-0 text-soft">Sem sinopse no Jellyfin.</p>}
          {crew.length > 0 && (
            <p className="m-0 pt-2 text-[15px] text-soft">
              {crew.map((p, i) => (
                <span key={p.Id + p.Type}>
                  {i > 0 && ' · '}
                  <span className="text-text">{p.Name}</span> ({p.Type === 'Director' ? 'direção' : 'roteiro'})
                </span>
              ))}
            </p>
          )}
        </section>
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Ficha técnica</h2>
          <dl className="cx-spec">
            {item.OriginalTitle && item.OriginalTitle !== item.Name && <Spec label="Título original" value={item.OriginalTitle} />}
            {item.Studios?.length ? <Spec label="Estúdio" value={item.Studios.map((s) => s.Name).join(', ')} /> : null}
            {item.PremiereDate && <Spec label="Estreia" value={new Date(item.PremiereDate).toLocaleDateString('pt-BR')} />}
            {video && <Spec label="Vídeo" value={`${video.Codec?.toUpperCase()} · ${video.Width}×${video.Height}`} />}
            {audio && <Spec label="Áudio" value={audio.DisplayTitle ?? audio.Codec ?? ''} />}
            {source?.Size ? <Spec label="Arquivo" value={`${source.Container?.toUpperCase()} · ${formatBytes(source.Size)}`} /> : null}
            {item.UserData?.PlayCount ? <Spec label="Você viu" value={`${item.UserData.PlayCount}×`} /> : null}
            {session?.isAdmin && item.Path && <Spec label="Caminho" value={item.Path} mono />}
          </dl>
        </section>
      </div>

      {item.Type === 'Series' && <Seasons series={item} />}
      {item.Type === 'BoxSet' && <BoxSetItems box={item} />}

      {cast.length > 0 && (
        <Row title="Elenco" kicker="No palco">
          {cast.map((p) => (
            <PersonCard key={p.Id + (p.Role ?? '')} person={p} />
          ))}
        </Row>
      )}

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
  const qc = useQueryClient()
  const seasons = useQuery({ queryKey: ['cinema', 'seasons', series.Id], queryFn: () => getSeasons(series.Id) })
  const [season, setSeason] = useState<string | null>(null)
  const current = season ?? seasons.data?.Items.find((s) => (s.UserData?.UnplayedItemCount ?? 0) > 0)?.Id ?? seasons.data?.Items[0]?.Id ?? null
  const eps = useQuery({ queryKey: ['cinema', 'episodes', series.Id, current], queryFn: () => getEpisodes(series.Id, current!), enabled: !!current })
  const seasonItem = seasons.data?.Items.find((s) => s.Id === current)
  const allSeen = !!eps.data?.Items.length && eps.data.Items.every((e) => e.UserData?.Played)

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="cx-marquee m-0">
            <span>Programação</span>
          </p>
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Episódios</h2>
        </div>
        {seasonItem && (
          <button type="button" className="am-btn !min-w-0 !min-h-[38px] !px-3.5 !text-[14px]" onClick={() => void markPlayed(qc, [seasonItem], !allSeen)}>
            {allSeen ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            {allSeen ? 'Temporada não vista' : 'Marcar temporada vista'}
          </button>
        )}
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
          <li key={e.Id} className={`cx-ep ${e.UserData?.Played ? 'is-seen' : ''}`}>
            <Link to={`/cinema/assistir/${e.Id}`} className="cx-ep__thumb" aria-label={`Assistir ${e.Name}`}>
              <Img src={thumbUrl(e, 480)} />
              <span className="cx-wide__play" aria-hidden="true">
                <Play className="h-5 w-5 fill-current" />
              </span>
              <ProgressLine pct={progressOf(e)} done={!!e.UserData?.Played} />
            </Link>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="m-0 text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-dark">
                Episódio {e.IndexNumber ?? '?'}
                {e.RunTimeTicks ? ` · ${runtime(e.RunTimeTicks)}` : ''}
              </p>
              <p className="m-0 text-[17px] font-semibold text-text">{e.Name}</p>
              {e.Overview && <p className="m-0 line-clamp-2 text-[14px] text-soft">{e.Overview}</p>}
            </div>
            <div className="flex flex-none flex-col gap-2 sm:flex-row">
              <DownloadLink id={e.Id} name={e.Name} className="am-icon-btn cx-seen" />
              <button
                type="button"
                className={`am-icon-btn cx-seen ${e.UserData?.Played ? 'is-on' : ''}`}
                aria-pressed={!!e.UserData?.Played}
                aria-label={e.UserData?.Played ? `Marcar ${e.Name} como não visto` : `Marcar ${e.Name} como visto`}
                title={e.UserData?.Played ? 'Visto' : 'Marcar como visto'}
                onClick={() => void markPlayed(qc, [e], !e.UserData?.Played)}
              >
                <Check className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            </div>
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
        <button type="button" className="am-btn" onClick={() => setEditing(true)}>
          <Pencil className="h-4 w-4" aria-hidden="true" /> Editar metadados
        </button>
        <button type="button" className="am-btn" disabled={busy !== null} onClick={() => void refresh(false)}>
          <RefreshCw className={`h-4 w-4 ${busy === 'quick' ? 'animate-spin' : ''}`} aria-hidden="true" /> Atualizar
        </button>
        <button type="button" className="am-btn" disabled={busy !== null} onClick={() => void refresh(true)}>
          <RefreshCw className={`h-4 w-4 ${busy === 'full' ? 'animate-spin' : ''}`} aria-hidden="true" /> Substituir tudo
        </button>
        {item.CanDelete !== false && (
          <button
            type="button"
            className="am-btn hover:!text-[var(--danger)]"
            onClick={() =>
              confirmAction(
                'Excluir do servidor?',
                item.Type === 'BoxSet'
                  ? `A coleção “${item.Name}” some. Os filmes continuam.`
                  : `Apaga “${item.Name}” do Jellyfin E os arquivos do disco. Não tem volta.`,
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
      toast('Metadados salvos no Jellyfin.')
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

