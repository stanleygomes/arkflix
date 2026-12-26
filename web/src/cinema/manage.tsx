// Ações que gravam no Jellyfin: assistido, favorito e coleções (em lote ou uma a uma).

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, FolderPlus, ListPlus, ListX, LoaderCircle, Plus, X } from 'lucide-react'
import { useCallback, useState, useSyncExternalStore, type FormEvent } from 'react'
import { addToCollection, CinemaError, createCollection, getItems, plural, setFavorite, setPlayed, type Item } from './api'
import { ErrorBox, Img, Modal, toast, Toaster } from './ui'
import { posterUrl } from './api'

const msg = (err: unknown, fallback: string) => (err instanceof CinemaError && err.message ? err.message : fallback)

export function refreshCinema(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['cinema'] })
}

export async function markPlayed(qc: QueryClient, items: Item[], played: boolean) {
  try {
    for (const i of items) await setPlayed(i.Id, played)
    refreshCinema(qc)
    toast(played ? `${plural(items.length, 'título marcado', 'títulos marcados')} como assistido.` : 'Marcado como não assistido.')
  } catch (err) {
    toast(msg(err, 'Não deu pra salvar.'), true)
  }
}

export async function markFavorite(qc: QueryClient, items: Item[], favorite: boolean) {
  try {
    for (const i of items) await setFavorite(i.Id, favorite)
    refreshCinema(qc)
    toast(favorite ? (items.length === 1 ? `${items[0].Name} na sua lista.` : `${plural(items.length, 'título', 'títulos')} na sua lista.`) : 'Fora da sua lista.')
  } catch (err) {
    toast(msg(err, 'Não deu pra salvar.'), true)
  }
}

// ---------- diálogos globais ----------

type Dialog =
  | { kind: 'collection'; items: Item[] }
  | { kind: 'confirm'; title: string; text: string; action: string; typeToConfirm?: string; onConfirm: () => Promise<void> | void }

let dialog: Dialog | null = null
const listeners = new Set<() => void>()
const setDialog = (d: Dialog | null) => {
  dialog = d
  listeners.forEach((fn) => fn())
}

export const openCollection = (items: Item[]) => items.length && setDialog({ kind: 'collection', items })
/** `typeToConfirm`: pra ação sem volta (apagar arquivo), exige digitar o nome. */
export const confirmAction = (title: string, text: string, action: string, onConfirm: () => Promise<void> | void, typeToConfirm?: string) =>
  setDialog({ kind: 'confirm', title, text, action, onConfirm, typeToConfirm })

export function CinemaHost() {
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
      {current?.kind === 'collection' && <CollectionDialog items={current.items} onClose={close} />}
      {current?.kind === 'confirm' && <ConfirmDialog {...current} onClose={close} />}
      <Toaster />
    </>
  )
}

