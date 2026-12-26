import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, ListVideo, Play } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { COLORS } from '../lib/profiles'
import {
  PAGE_SIZE,
  disconnect,
  getChannels,
  getPlaylist,
  getPlaylists,
  getVideos,
  isGoogleLogin,
  isVideoId,
  itemCard,
  playerUrl,
  readPage,
  removeVideo,
  saveVideo,
  startLogin,
  startSync,
  thumbUrl,
  videoCard,
  watchUrl,
  type Card,
} from './api'
import { Alert, Empty, VideosLayout, message, useStatus } from './VideosLayout'

// ---------- peças ----------

/** Como em Cinema e Music: a imagem solta na página e o texto embaixo, sem moldura. */
function VideoCard({ card }: { card: Card }) {
  return (
    <Link to={`/videos/assistir/${card.id}`} state={card} className="vx-card">
      <span className="vx-thumb">
        <img src={thumbUrl(card.id)} alt="" loading="lazy" decoding="async" width={320} height={180} />
        <span className="vx-play" aria-hidden="true">
          <Play className="fill-current" />
        </span>
        {card.badge && <span className="vx-badge">{card.badge}</span>}
      </span>
      <span className="vx-card__title">{card.title}</span>
      <span className="vx-card__sub">{[card.channel, card.when].filter(Boolean).join(' · ')}</span>
    </Link>
  )
}

function Grid({ cards, action }: { cards: Card[]; action?: (c: Card) => ReactNode }) {
  return (
    <ul className="vx-grid">
      {cards.map((c) => (
        <li key={c.id}>
          <VideoCard card={c} />
          {action?.(c)}
        </li>
      ))}
    </ul>
  )
}

function Loading() {
  return (
    <div className="vx-grid" aria-busy="true">
      <span className="skel-sr">Carregando os vídeos…</span>
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className="skel" style={{ aspectRatio: '16 / 12' }} aria-hidden="true" />
      ))}
    </div>
  )
}

function Problem({ title, error }: { title: string; error: unknown }) {
  return error ? (
    <Alert tone="error" title={title}>
      {message(error)}
    </Alert>
  ) : null
}

function Pager({ page, total, to }: { page: number; total: number; to: (page: number) => string }) {
  const pages = Math.ceil(total / PAGE_SIZE)
  if (pages <= 1) return null
  const edge = (target: number, label: string) =>
    target < 1 || target > pages ? (
      <span className="pager__btn pager__btn--edge" aria-disabled="true">
        {label}
      </span>
    ) : (
      <Link className="pager__btn pager__btn--edge" to={to(target)}>
        {label}
      </Link>
    )
  return (
    <nav className="pager vx-pager" aria-label="Páginas">
      {edge(page - 1, '← Mais novos')}
      <span className="pager__sum">
        Página {page} de {pages}
      </span>
      {edge(page + 1, 'Mais antigos →')}
    </nav>
  )
}

const countLabel = (n: number) => (n === 1 ? '1 vídeo' : `${n} vídeos`)

/** Vídeos do mais novo pro mais antigo, em páginas: o feed inteiro ou um canal. */
function VideoList({ channel = '', path }: { channel?: string; path: string }) {
  const [params] = useSearchParams()
  const page = readPage(params)
  const status = useStatus()
  // terminou de sincronizar = syncedAt novo = lista nova
  const version = status.data?.syncedAt
  const videos = useQuery({
    queryKey: ['youtube', 'videos', version, channel, page],
    queryFn: () => getVideos({ q: '', channel, page }),
    enabled: !!status.data?.connected,
    placeholderData: keepPreviousData,
  })
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [page])

  const { items = [], total = 0 } = videos.data ?? {}
  return (
    <>
      <Problem title="Não deu pra ler os vídeos" error={videos.error} />
      {status.data?.running && (
        <p role="status" className="m-0 text-sm text-soft">
          Buscando vídeos novos…
        </p>
      )}
      {videos.isPending ? (
        <Loading />
      ) : items.length > 0 ? (
        <Grid cards={items.map(videoCard)} />
      ) : videos.error ? null : status.data?.running ? (
        <Empty title="Buscando seus canais">Leva um minuto na primeira vez.</Empty>
      ) : (
        <Empty title="Nenhum vídeo ainda">{channel ? 'Este canal não publicou nada nos últimos dias.' : 'Seus canais não publicaram nada nos últimos dias.'}</Empty>
      )}
      <Pager page={page} total={total} to={(n) => (n > 1 ? `${path}?pagina=${n}` : path)} />
    </>
  )
}

export function FeedPage() {
  const [params] = useSearchParams()
  // endereço antigo: o canal era um filtro do feed
  const channel = params.get('canal')
  if (channel) return <Navigate to={channelPath(channel)} replace />
  return (
    <VideosLayout title="Feed" quiet>
      <VideoList path="/videos/" />
    </VideosLayout>
  )
}

// ---------- canais ----------

