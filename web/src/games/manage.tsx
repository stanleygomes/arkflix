// Gestão do Arkflix Games: tudo grava direto no servidor (coleções, favoritos,
// status pessoal, notas, edição). Diálogos abertos de qualquer página.

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Archive, EyeOff, FolderPlus, Heart, LoaderCircle, Plus, Trophy, X } from 'lucide-react'
import { useCallback, useState, useSyncExternalStore, type FormEvent } from 'react'
import {
  addToCollection,
  createCollection,
  favoritesCollection,
  GamesError,
  getCollections,
  getSession,
  plural,
  removeFromCollection,
  setProps,
  STATUS_LABEL,
  updateCollection,
  type Collection,
  type PropsPatch,
  type Rom,
  type RomStatus,
} from './api'
import { ErrorBox, Modal, toast, Toaster } from './ui'

const msg = (err: unknown, fallback: string) => (err instanceof GamesError && err.message ? err.message : fallback)

export function refreshGames(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['games'] })
}

// ---------- favoritos ----------

export function useFavorites() {
  return useQuery({ queryKey: ['games', 'favorites'], queryFn: () => favoritesCollection(false), staleTime: 60_000 })
}

export async function setFavorite(qc: QueryClient, roms: Rom[], on: boolean) {
  try {
    const fav = await favoritesCollection(on)
    if (!fav) return
    const ids = roms.map((r) => r.id)
    if (on) await addToCollection(fav.id, ids)
    else await removeFromCollection(fav.id, ids)
    refreshGames(qc)
    toast(on ? (roms.length === 1 ? `♥ ${roms[0].name}` : `${plural(roms.length, 'jogo', 'jogos')} nos favoritos.`) : 'Fora dos favoritos.')
  } catch (err) {
    toast(msg(err, 'Não deu pra salvar o favorito.'), true)
  }
}

/** Mesmo patch em vários jogos (status, fila, esconder). */
export async function setPropsMany(qc: QueryClient, roms: Rom[], patch: PropsPatch, done: string) {
  try {
    for (const r of roms) await setProps(r.id, patch)
    refreshGames(qc)
    toast(done)
  } catch (err) {
    toast(msg(err, 'Não deu pra salvar.'), true)
  }
}

// ---------- diálogos globais ----------

type Dialog =
  | { kind: 'add'; roms: Rom[] }
  | { kind: 'collection'; collection?: Collection; roms?: Rom[] }
  | { kind: 'status'; roms: Rom[] }
  | { kind: 'confirm'; title: string; text: string; action: string; onConfirm: () => Promise<void> | void }

let dialog: Dialog | null = null
const listeners = new Set<() => void>()
function setDialog(next: Dialog | null) {
  dialog = next
  listeners.forEach((fn) => fn())
}

export const openAddToCollection = (roms: Rom[]) => roms.length && setDialog({ kind: 'add', roms })
export const openCollectionForm = (collection?: Collection, roms?: Rom[]) => setDialog({ kind: 'collection', collection, roms })
export const openStatus = (roms: Rom[]) => roms.length && setDialog({ kind: 'status', roms })
export const confirmAction = (title: string, text: string, action: string, onConfirm: () => Promise<void> | void) =>
  setDialog({ kind: 'confirm', title, text, action, onConfirm })

export function GamesHost() {
  const current = useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => dialog,
    () => null,
  )
  const close = useCallback(() => setDialog(null), [])
  return (
    <>
      {current?.kind === 'add' && <AddDialog roms={current.roms} onClose={close} />}
      {current?.kind === 'collection' && <CollectionDialog collection={current.collection} roms={current.roms} onClose={close} />}
      {current?.kind === 'status' && <StatusDialog roms={current.roms} onClose={close} />}
      {current?.kind === 'confirm' && <ConfirmDialog {...current} onClose={close} />}
      <Toaster />
    </>
  )
}