function ConfirmDialog({
  title,
  text,
  action,
  typeToConfirm,
  onConfirm,
  onClose,
}: {
  title: string
  text: string
  action: string
  typeToConfirm?: string
  onConfirm: () => Promise<void> | void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const ok = !typeToConfirm || typed.trim() === typeToConfirm
  return (
    <Modal title={title} onClose={onClose}>
      <p className="m-0 text-[15px] text-body">{text}</p>
      {typeToConfirm && (
        <label className="grid gap-1.5">
          <span className="text-sm text-soft">
            Digite <strong className="text-text">{typeToConfirm}</strong> pra confirmar
          </span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </label>
      )}
      <div className="flex justify-end gap-2.5">
        <button type="button" className="am-btn" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className="am-btn am-btn--danger"
          disabled={busy || !ok}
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

function CollectionDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['cinema', 'boxsets'], queryFn: () => getItems({ types: ['BoxSet'] }) })
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const ids = items.map((i) => i.Id)

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy('new')
    try {
      await createCollection(name.trim(), ids)
      refreshCinema(qc)
      toast(`Coleção “${name.trim()}” criada.`)
      onClose()
    } catch (err) {
      toast(msg(err, 'Não deu pra criar.'), true)
      setBusy(null)
    }
  }

  async function add(c: Item) {
    setBusy(c.Id)
    try {
      await addToCollection(c.Id, ids)
      refreshCinema(qc)
      toast(`${plural(items.length, 'título', 'títulos')} em “${c.Name}”.`)
      onClose()
    } catch (err) {
      toast(msg(err, 'Não deu pra adicionar.'), true)
      setBusy(null)
    }
  }

  return (
    <Modal title="Pôr na coleção" onClose={onClose}>
      <p className="m-0 -mt-1 text-sm text-soft">{items.length === 1 ? items[0].Name : plural(items.length, 'título', 'títulos')}</p>
      <form onSubmit={create} className="flex gap-2">
        <input className="input min-w-0 flex-1" placeholder="Nova coleção (ex.: Pixar)" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="am-btn am-btn--ink !min-w-0" disabled={!name.trim() || busy !== null}>
          {busy === 'new' ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
          Criar
        </button>
      </form>
      <div className="am-pick">
        {q.isLoading && <p className="m-0 p-3 text-sm text-soft">Carregando…</p>}
        {q.isError && <ErrorBox error={q.error} />}
        {(q.data?.Items ?? []).map((c) => (
          <button key={c.Id} type="button" className="am-pick__item" disabled={busy !== null} onClick={() => void add(c)}>
            <Img src={posterUrl(c, 120)} className="h-14 w-10 shrink-0 rounded-[6px]" />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate font-semibold">{c.Name}</span>
              <span className="block text-[13px] text-soft">{plural(c.ChildCount ?? 0, 'título', 'títulos')}</span>
            </span>
            {busy === c.Id && <LoaderCircle className="h-4 w-4 animate-spin text-soft" aria-hidden="true" />}
          </button>
        ))}
        {q.isSuccess && !q.data.Items.length && <p className="m-0 p-3 text-sm text-soft">Nenhuma coleção ainda: crie a primeira acima.</p>}
      </div>
    </Modal>
  )
}

// ---------- barra de ações em lote ----------

export function BatchBar({ items, total, onClear, onAll }: { items: Item[]; total: number; onClear: () => void; onAll: () => void }) {
  const qc = useQueryClient()
  const allPlayed = items.every((i) => i.UserData?.Played)
  const allFav = items.every((i) => i.UserData?.IsFavorite)
  const run = (fn: () => unknown) => () => {
    void fn()
    onClear()
  }
  return (
    <div className="am-actions" role="toolbar" aria-label="Ações nos títulos marcados">
      <div className="flex items-center gap-2 pr-1">
        <button type="button" className="am-icon-btn text-on-ink/70 hover:!text-on-ink" onClick={onClear} aria-label="Desmarcar tudo">
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <span className="whitespace-nowrap text-sm font-semibold text-on-ink">{plural(items.length, 'marcado', 'marcados')}</span>
        {items.length < total && (
          <button type="button" className="am-link cursor-pointer border-0 bg-transparent p-0 text-[13px] max-sm:hidden" onClick={onAll}>
            Marcar todos
          </button>
        )}
      </div>
      <div className="am-actions__btns">
        <Action icon={allPlayed ? EyeOff : Eye} label={allPlayed ? 'Não visto' : 'Assistido'} onClick={run(() => markPlayed(qc, items, !allPlayed))} />
        <Action icon={allFav ? ListX : ListPlus} label={allFav ? 'Tirar da lista' : 'Minha lista'} onClick={run(() => markFavorite(qc, items, !allFav))} />
        <Action icon={FolderPlus} label="Coleção" onClick={run(() => openCollection(items))} />
      </div>
    </div>
  )
}

function Action({ icon: Icon, label, onClick }: { icon: typeof ListPlus; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="am-action" title={label}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}
