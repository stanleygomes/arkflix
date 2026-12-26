import { Moon, Search, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CommandPalette } from './CommandPalette'
import { usePublishTabs } from './Dock'
import { ProfileLink } from './ProfileLink'
import { useProfiles } from '../lib/profileStore'
import { DesktopLine } from './DesktopLine'
import type { LucideIcon } from 'lucide-react'
import { setPageTitle } from '../lib/nowPlaying'
import { primeKeyboard } from '../lib/keyboard'
import { PullToRefresh } from './PullToRefresh'

export interface ShellNavItem {
  to: string
  label: string
  icon?: LucideIcon
  primary?: boolean
  active?: boolean
}

export interface ShellAppConfig {
  title: string
  pageTitle?: string
  homeTo: string
  icon?: ReactNode
  nav: ShellNavItem[]
  /** Com abas, o menu fica na linha do logo (que faz as vezes de "Início") e, no celular, vira a cápsula do rodapé
   *  com estes itens. O que é do menu e não cabe nas abas aparece como atalho no início do app. */
  tabs?: ShellNavItem[]
  actions?: ReactNode
}

const THEME_KEY = 'arkflix-theme'

function currentTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light'
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

const navCls = (active?: boolean) =>
  `inline-flex min-h-[44px] items-center whitespace-nowrap text-[15px] no-underline transition-colors ${
    active
      ? 'font-bold text-text shadow-[inset_0_-2px_var(--ink)]'
      : 'font-medium text-soft hover:text-text hover:shadow-[inset_0_-2px_var(--outline)]'
  }`