const channelPath = (id: string) => `/videos/canais/${encodeURIComponent(id)}`

function useChannels() {
  const status = useStatus().data
  return useQuery({ queryKey: ['youtube', 'channels', status?.syncedAt], queryFn: getChannels, enabled: !!status?.connected })
}

export function ChannelsPage() {
  const q = useChannels()
  return (
    <VideosLayout title="Canais" quiet>
      <Problem title="Não deu pra ler os canais" error={q.error} />
      {q.data?.length === 0 && <Empty title="Nenhum canal">Os canais em que você se inscreve no YouTube aparecem aqui.</Empty>}
      <ul className="vx-grid vx-grid--round">
        {q.data?.map((c, i) => (
          <li key={c.id}>
            <Link to={channelPath(c.id)} className="vx-card vx-card--round">
              <Avatar name={c.title} color={COLORS[i % COLORS.length]} size={104} />
              <span className="vx-card__title">{c.title}</span>
              <span className="vx-card__sub">{countLabel(c.videos)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </VideosLayout>
  )
}

export function ChannelPage() {
  const { id = '' } = useParams()
  const channel = useChannels().data?.find((c) => c.id === id)
  return (
    <VideosLayout title={channel?.title ?? 'Canal'}>
      <VideoList key={id} channel={id} path={channelPath(id)} />
    </VideosLayout>
  )
}

// ---------- playlists ----------

export function PlaylistsPage() {
  const enabled = !!useStatus().data?.connected
  const q = useQuery({ queryKey: ['youtube', 'playlists'], queryFn: getPlaylists, enabled })
  return (
    <VideosLayout title="Playlists" quiet>
      <Problem title="Não deu pra ler as playlists" error={q.error} />
      {q.data?.length === 0 && <Empty title="Nenhuma playlist">As playlists da sua conta do YouTube aparecem aqui.</Empty>}
      <ul className="vx-grid">
        {q.data?.map((p) => (
          <li key={p.id}>
            <Link to={`/videos/playlists/${encodeURIComponent(p.id)}`} className="vx-card">
              <span className="vx-thumb vx-thumb--list" aria-hidden="true">
                <ListVideo />
              </span>
              <span className="vx-card__title">{p.title}</span>
              <span className="vx-card__sub">{countLabel(p.count)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </VideosLayout>
  )
}

export function PlaylistPage() {
  const { id = '' } = useParams()
  const qc = useQueryClient()
  const enabled = !!useStatus().data?.connected
  const q = useQuery({ queryKey: ['youtube', 'playlist', id], queryFn: () => getPlaylist(id), enabled })
  const remove = useMutation({
    mutationFn: (video: string) => removeVideo(id, video),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['youtube'] }),
  })
  return (
    <VideosLayout title={q.data?.title ?? 'Playlist'}>
      <Problem title="Não deu pra ler a playlist" error={q.error} />
      <Problem title="Não deu pra tirar o vídeo" error={remove.error} />
      {enabled && q.isPending && <Loading />}
      {q.data?.items.length === 0 && <Empty title="Playlist vazia">Salve um vídeo e ele aparece aqui.</Empty>}
      {q.data && (
        <Grid
          cards={q.data.items.map(itemCard)}
          action={(c) => (
            <button
              type="button"
              className="vx-remove"
              disabled={remove.isPending}
              aria-label={`Tirar da playlist: ${c.title}`}
              onClick={() => {
                if (window.confirm(`Tirar "${c.title}" desta playlist? Muda também no YouTube.`)) remove.mutate(c.id)
              }}
            >
              Tirar da playlist
            </button>
          )}
        />
      )}
    </VideosLayout>
  )
}

// ---------- assistir ----------

function SaveForm({ video }: { video: string }) {
  const qc = useQueryClient()
  const [chosen, setChosen] = useState('')
  const lists = useQuery({ queryKey: ['youtube', 'playlists'], queryFn: getPlaylists })
  const playlist = chosen || lists.data?.[0]?.id || ''
  const save = useMutation({
    mutationFn: () => saveVideo(playlist, video),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['youtube', 'playlists'] })
      void qc.invalidateQueries({ queryKey: ['youtube', 'playlist', playlist] })
    },
  })
  if (!lists.data?.length) return null
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="field min-w-[200px]">
          <span className="field__label">Salvar na playlist</span>
          <select
            className="input vx-select w-full"
            value={playlist}
            onChange={(e) => {
              setChosen(e.target.value)
              save.reset()
            }}
          >
            {lists.data.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn--lg" disabled={save.isPending}>
          {save.isPending ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
      <p role="status" className="m-0 text-sm text-soft">
        {save.data && (save.data.added ? 'Salvo no YouTube.' : 'Já estava nessa playlist.')}
      </p>
      <Problem title="Não deu pra salvar" error={save.error} />
    </form>
  )
}

export function WatchPage() {
  const { id = '' } = useParams()
  // o card mandou título e canal; aberto por um link direto, o player mostra o título
  const card = useLocation().state as Card | null
  if (!isVideoId(id)) {
    return (
      <VideosLayout title="Vídeo">
        <Empty title="Esse vídeo não existe">
          <Link to="/videos/">Ver o feed</Link>
        </Empty>
      </VideosLayout>
    )
  }
  return (
    <VideosLayout title={card?.title ?? 'Vídeo'} heading="">
      {/* o YouTube recusa tocar sem saber de que site veio: o iframe manda só a origem */}
      <div className="vx-player">
        <iframe
          key={id}
          src={playerUrl(id)}
          title={card?.title ?? 'Vídeo do YouTube'}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      {card ? (
        <header className="grid gap-1">
          <h1 className="m-0 font-display text-[26px] font-medium leading-[1.2] sm:text-[32px]">{card.title}</h1>
          <p className="m-0 text-soft">{[card.channel, card.when].filter(Boolean).join(' · ')}</p>
        </header>
      ) : (
        <h1 className="sr-only">Vídeo</h1>
      )}
      <SaveForm key={id} video={id} />
      {card?.description && <p className="vx-text">{card.description}</p>}
      <p className="m-0">
        <a href={watchUrl(id)} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2">
          Abrir no YouTube
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </p>
    </VideosLayout>
  )
}

// ---------- conta ----------

const when = (iso: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca')

export function AccountPage() {
  const qc = useQueryClient()
  const [link, setLink] = useState('')
  const status = useStatus(!!link)
  const s = status.data
  const refresh = () => qc.invalidateQueries({ queryKey: ['youtube'] })
  const login = useMutation({
    // a aba abre já no clique (depois da resposta, o navegador bloquearia)
    mutationFn: async (tab: Window | null) => {
      try {
        const { url } = await startLogin()
        if (!isGoogleLogin(url)) throw new Error('O servidor mandou um link de login inválido.')
        if (tab) {
          tab.opener = null
          tab.location.replace(url)
        }
        return url
      } catch (e) {
        tab?.close()
        throw e
      }
    },
    onSuccess: setLink,
  })
  const sync = useMutation({ mutationFn: startSync, onSuccess: refresh })
  const leave = useMutation({ mutationFn: disconnect, onSuccess: refresh })
  const healthy = !!s?.connected && !s.error
  useEffect(() => {
    if (healthy) setLink('')
  }, [healthy])

  const connect = (
    <button type="button" className="btn btn--lg" disabled={login.isPending} onClick={() => login.mutate(window.open('', '_blank'))}>
      {s?.connected ? 'Conectar de novo' : 'Conectar o YouTube'}
    </button>
  )
  return (
    <VideosLayout title="Conta do YouTube" open>
      <Problem title="Não deu pra ler a conta" error={status.error} />
      <Problem title="Não deu certo" error={login.error ?? sync.error ?? leave.error} />
      {s && !s.connected && (
        <div className="grid justify-items-start gap-5">
          <p className="m-0 max-w-[60ch]">
            Conecte a sua conta e o Arkflix mostra os vídeos novos dos canais em que você está inscrito, na ordem em que saíram, e as suas playlists.
          </p>
          {s.canLogin ? connect : <Alert tone="info" title="Login pelo navegador desligado">Falta o endereço de volta do Google no servidor (--youtube-redirect).</Alert>}
        </div>
      )}
      {link && (
        <p role="status" className="m-0">
          Esperando você autorizar no Google.{' '}
          <a href={link} target="_blank" rel="noreferrer">
            A aba não abriu? Abra por aqui
          </a>
          .
        </p>
      )}
      {s?.connected && (
        <div className="grid gap-6">
          {s.error && (
            <Alert tone="warn" title="A última busca falhou">
              {s.error}
            </Alert>
          )}
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            <dt className="text-soft">Canais</dt>
            <dd className="m-0">
              {s.channels}
              {s.failing > 0 && ` (${s.failing} sem resposta na última busca)`}
            </dd>
            <dt className="text-soft">Vídeos guardados</dt>
            <dd className="m-0">{s.videos}</dd>
            <dt className="text-soft">Última busca</dt>
            <dd className="m-0">
              <span role="status">{s.running ? 'buscando agora…' : when(s.syncedAt)}</span>
            </dd>
            {s.expiresAt && (
              <>
                <dt className="text-soft">O login vence em</dt>
                <dd className="m-0">{when(s.expiresAt)}</dd>
              </>
            )}
          </dl>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn--lg btn--neutral" disabled={s.running || sync.isPending} onClick={() => sync.mutate()}>
              Buscar agora
            </button>
            {s.canLogin && (s.error || s.expiresAt) && connect}
            <button
              type="button"
              className="btn btn--lg btn--flat"
              disabled={leave.isPending}
              onClick={() => {
                if (window.confirm('Desconectar o YouTube? Nada muda na sua conta de lá.')) leave.mutate()
              }}
            >
              Desconectar
            </button>
          </div>
        </div>
      )}
    </VideosLayout>
  )
}
