import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderPlus, Heart, LoaderCircle, Pencil, Play, Plus, Trash, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  addNote,
  assetUrl,
  deleteNote,
  editRom,
  formatBytes,
  GamesError,
  getRom,
  getSession,
  getSimilar,
  playUrl,
  canPlayInBrowser,
  releaseYear,
  removeFromCollection,
  setProps,
  STATUS_LABEL,
  updateNote,
  type Note,
  type PropsPatch,
  type Rom,
  type RomStatus,
  type RomUser,
} from './api'
import { useDesktop } from '../lib/desktop'
import { useRadioGroup } from '../lib/useRadioGroup'
import { DesktopPlay } from './DesktopPlay'
import { GamesLayout } from './GamesLayout'
import { confirmAction, openAddToCollection, refreshGames, setFavorite, useFavorites } from './manage'
import { BoxArt, ConsoleTag, consoleColor, ErrorBox, GameCard, Hearts, LifeBar, Modal, toast } from './ui'

const STATUSES = Object.keys(STATUS_LABEL) as RomStatus[]

export function GamePage() {
  const { id = '0' } = useParams()
  const rid = Number(id)
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['games', 'rom', rid], queryFn: () => getRom(rid) })
  const similar = useQuery({ queryKey: ['games', 'similar', rid], queryFn: () => getSimilar(rid), staleTime: 10 * 60_000 })
  const fav = useFavorites().data
  const rom = q.data
  const [editing, setEditing] = useState(false)
  const [shot, setShot] = useState<string | null>(null)
  const canEdit = getSession()?.role !== 'viewer'
  const desktop = useDesktop()

  if (q.isError) {
    return (
      <GamesLayout title="Jogo">
        <ErrorBox error={q.error} />
      </GamesLayout>
    )
  }
  if (!rom) {
    return (
      <GamesLayout title="Jogo">
        <div className="ag-hero">
          <span className="skel-shimmer block aspect-[3/4] w-full rounded-[10px]" />
          <div className="space-y-3">
            <span className="skel-shimmer block h-10 w-2/3 rounded" />
            <span className="skel-shimmer block h-5 w-1/3 rounded" />
          </div>
        </div>
      </GamesLayout>
    )
  }

  const isFav = !!fav?.rom_ids.includes(rom.id)
  const m = rom.metadatum ?? {}
  const year = releaseYear(rom)
  const play = canPlayInBrowser(rom.platform_slug) ? playUrl(rom) : null
  const wash = assetUrl(rom.path_cover_small)
  const shots = rom.merged_screenshots ?? []
  const browserPlay = play ? (
    <a href={play} target="_blank" rel="noopener noreferrer" className="am-btn am-btn--ink no-underline" onClick={(e) => (e.currentTarget.href = playUrl(rom) ?? play)}>
      <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Jogar
    </a>
  ) : (
    <span className="ag-pixel text-[12px] text-soft" title="Este console ainda não roda no navegador">Só no app desktop</span>
  )

  return (
    <GamesLayout title={rom.name}>
      <section className="ag-hero" style={{ '--ag-c': consoleColor(rom.platform_slug) } as React.CSSProperties}>
        <div className="am-hero__wash" aria-hidden="true">
          {wash && <img src={wash} alt="" />}
        </div>
        <BoxArt rom={rom} large className="ag-hero__art" />
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/games/console/${rom.platform_id}`} className="no-underline">
              <ConsoleTag slug={rom.platform_slug} name={rom.platform_display_name} />
            </Link>
            {year && <span className="ag-pixel ag-year">{year}</span>}
          </div>
          <h1 className="font-display text-[34px] sm:text-[46px] font-medium leading-[1.04] tracking-tight m-0 [text-wrap:balance]">{rom.name}</h1>
          {!!m.genres?.length && <p className="m-0 text-[15px] text-soft">{m.genres.join(' · ')}</p>}
          {m.average_rating ? (
            <p className="m-0 flex items-center gap-2 text-[13px] text-soft">
              <span className="ag-pixel">SCORE</span> {Math.round(m.average_rating)}/100
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {desktop ? <DesktopPlay rom={rom} fallback={browserPlay} /> : browserPlay}
            <button
              type="button"
              className={`am-icon-btn !h-11 !w-11 border border-outline bg-card ${isFav ? 'text-[var(--danger)]' : 'text-soft'}`}
              aria-pressed={isFav}
              aria-label={isFav ? 'Tirar dos favoritos' : 'Favoritar'}
              title={isFav ? 'Tirar dos favoritos' : 'Favoritar'}
              onClick={() => void setFavorite(qc, [rom], !isFav)}
            >
              <Heart className={`h-[18px] w-[18px] ${isFav ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
            <button type="button" className="am-icon-btn !h-11 !w-11 border border-outline bg-card text-soft" aria-label="Pôr numa coleção" title="Pôr numa coleção" onClick={() => openAddToCollection([rom])}>
              <FolderPlus className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            {canEdit && (
              <button type="button" className="am-icon-btn !h-11 !w-11 border border-outline bg-card text-soft" aria-label="Editar nome e resumo" title="Editar nome e resumo" onClick={() => setEditing(true)}>
                <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      <Progress rom={rom} />

      {shots.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Telas</h2>
          <div className="ag-shots">
            {shots.map((s) => (
              <button key={s} type="button" className="ag-shot" onClick={() => setShot(s)} aria-label="Ampliar tela">
                <img src={assetUrl(s) ?? ''} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-10 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Sobre</h2>
          {rom.summary ? <p className="m-0 whitespace-pre-line text-[16px] leading-relaxed text-body">{rom.summary}</p> : <p className="m-0 text-soft">Sem resumo.</p>}
          <Collections rom={rom} />
        </section>
        <section className="space-y-3">
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Ficha</h2>
          <dl className="ag-spec">
            <Spec label="Arquivo" value={rom.fs_name} mono />
            <Spec label="Tamanho" value={formatBytes(rom.fs_size_bytes)} />
            <Spec label="Regiões" value={rom.regions?.join(', ')} />
            <Spec label="Idiomas" value={rom.languages?.join(', ')} />
            <Spec label="Modos" value={m.game_modes?.join(', ')} />
            <Spec label="Franquias" value={m.franchises?.join(', ')} />
            <Spec label="Classificação" value={m.age_ratings?.join(', ')} />
            <Spec label="Última vez" value={rom.rom_user.last_played ? new Date(rom.rom_user.last_played).toLocaleString('pt-BR') : undefined} />
          </dl>
        </section>
      </div>

      <Notes rom={rom} />

      {!!similar.data?.length && (
        <section className="am-shelf">
          <div className="space-y-1.5">
            <p className="ag-pixel ag-kicker m-0">MORE LIKE THIS</p>
            <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Parecidos</h2>
          </div>
          <div className="am-shelf__track ag-shelf">
            {similar.data.map((r) => (
              <GameCard key={r.id} rom={r} />
            ))}
          </div>
        </section>
      )}

      {editing && <EditDialog rom={rom} onClose={() => setEditing(false)} />}
      {shot && (
        <div className="am-modal" role="dialog" aria-modal="true" aria-label="Tela ampliada" onMouseDown={() => setShot(null)}>
          <img src={assetUrl(shot) ?? ''} alt="" className="ag-shot-full" />
        </div>
      )}
    </GamesLayout>
  )
}

function Spec({ label, value, mono = false }: { label: string; value?: string | null; mono?: boolean }) {
  if (!value) return null
  return (
    <div>
      <dt>{label}</dt>
      <dd className={mono ? 'font-mono text-[13px] break-all' : ''}>{value}</dd>
    </div>
  )
}

// ---------- progresso (props do usuário: grava a cada clique) ----------

function Progress({ rom }: { rom: Rom }) {
  const qc = useQueryClient()
  const [u, setU] = useState<RomUser>(rom.rom_user)
  const [saving, setSaving] = useState(false)
  useEffect(() => setU(rom.rom_user), [rom.rom_user])
  // com as setas os cliques saem em sequência: um de cada vez, na ordem
  const sending = useRef<Promise<unknown>>(Promise.resolve())
  const status = useRadioGroup(STATUSES.length, u.status ? STATUSES.indexOf(u.status) : -1, (i) =>
    void save({ status: STATUSES[i], now_playing: STATUSES[i] === 'incomplete' }),
  )

  async function save(patch: PropsPatch) {
    const before = u
    setU({ ...u, ...patch })
    setSaving(true)
    const send = sending.current.catch(() => {}).then(() => setProps(rom.id, patch))
    sending.current = send
    // só a resposta do último clique mexe na tela (as do meio já estão velhas)
    const last = () => sending.current === send
    try {
      const next = await send
      if (!last()) return
      setU(next)
      refreshGames(qc)
    } catch (err) {
      if (last()) setU(before)
      toast(err instanceof GamesError ? err.message : 'Não deu pra salvar.', true)
    } finally {
      if (last()) setSaving(false)
    }
  }

  return (
    <section className="ag-window ag-progress" aria-label="Seu progresso">
      <header className="flex items-center justify-between gap-3">
        <h2 className="ag-pixel ag-pixel--16 m-0">STATUS</h2>
        <span className="ag-pixel ag-saving" role="status">
          {saving ? 'SAVING…' : 'SAVED ✓'}
        </span>
      </header>
      <div className="ag-status" role="radiogroup" aria-label="Status">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={u.status === s}
            {...status(STATUSES.indexOf(s))}
            className={`ag-option ag-option--${s}`}
            onClick={() => void save({ status: u.status === s ? null : s, now_playing: u.status === s ? false : s === 'incomplete' })}
          >
            {STATUS_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="ag-progress__grid">
        <div className="space-y-1.5">
          <p className="ag-pixel ag-label m-0">RATING</p>
          <Hearts value={u.rating} label="Sua nota" onChange={(v) => void save({ rating: v })} />
        </div>
        <div className="space-y-1.5">
          <p className="ag-pixel ag-label m-0">PROGRESS {String(u.completion).padStart(3, '0')}%</p>
          <LifeBar value={u.completion} max={100} label="Progresso" onChange={(v) => void save({ completion: v })} />
        </div>
        <div className="space-y-1.5">
          <p className="ag-pixel ag-label m-0">DIFFICULTY {String(u.difficulty).padStart(2, '0')}</p>
          <LifeBar value={u.difficulty} max={10} tone="red" label="Dificuldade" onChange={(v) => void save({ difficulty: v })} />
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <Toggle label="Jogando agora" on={u.now_playing} onChange={(v) => void save({ now_playing: v })} />
        <Toggle label="Na fila pra jogar" on={u.backlogged} onChange={(v) => void save({ backlogged: v })} />
        <Toggle label="Esconder da biblioteca" on={u.hidden} onChange={(v) => void save({ hidden: v })} />
      </div>
    </section>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="ag-check">
      <input type="checkbox" className="am-switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

// ---------- coleções do jogo ----------

function Collections({ rom }: { rom: Rom }) {
  const qc = useQueryClient()
  const favId = useFavorites().data?.id
  // user_collections não traz is_favorite: compara pelo id da coleção de favoritos
  const list = (rom.user_collections ?? []).filter((c) => !c.is_favorite && c.id !== favId)
  return (
    <div className="space-y-2 pt-3">
      <p className="ag-mono-label m-0">Coleções</p>
      <div className="flex flex-wrap gap-2">
        {list.map((c) => (
          <span key={c.id} className="ag-chip">
            <Link to={`/games/colecao/${c.id}`} className="text-inherit no-underline hover:underline">
              {c.name}
            </Link>
            <button
              type="button"
              aria-label={`Tirar de ${c.name}`}
              onClick={async () => {
                try {
                  await removeFromCollection(c.id, [rom.id])
                  refreshGames(qc)
                  toast(`Fora de “${c.name}”.`)
                } catch {
                  toast('Não deu pra tirar.', true)
                }
              }}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <button type="button" className="ag-chip ag-chip--add" onClick={() => openAddToCollection([rom])}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Coleção
        </button>
      </div>
    </div>
  )
}

// ---------- notas ----------

function Notes({ rom }: { rom: Rom }) {
  const qc = useQueryClient()
  const me = getSession()?.username
  const notes = rom.all_user_notes ?? []
  const [editing, setEditing] = useState<Note | 'new' | null>(null)
  return (
    <section className="space-y-3">
      <header className="flex items-end justify-between gap-3">
        <div className="space-y-1.5">
          <p className="ag-pixel ag-kicker m-0">SAVE POINT</p>
          <h2 className="font-display text-[26px] font-medium tracking-tight m-0">Notas</h2>
        </div>
        <button type="button" className="am-btn !min-w-0 !min-h-[38px] !px-3.5 !text-[14px]" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Nova nota
        </button>
      </header>
      {notes.length === 0 ? (
        <p className="m-0 text-soft">Senha de fase, onde parou, macete: anota aqui e fica salvo aqui.</p>
      ) : (
        <ul className="grid list-none gap-3 m-0 p-0 sm:grid-cols-2">
          {notes.map((n) => (
            <li key={n.id} className="ag-note">
              <div className="flex items-start justify-between gap-2">
                <p className="m-0 font-semibold text-text">{n.title || 'Sem título'}</p>
                {n.username === me || !n.username ? (
                  <div className="flex shrink-0">
                    <button type="button" className="am-icon-btn !h-8 !w-8 text-soft" aria-label="Editar nota" onClick={() => setEditing(n)}>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="am-icon-btn !h-8 !w-8 text-soft hover:!text-[var(--danger)]"
                      aria-label="Apagar nota"
                      onClick={() =>
                        confirmAction('Apagar nota?', `“${n.title || 'Sem título'}” some daqui.`, 'Apagar', async () => {
                          await deleteNote(rom.id, n.id)
                          refreshGames(qc)
                          toast('Nota apagada.')
                        })
                      }
                    >
                      <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[12px] text-soft">{n.username}</span>
                )}
              </div>
              <p className="m-0 mt-1 whitespace-pre-wrap text-[15px] text-body">{n.content}</p>
              <p className="m-0 mt-2 text-[12px] text-soft">
                {n.is_public ? 'Pública' : 'Só você'}
                {n.updated_at ? ` · ${new Date(n.updated_at).toLocaleDateString('pt-BR')}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      {editing && <NoteDialog rom={rom} note={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

function NoteDialog({ rom, note, onClose }: { rom: Rom; note?: Note; onClose: () => void }) {
  const qc = useQueryClient()
  const [title, setTitle] = useState(note?.title ?? '')
  const [content, setContent] = useState(note?.content ?? '')
  const [isPublic, setPublic] = useState(!!note?.is_public)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!content.trim() && !title.trim()) return
    setBusy(true)
    try {
      if (note) await updateNote(rom.id, note.id, { title, content, is_public: isPublic })
      else await addNote(rom.id, title, content, isPublic)
      refreshGames(qc)
      toast(note ? 'Nota salva.' : 'Nota criada.')
      onClose()
    } catch (err) {
      toast(err instanceof GamesError ? err.message : 'Não deu pra salvar a nota.', true)
      setBusy(false)
    }
  }
  return (
    <Modal title={note ? 'Editar nota' : 'Nova nota'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Título</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nota</span>
          <textarea className="input min-h-[140px] resize-y" value={content} onChange={(e) => setContent(e.target.value)} />
        </label>
        <label className="ag-check">
          <input type="checkbox" className="am-switch" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
          Outros usuários veem
        </label>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || (!content.trim() && !title.trim())}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------- editar nome/resumo ----------

function EditDialog({ rom, onClose }: { rom: Rom; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(rom.name)
  const [summary, setSummary] = useState(rom.summary ?? '')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await editRom(rom.id, { name: name.trim(), summary })
      refreshGames(qc)
      toast('Jogo atualizado.')
      onClose()
    } catch (err) {
      toast(err instanceof GamesError ? err.message : 'Não deu pra salvar.', true)
      setBusy(false)
    }
  }
  return (
    <Modal title="Editar jogo" onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Resumo</span>
          <textarea className="input min-h-[160px] resize-y" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </label>
        <p className="m-0 text-[13px] text-soft">Muda só no servidor (o arquivo continua com o mesmo nome). Uma nova busca de metadados pode sobrescrever.</p>
        <div className="flex justify-end gap-2.5">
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