function AppNav({ app, className }: { app: ShellAppConfig; className: string }) {
  return (
    <nav aria-label={app.title} className={className}>
      <ul className={`flex min-w-0 gap-4 sm:gap-5 ${app.nav.length > 5 ? 'md:max-lg:gap-2.5 md:max-lg:[&_a]:text-[14px]' : ''} overflow-x-auto list-none m-0 p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
        {app.nav.map((item) => (
          <li key={item.to} className="flex">
            <Link to={item.to} aria-current={item.active ? 'page' : undefined} className={navCls(item.active)}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Moldura do web: cabeçalho (nome ou app), navegação do app, tema e rodapé. */
export function Shell({
  children,
  wide = false,
  bare = false,
  app,
}: {
  children: ReactNode
  wide?: boolean
  /** sem cabeçalho (a home: o nome já está no corpo da página) */
  bare?: boolean
  app?: ShellAppConfig
}) {
  const [theme, setTheme] = useState<'light' | 'dark'>(currentTheme)
  const [searching, setSearching] = useState(false)
  const inline = !!app?.tabs
  usePublishTabs(app?.title ?? '', app?.tabs)
  const { pathname } = useLocation()
  const atHome = inline && pathname.replace(/\/$/, '') === app?.homeTo.replace(/\/$/, '')
  const shortcuts = atHome ? app!.nav.filter((n) => !app!.tabs!.some((t) => t.to === n.to)) : []
  // no celular o topo diz a página (a seção do menu ou, fora dele, o título), não o nome do app
  const here = inline ? ([...app!.tabs!, ...app!.nav].find((n) => n.active)?.label ?? app!.pageTitle?.split(' · ')[0]) : undefined
  const hasProfile = !!useProfiles().profile
  // quem tinha o foco ao abrir a pesquisa: recebe de volta ao fechar (senão cai no <body>)
  const opener = useRef<HTMLElement | null>(null)
  const searchingRef = useRef(false)

  // só refs e o setter: seguro de chamar do listener registrado uma vez
  function openSearch() {
    opener.current = document.activeElement as HTMLElement | null
    searchingRef.current = true
    setSearching(true)
  }
  function closeSearch() {
    searchingRef.current = false
    setSearching(false)
    const el = opener.current
    opener.current = null
    if (el && el !== document.body) requestAnimationFrame(() => el.isConnected && el.focus())
  }

  // Ctrl+K / ⌘K abre a pesquisa global em qualquer tela
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (searchingRef.current) closeSearch()
        else openSearch()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1C1B18' : '#FFFFFF')
  }, [theme])

  useEffect(() => {
    setPageTitle(app?.pageTitle || (app ? app.title : 'Arkflix'))
  }, [app?.pageTitle, app?.title, app])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      /* modo privado */
    }
    setTheme(next)
  }

  const col = app && wide ? 'w-[min(980px,calc(100%-32px))]' : 'w-[min(var(--col),calc(100%-32px))]'

  return (
    <div className="min-h-screen flex flex-col bg-bg text-body">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-on-ink"
      >
        Pular para o conteúdo
      </a>

      {!bare && (
        // no app instalado o fundo é sólido: é dele que o iOS tira a cor da barra de status (sem isso, borra o topo)
        <header className="sticky top-0 z-40 border-b border-outline/70 bg-bg/80 backdrop-blur-xl [@media(display-mode:standalone)]:bg-bg [@media(display-mode:standalone)]:backdrop-blur-none text-text pt-[env(safe-area-inset-top)]">
          <div className={`mx-auto flex min-h-[60px] sm:min-h-[68px] ${col} items-center justify-between gap-x-4 py-1.5 ${inline ? 'md:gap-x-6 lg:gap-x-8' : ''}`}>
            {app ? (
              <div className="flex items-center gap-2 min-w-0">
                <Link to={app.homeTo} aria-current={atHome ? 'page' : undefined} className="inline-flex items-center gap-2.5 no-underline text-inherit min-h-[44px] min-w-0">
                  {app.icon}
                  <span className={`font-display text-[20px] sm:text-[22px] font-semibold leading-none tracking-tight truncate ${here ? 'max-md:sr-only' : ''}`}>
                    {app.title}
                  </span>
                </Link>
                {/* o leitor de tela já tem o h1 da página */}
                {here && (
                  <span className="truncate font-display text-[22px] font-semibold leading-tight tracking-tight md:hidden" aria-hidden="true">
                    {here}
                  </span>
                )}
              </div>
            ) : (
              <Link to="/" className="inline-flex items-center gap-3 no-underline text-inherit min-h-[44px]" aria-label="Arkflix, início">
                <span className="font-display text-[24px] sm:text-[28px] font-semibold leading-none tracking-tight">Arkflix</span>
              </Link>
            )}

            {app && inline && (
              // no desktop ocupa a altura toda, pro traço da aba encostar na borda do cabeçalho
              <AppNav app={app} className="-my-1.5 hidden min-w-0 flex-1 self-stretch md:flex" />
            )}

            <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
              <button
              type="button"
              onClick={() => {
                const from = document.activeElement as HTMLElement | null
                primeKeyboard()
                openSearch()
                opener.current = from
              }}
              aria-label="Pesquisar (Ctrl+K)"
              title="Pesquisar (Ctrl+K)"
              className={`inline-flex h-[44px] w-[44px] items-center justify-center rounded-[8px] text-soft hover:bg-muted-bg hover:text-text transition-colors cursor-pointer`}
            >
              <Search className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            {app?.actions}
            <ProfileLink />
            </div>
          </div>

          {app && !inline && <AppNav app={app} className={`mx-auto ${col}`} />}
        </header>
      )}

      {/* app instalado (PWA): sem cabeçalho, esta faixa sólida segura a barra de status. Os 12px a mais
          (devolvidos na margem) são o mínimo pro iOS ler a cor dela em vez de borrar o topo */}
      {bare && <div aria-hidden="true" className="sticky top-0 z-40 -mb-3 h-[calc(env(safe-area-inset-top)+12px)] bg-bg" />}

      <main id="conteudo" className={`flex-1 mx-auto ${wide ? 'w-[min(980px,calc(100%-32px))]' : 'w-[min(var(--col),calc(100%-32px))]'} pb-16`}>
        {shortcuts.length > 0 && (
          <nav aria-label="Atalhos" className="flex gap-2 overflow-x-auto pt-4 [scrollbar-width:none] md:hidden">
            {shortcuts.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-outline bg-card px-4 text-[14px] font-medium text-text no-underline">
                {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
                {label}
              </Link>
            ))}
          </nav>
        )}
        {children}
      </main>


      {app && <PullToRefresh />}

      <CommandPalette open={searching} onClose={closeSearch} />

      <footer className="mt-16 border-t border-outline py-6 text-text">
        <div className="mx-auto flex w-[min(var(--col),calc(100%-32px))] items-center justify-between gap-4 text-sm text-soft">
          <div className="min-w-0 space-y-1">
            <p className="m-0">Arkflix · Sua mídia preservada. A bordo, a salvo.</p>
            {hasProfile && <DesktopLine />}
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-pressed={theme === 'dark'}
            aria-label={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[8px] text-soft hover:bg-muted-bg hover:text-text transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </footer>
    </div>
  )
}
