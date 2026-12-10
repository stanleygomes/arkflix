// Gestão do Arkflix Music: diálogos, seleção múltipla, notas e compartilhamento.
// Tudo grava direto no Navidrome (nada no backend do portal).

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  Check,
  Copy,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  LoaderCircle,
  Play,
  Plus,
  Share2,
  Star,
  Trash,
  X,
} from 'lucide-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  canEdit,
  createPlaylist,
  createShare,
  getPlaylist,
  getPlaylists,
  MusicError,
  plural,
  setPlaylistSongs,
  updatePlaylist,
  type Playlist,
  type Song,
} from './api'
import { addToQueue, isStarred, playList, playNext, rate, ratingOf, setStarred, usePlayer } from './store'
import { toast, useToast } from './toast'
import { Cover } from './ui'

function errorText(err: unknown, fallback: string): string {
  return err instanceof MusicError && err.message ? err.message : fallback
}

export function invalidatePlaylists(qc: QueryClient, id?: string) {
  void qc.invalidateQueries({ queryKey: ['music', 'playlists'] })
  if (id) void qc.invalidateQueries({ queryKey: ['music', 'playlist', id] })
}

// ---------- modal ----------

export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const first = box.current?.querySelector<HTMLElement>('input, textarea, button:not([data-close])')
    first?.focus()
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div
      className="am-modal"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} className={`am-modal__box ${wide ? 'am-modal__box--wide' : ''}`}>
        <header className="flex items-center justify-between gap-3">
          <h2 className="font-display text-[24px] font-medium tracking-tight m-0">{title}</h2>
          <button type="button" data-close onClick={onClose} className="am-icon-btn text-soft" aria-label="Fechar">
            <X className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

// ---------- diálogos globais (abertos de qualquer lugar) ----------

type Dialog =
  | { kind: 'add'; songs: Song[] }
  | { kind: 'playlist'; playlist?: Playlist; songs?: Song[] }
  | { kind: 'confirm'; title: string; text: string; action: string; onConfirm: () => Promise<void> | void }
  | { kind: 'share'; url: string; description: string }

let dialog: Dialog | null = null
const dialogListeners = new Set<() => void>()

function setDialog(next: Dialog | null) {
  dialog = next
  dialogListeners.forEach((fn) => fn())
}

export const openAddToPlaylist = (songs: Song[]) => songs.length && setDialog({ kind: 'add', songs })
export const openPlaylistForm = (playlist?: Playlist, songs?: Song[]) => setDialog({ kind: 'playlist', playlist, songs })
export const confirmAction = (title: string, text: string, action: string, onConfirm: () => Promise<void> | void) =>
  setDialog({ kind: 'confirm', title, text, action, onConfirm })

/** Cria o link no Navidrome e copia. Sem área de transferência, mostra o link. */
export async function shareSongs(ids: string[], description: string) {
  try {
    const share = await createShare(ids, description)
    try {
      await navigator.clipboard.writeText(share.url)
      toast('Link copiado. Quem abrir ouve sem login.')
    } catch {
      setDialog({ kind: 'share', url: share.url, description })
    }
  } catch (err) {
    toast(errorText(err, 'Compartilhamento desligado no Navidrome (EnableSharing).'), 'error')
  }
}

export function ManageHost() {
  const current = useSyncExternalStore(
    (fn) => {
      dialogListeners.add(fn)
      return () => {
        dialogListeners.delete(fn)
      }
    },
    () => dialog,
    () => null,
  )
  const close = useCallback(() => setDialog(null), [])
  return (
    <>
      {current?.kind === 'add' && <AddToPlaylistDialog songs={current.songs} onClose={close} />}
      {current?.kind === 'playlist' && <PlaylistFormDialog playlist={current.playlist} songs={current.songs} onClose={close} />}
      {current?.kind === 'confirm' && <ConfirmDialog {...current} onClose={close} />}
      {current?.kind === 'share' && <ShareLinkDialog url={current.url} description={current.description} onClose={close} />}
      <Toaster />
    </>
  )
}

function Toaster() {
  const t = useToast()
  if (!t) return null
  return (
    <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} className={`am-toast ${t.kind === 'error' ? 'is-error' : ''}`}>
      {t.kind === 'error' ? <X className="h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
      {t.text}
    </div>
  )
}

