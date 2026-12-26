import { useQuery } from '@tanstack/react-query'
import { LoaderCircle, Search, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { groupHits, matchPages, openServices, searchAll, searchPlaceholder, sectionOf, type Hit, type Section } from '../lib/search'
import { useArk } from '../lib/useArk'

/** Pesquisa global (Ctrl+K / ⌘K). Dentro de Cinema, Music, Games ou Vídeos busca só ali; no início, em tudo. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const navigate = useNavigate()
  const section = sectionOf(useLocation().pathname)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setDebounced('')
    setActive(0)
    // foca já (o teclado do celular continua aberto, ver primeKeyboard) e de novo
    // no próximo quadro, caso a animação de abrir tenha roubado o foco
    inputRef.current?.focus()
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [open])

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 220)
    return () => clearTimeout(t)
  }, [query])

  const hasVideos = !!useArk().info?.features.includes('youtube')
  const services: Section[] = open ? [...openServices(), ...(hasVideos ? (['videos'] as const) : [])] : []
  const apps = services.filter((a) => !section || a === section)
  const remote = useQuery({
    queryKey: ['global-search', debounced, apps.join(',')],
    queryFn: ({ signal }) => searchAll(debounced, signal, apps),
    enabled: open && debounced.length > 0,
    staleTime: 60_000,
  })

  const groups = useMemo(() => {
    const hits: Hit[] = [...matchPages(query, apps), ...(debounced && remote.data ? remote.data : [])]
    return groupHits(hits)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, debounced, remote.data, open, hasVideos])
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups])

  useEffect(() => {
    if (active >= flat.length) setActive(0)
  }, [flat.length, active])

  function pick(hit: Hit) {
    onClose()
    navigate(hit.href, { state: hit.state })
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (flat.length) setActive((i) => (i + 1) % flat.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (flat.length) setActive((i) => (i - 1 + flat.length) % flat.length)
    } else if (e.key === 'Enter' && flat[active]) {
      e.preventDefault()
      pick(flat[active])
    }
  }

  if (!open) return null
  let cursor = 0
  const searching = debounced.length > 0 && remote.isFetching
  const empty = !flat.length && !searching

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pesquisa global"
      onKeyDown={onKeyDown}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[10vh]"
    >
      <div className="w-full max-w-[560px] overflow-hidden rounded-[12px] border border-outline bg-card text-text shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-outline px-3.5 py-2.5">
          <Search className="h-[18px] w-[18px] shrink-0 text-soft" aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={flat[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            placeholder={searchPlaceholder(section)}
            aria-label="Pesquisar"
            autoComplete="off"
            spellCheck={false}
            className="w-full min-h-[36px] bg-transparent text-[15px] text-text placeholder:text-soft focus:outline-none"
          />
          {searching && <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-soft" aria-label="Buscando" />}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar pesquisa"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-soft hover:bg-muted-bg hover:text-text cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div id={listId} role="listbox" aria-label="Resultados" className="max-h-[60vh] overflow-y-auto p-2">
          {empty ? (
            <p className="m-0 px-3 py-6 text-center text-sm text-soft" role="status">
              {query.trim() ? `Nada encontrado para “${query.trim()}”.` : 'Digite pra buscar.'}
            </p>
          ) : (
            groups.map((g) => (
              <div key={g.id} role="group" aria-label={g.label} className="mb-2 last:mb-0">
                <p className="m-0 px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-soft" aria-hidden="true">
                  {g.label}
                </p>
                {g.items.map((item) => {
                  const idx = cursor++
                  const on = idx === active
                  return (
                    <div
                      key={item.key}
                      id={`${listId}-${idx}`}
                      role="option"
                      aria-selected={on}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => pick(item)}
                      className={`flex cursor-pointer items-center gap-3 rounded-[8px] px-2.5 py-2 ${on ? 'bg-muted-bg' : 'hover:bg-muted-bg/60'}`}
                    >
                      {item.group !== 'telas' && (
                        <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[6px] bg-muted-bg" aria-hidden="true">
                          {item.img ? <img src={item.img} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{item.title}</span>
                        {item.sub && <span className="block truncate text-xs text-soft">{item.sub}</span>}
                      </span>
                      <span className="shrink-0 text-xs text-soft" aria-hidden="true">
                        ↵
                      </span>
                    </div>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-outline px-3.5 py-2 text-[11px] text-soft">
          <span>↑↓ mover · Enter abrir · Esc fechar</span>
          <span>Ctrl+K</span>
        </div>
      </div>
    </div>
  )
}