function ConfirmDialog({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm: () => Promise<void> | void; onClose: () => void }) {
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
              toast(msg(err, 'Não deu certo.'), true)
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

function CollectionDialog({ collection, roms, onClose }: { collection?: Collection; roms?: Rom[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(collection?.name ?? '')
  const [description, setDescription] = useState(collection?.description ?? '')
  const [isPublic, setPublic] = useState(!!collection?.is_public)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      if (collection) {
        await updateCollection(collection, { name: name.trim(), description, isPublic })
        toast('Coleção atualizada.')
      } else {
        const c = await createCollection(name.trim(), description, isPublic)
        if (roms?.length) await addToCollection(c.id, roms.map((r) => r.id))
        toast(roms?.length ? `${plural(roms.length, 'jogo', 'jogos')} em “${c.name}”.` : `Coleção “${c.name}” criada.`)
      }
      refreshGames(qc)
      onClose()
    } catch (err) {
      toast(msg(err, 'Não deu pra salvar a coleção.'), true)
      setBusy(false)
    }
  }
  return (
    <Modal title={collection ? 'Editar coleção' : 'Nova coleção'} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Nome</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm font-semibold text-text">Descrição</span>
          <textarea className="input min-h-[84px] resize-y" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-outline bg-bg px-3 py-2.5">
          <span>
            <span className="block text-sm font-semibold text-text">Pública</span>
            <span className="block text-[13px] text-soft">Outros usuários veem.</span>
          </span>
          <input type="checkbox" className="am-switch" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
        </label>
        {roms?.length ? <p className="m-0 text-[13px] text-soft">Já entra com {plural(roms.length, 'jogo', 'jogos')}.</p> : null}
        <div className="flex justify-end gap-2.5">
          <button type="button" className="am-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="am-btn am-btn--ink" disabled={busy || !name.trim()}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {collection ? 'Salvar' : 'Criar'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function AddDialog({ roms, onClose }: { roms: Rom[]; onClose: () => void }) {
  const qc = useQueryClient()
  const me = getSession()?.username
  const q = useQuery({ queryKey: ['games', 'collections'], queryFn: getCollections })
  const mine = (q.data ?? []).filter((c) => !c.is_favorite && (!c.owner_username || c.owner_username === me))
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<number | 'new' | null>(null)
  async function create(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy('new')
    try {
      const c = await createCollection(name.trim(), '', false)
      await addToCollection(c.id, roms.map((r) => r.id))
      refreshGames(qc)
      toast(`${plural(roms.length, 'jogo', 'jogos')} em “${c.name}”.`)
      onClose()
    } catch (err) {
      toast(msg(err, 'Não deu pra criar a coleção.'), true)
      setBusy(null)
    }
  }
  async function add(c: Collection) {
    setBusy(c.id)
    try {
      const fresh = roms.filter((r) => !c.rom_ids.includes(r.id))
      await addToCollection(c.id, fresh.map((r) => r.id))
      refreshGames(qc)
      toast(fresh.length ? `${plural(fresh.length, 'jogo', 'jogos')} em “${c.name}”.` : `Já estava tudo em “${c.name}”.`)
      onClose()
    } catch (err) {
      toast(msg(err, 'Não deu pra adicionar.'), true)
      setBusy(null)
    }
  }
  return (
    <Modal title="Pôr na coleção" onClose={onClose}>
      <p className="m-0 -mt-1 text-sm text-soft">{roms.length === 1 ? roms[0].name : plural(roms.length, 'jogo', 'jogos')}</p>
      <form onSubmit={create} className="flex gap-2">
        <input className="input min-w-0 flex-1" placeholder="Nova coleção (ex.: Mario)" aria-label="Nome da nova coleção" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="am-btn am-btn--ink !min-w-0" disabled={!name.trim() || busy !== null}>
          {busy === 'new' ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
          Criar
        </button>
      </form>
      <div className="am-pick">
        {q.isLoading && <p className="m-0 p-3 text-sm text-soft">Carregando…</p>}
        {q.isError && <ErrorBox error={q.error} />}
        {mine.map((c) => (
          <button key={c.id} type="button" className="am-pick__item" disabled={busy !== null} onClick={() => void add(c)}>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-muted-bg text-soft">
              <FolderPlus className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate font-semibold">{c.name}</span>
              <span className="block text-[13px] text-soft">{plural(c.rom_count ?? c.rom_ids.length, 'jogo', 'jogos')}</span>
            </span>
            {busy === c.id && <LoaderCircle className="h-4 w-4 animate-spin text-soft" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Modal>
  )
}

const STATUSES: Array<RomStatus | null> = ['incomplete', 'finished', 'completed_100', 'retired', 'never_playing', null]

function StatusDialog({ roms, onClose }: { roms: Rom[]; onClose: () => void }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Status" onClose={onClose}>
      <p className="m-0 -mt-1 text-sm text-soft">{roms.length === 1 ? roms[0].name : plural(roms.length, 'jogo', 'jogos')}</p>
      <div className="grid gap-1.5">
        {STATUSES.map((s) => (
          <button
            key={s ?? 'none'}
            type="button"
            disabled={busy}
            className={`ag-option ${s ? `ag-option--${s}` : ''}`}
            onClick={async () => {
              setBusy(true)
              await setPropsMany(qc, roms, { status: s, now_playing: s === 'incomplete' }, s ? `Status: ${STATUS_LABEL[s]}.` : 'Status limpo.')
              onClose()
            }}
          >
            {s ? STATUS_LABEL[s] : 'Sem status'}
          </button>
        ))}
      </div>
    </Modal>
  )
}

// ---------- barra de ações em lote ----------

export function BatchBar({
  roms,
  total,
  onClear,
  onAll,
  collection,
}: {
  roms: Rom[]
  total: number
  onClear: () => void
  onAll: () => void
  collection?: Collection
}) {
  const qc = useQueryClient()
  const fav = useFavorites().data
  const allFav = !!fav && roms.every((r) => fav.rom_ids.includes(r.id))
  const allHidden = roms.every((r) => r.rom_user.hidden)
  const allBacklog = roms.every((r) => r.rom_user.backlogged)
  const run = (fn: () => unknown) => () => {
    void fn()
    onClear()
  }
  return (
    <div className="am-actions ag-actions" role="toolbar" aria-label="Ações nos jogos marcados">
      <div className="flex items-center gap-2 pr-1">
        <button type="button" className="am-icon-btn text-on-ink/70 hover:!text-on-ink" onClick={onClear} aria-label="Desmarcar tudo">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <span className="ag-pixel whitespace-nowrap text-on-ink">{String(roms.length).padStart(2, '0')}</span>
        {roms.length < total && (
          <button type="button" className="am-link cursor-pointer border-0 bg-transparent p-0 text-[13px] max-sm:hidden" onClick={onAll}>
            Marcar todos
          </button>
        )}
      </div>
      <div className="am-actions__btns">
        <Action icon={Heart} label={allFav ? 'Desfavoritar' : 'Favoritar'} onClick={run(() => setFavorite(qc, roms, !allFav))} />
        <Action icon={FolderPlus} label="Coleção" onClick={run(() => openAddToCollection(roms))} />
        <Action icon={Trophy} label="Status" onClick={run(() => openStatus(roms))} />
        <Action
          icon={Archive}
          label={allBacklog ? 'Tirar da fila' : 'Na fila'}
          onClick={run(() => setPropsMany(qc, roms, { backlogged: !allBacklog }, allBacklog ? 'Fora da fila.' : 'Na fila pra jogar.'))}
        />
        <Action
          icon={EyeOff}
          label={allHidden ? 'Mostrar' : 'Esconder'}
          onClick={run(() => setPropsMany(qc, roms, { hidden: !allHidden }, allHidden ? 'Visíveis de novo.' : 'Escondidos.'))}
        />
        {collection && !collection.is_virtual && (
          <Action
            icon={X}
            label="Tirar"
            danger
            onClick={() =>
              confirmAction('Tirar da coleção?', `${plural(roms.length, 'jogo sai', 'jogos saem')} de “${collection.name}”. Continuam na biblioteca.`, 'Tirar', async () => {
                await removeFromCollection(collection.id, roms.map((r) => r.id))
                refreshGames(qc)
                onClear()
                toast('Tirados da coleção.')
              })
            }
          />
        )}
      </div>
    </div>
  )
}

function Action({ icon: Icon, label, onClick, danger = false }: { icon: typeof Heart; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`am-action ${danger ? 'is-danger' : ''}`} title={label}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}