function ConfirmDialog({
  title,
  text,
  action,
  onConfirm,
  onClose,
}: {
  title: string
  text: string
  action: string
  onConfirm: () => Promise<void> | void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={title} onClose={onClose}>
      <p className="m-0 text-[15px] text-body">{text}</p>
      <div className="flex justify-end gap-2.5">
        <button type="button" className="am-btn" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="am-btn am-btn--danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onConfirm()
              onClose()
            } catch (err) {
              toast(errorText(err, 'Não deu certo.'), 'error')
              setBusy(false)
            }
          }}
        >
          {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {action}
        </button>
      </div>
    </Modal>
  )
}

function ShareLinkDialog({ url, description, onClose }: { url: string; description: string; onClose: () => void }) {
  return (
    <Modal title="Link criado" onClose={onClose}>
      <p className="m-0 text-sm text-soft">{description}: quem abrir ouve sem precisar de conta.</p>
      <input className="input w-full font-mono text-[13px]" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
    </Modal>
  )
}

function PlaylistFormDialog({ playlist, songs, onClose }: { playlist?: Playlist; songs?: Song[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(playlist?.name ?? '')
  const [comment, setComment] = useState(playlist?.comment ?? '')
  const [isPublic, setPublic] = useState(!!playlist?.public)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      if (playlist) {
        await updatePlaylist(playlist.id, { name: name.trim(), comment, public: isPublic })
        invalidatePlaylists(qc, playlist.id)
        toast('Playlist atualizada.')
      } else {
        const created = await createPlaylist(name.trim(), (songs ?? []).map((s) => s.id))
        if (comment || isPublic) await updatePlaylist(created.id, { comment, public: isPublic })
        invalidatePlaylists(qc)
        toast(songs?.length ? `${plural(songs.length, 'música', 'músicas')} em “${name.trim()}”.` : `Playlist “${name.trim()}” criada.`)
      }
      onClose()
    } catch (err) {
      toast(errorText(err, 'Não deu pra salvar a playlist.'), 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title={playlist ? 'Editar playlist' : 'Nova playlist'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Descrição</span>
          <textarea className="input min-h-[84px] resize-y" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-outline bg-bg px-3 py-2.5">
          <span>
            <span className="block text-sm font-semibold text-text">Pública</span>
            <span className="block text-[13px] text-soft">Outros usuários do Navidrome veem e tocam.</span>
          </span>
          <input type="checkbox" className="am-switch" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
        </label>
        {songs?.length ? <p className="m-0 text-[13px] text-soft">Já entra com {plural(songs.length, 'música', 'músicas')}.</p> : null}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !name.trim()}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {playlist ? 'Salvar' : 'Criar'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function AddToPlaylistDialog({ songs, onClose }: { songs: Song[]; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['music', 'playlists'], queryFn: getPlaylists })
  const mine = (q.data ?? []).filter((p) => canEdit(p))
  const [busy, setBusy] = useState<string | null>(null)

  async function add(p: Playlist) {
    setBusy(p.id)
    try {
      // pula o que já está lá (o Navidrome aceitaria repetido)
      const current = await getPlaylist(p.id)
      const have = new Set((current.entry ?? []).map((s) => s.id))
      const fresh = songs.filter((s) => !have.has(s.id))
      if (fresh.length) await updatePlaylist(p.id, { add: fresh.map((s) => s.id) })
      invalidatePlaylists(qc, p.id)
      toast(
        fresh.length
          ? `${plural(fresh.length, 'música adicionada', 'músicas adicionadas')} a “${p.name}”.`
          : `Já estava tudo em “${p.name}”.`,
      )
      onClose()
    } catch (err) {
      toast(errorText(err, 'Não deu pra adicionar.'), 'error')
      setBusy(null)
    }
  }

  return (
    <Modal title="Adicionar à playlist" onClose={onClose}>
      <p className="m-0 -mt-1 text-sm text-soft">{songs.length === 1 ? songs[0].title : plural(songs.length, 'música', 'músicas')}</p>
      <div className="am-pick">
        <button type="button" className="am-pick__item" onClick={() => setDialog({ kind: 'playlist', songs })}>
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-ink text-on-ink">
            <Plus className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="font-semibold">Nova playlist…</span>
        </button>
        {q.isLoading && <p className="m-0 p-3 text-sm text-soft">Carregando…</p>}
        {mine.map((p) => (
          <button key={p.id} type="button" className="am-pick__item" disabled={!!busy} onClick={() => void add(p)}>
            <Cover art={p.coverArt} size={96} className="h-12 w-12 shrink-0 rounded-[8px]" />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate font-semibold">{p.name}</span>
              <span className="block text-[13px] text-soft">{plural(p.songCount ?? 0, 'música', 'músicas')}</span>
            </span>
            {busy === p.id && <LoaderCircle className="h-4 w-4 animate-spin text-soft" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Modal>
  )
}

// ---------- nota (1 a 5 estrelas) ----------

export function Rating({
  id,
  initial,
  label,
  size = 'md',
  tone = 'default',
}: {
  id: string
  initial?: number
  label: string
  size?: 'sm' | 'md'
  tone?: 'default' | 'light'
}) {
  const value = usePlayer((s) => ratingOf(id, initial, s))
  const [hover, setHover] = useState(0)
  const shown = hover || value
  const icon = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'
  return (
    <div
      role="radiogroup"
      aria-label={`Nota de ${label}`}
      className={`am-rating ${tone === 'light' ? 'is-light' : ''}`}
      onMouseLeave={() => setHover(0)}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} ${n === 1 ? 'estrela' : 'estrelas'}`}
          title={value === n ? 'Clique de novo pra tirar a nota' : `${n} de 5`}
          onMouseEnter={() => setHover(n)}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void rate(id, value === n ? 0 : n)
          }}
          className={n <= shown ? 'is-on' : ''}
        >
          <Star className={`${icon} ${n <= shown ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}

// ---------- seleção múltipla ----------

interface SelectionApi {
  selected: ReadonlySet<number>
  selecting: boolean
  toggle: (index: number, range?: boolean) => void
  start: (index: number) => void
}

const SelectionContext = createContext<SelectionApi | null>(null)

export function useSelection() {
  return useContext(SelectionContext)
}

/**
 * Envolve uma lista de faixas: clique na caixinha (Shift = intervalo, Ctrl/⌘ no
 * clique da linha também marca) e aparece a barra de ações em lote.
 * `playlist` editável libera "Remover desta playlist".
 */
export function SongSelection({ songs, playlist, children }: { songs: Song[]; playlist?: Playlist; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const anchor = useRef<number | null>(null)

  // zera só quando a lista muda de verdade (slice() novo a cada render não conta)
  const key = songs.map((s) => s.id).join(',')
  useEffect(() => {
    setSelected(new Set())
    anchor.current = null
  }, [key])

  useEffect(() => {
    if (!selected.size) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSelected(new Set())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected.size])

  const api = useMemo<SelectionApi>(
    () => ({
      selected,
      selecting: selected.size > 0,
      start: (index) => {
        anchor.current = index
        setSelected(new Set([index]))
      },
      toggle: (index, range = false) => {
        setSelected((prev) => {
          const next = new Set(prev)
          if (range && anchor.current !== null) {
            const [a, b] = [Math.min(anchor.current, index), Math.max(anchor.current, index)]
            for (let i = a; i <= b; i++) next.add(i)
          } else if (next.has(index)) next.delete(index)
          else next.add(index)
          return next
        })
        if (!range) anchor.current = index
      },
    }),
    [selected],
  )

  const picked = useMemo(() => [...selected].sort((a, b) => a - b).map((i) => songs[i]).filter(Boolean), [selected, songs])

  return (
    <SelectionContext.Provider value={api}>
      {children}
      {picked.length > 0 && (
        <ActionBar
          songs={picked}
          indexes={[...selected]}
          all={songs}
          playlist={playlist}
          onSelectAll={() => setSelected(new Set(songs.map((_, i) => i)))}
          onClear={() => setSelected(new Set())}
        />
      )}
    </SelectionContext.Provider>
  )
}

function ActionBar({
  songs,
  indexes,
  all,
  playlist,
  onSelectAll,
  onClear,
}: {
  songs: Song[]
  indexes: number[]
  all: Song[]
  playlist?: Playlist
  onSelectAll: () => void
  onClear: () => void
}) {
  const qc = useQueryClient()
  const allStarred = usePlayer((s) => songs.every((x) => isStarred(x.id, s)))
  const editable = canEdit(playlist)
  const ids = songs.map((s) => s.id)
  const done = (fn: () => void) => () => {
    fn()
    onClear()
  }

  return (
    <div className="am-actions" role="toolbar" aria-label="Ações nas músicas marcadas">
      <div className="flex items-center gap-2 pr-1">
        <button type="button" className="am-icon-btn text-on-ink/70 hover:!text-on-ink" onClick={onClear} aria-label="Desmarcar tudo">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <span className="whitespace-nowrap text-sm font-semibold text-on-ink">{plural(songs.length, 'marcada', 'marcadas')}</span>
        {songs.length < all.length && (
          <button type="button" className="am-link cursor-pointer border-0 bg-transparent p-0 text-[13px] max-sm:hidden" onClick={onSelectAll}>
            Marcar todas
          </button>
        )}
      </div>
      <div className="am-actions__btns">
        <ActionButton icon={Play} label="Tocar" onClick={done(() => playList(songs, 0, { shuffle: false }))} />
        <ActionButton icon={ListStart} label="Em seguida" onClick={done(() => { playNext(songs); toast('Tocam em seguida.') })} />
        <ActionButton icon={ListEnd} label="Na fila" onClick={done(() => { addToQueue(songs); toast(`${plural(songs.length, 'música', 'músicas')} na fila.`) })} />
        <ActionButton icon={ListPlus} label="Playlist" onClick={done(() => openAddToPlaylist(songs))} />
        <ActionButton
          icon={Heart}
          label={allStarred ? 'Desfavoritar' : 'Favoritar'}
          onClick={done(() => void setStarred(ids, !allStarred))}
        />
        <ActionButton icon={Share2} label="Link" onClick={done(() => void shareSongs(ids, plural(songs.length, 'música', 'músicas')))} />
        {editable && playlist && (
          <ActionButton
            icon={Trash}
            label="Remover"
            danger
            onClick={() =>
              confirmAction(
                'Remover da playlist?',
                `${plural(songs.length, 'música sai', 'músicas saem')} de “${playlist.name}”. Elas continuam na biblioteca.`,
                'Remover',
                async () => {
                  const drop = new Set(indexes)
                  await setPlaylistSongs(playlist.id, all.filter((_, i) => !drop.has(i)).map((s) => s.id))
                  invalidatePlaylists(qc, playlist.id)
                  onClear()
                  toast(`${plural(songs.length, 'música removida', 'músicas removidas')}.`)
                },
              )
            }
          />
        )}
      </div>
    </div>
  )
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  danger = false,
}: {
  icon: typeof Play
  label: string
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button type="button" onClick={onClick} className={`am-action ${danger ? 'is-danger' : ''}`} title={label}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}

/** Botão de compartilhar pra álbum/playlist inteiros. */
export function ShareButton({ ids, description }: { ids: string[]; description: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className="am-icon-btn !h-11 !w-11 border border-outline bg-card text-soft"
      aria-label={`Criar link de ${description}`}
      title="Criar link de compartilhamento"
      disabled={busy || !ids.length}
      onClick={async () => {
        setBusy(true)
        await shareSongs(ids, description)
        setBusy(false)
      }}
    >
      {busy ? <LoaderCircle className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : <Share2 className="h-[18px] w-[18px]" aria-hidden="true" />}
    </button>
  )
}

export function CopyButton({ text }: { text: string }) {
  const [ok, setOk] = useState(false)
  return (
    <button
      type="button"
      className="am-icon-btn text-soft"
      aria-label="Copiar link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setOk(true)
          setTimeout(() => setOk(false), 1500)
        } catch {
          toast('O navegador não deixou copiar.', 'error')
        }
      }}
    >
      {ok ? <Check className="h-[18px] w-[18px] text-moss" aria-hidden="true" /> : <Copy className="h-[18px] w-[18px]" aria-hidden="true" />}
    </button>
  )
}
