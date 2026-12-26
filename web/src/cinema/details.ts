import type { Item, MediaStream, Person } from './api'

/** Chave do vídeo do YouTube no RemoteTrailers do item (a URL guarda `v=<chave>`). */
export function trailerKey(item: Pick<Item, 'RemoteTrailers'>): string | null {
  for (const t of item.RemoteTrailers ?? []) {
    try {
      const u = new URL(t.Url)
      const host = u.hostname.replace(/^www\./, '')
      const key = host === 'youtu.be' ? u.pathname.slice(1) : host.endsWith('youtube.com') ? u.searchParams.get('v') : null
      if (key && /^[\w-]{6,20}$/.test(key)) return key
    } catch {
      // URL inválida: ignora
    }
  }
  return null
}

export const trailerEmbed = (key: string) => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&rel=0`

/** Classificação indicativa do Brasil por extenso ("14" → "14 anos"). */
export function ratingLabel(r: string): string {
  const v = r.trim().toUpperCase()
  if (v === 'L' || v === 'LIVRE') return 'Livre'
  return /^\d{1,2}$/.test(v) ? `${v} anos` : r
}

const names = new Intl.DisplayNames(['pt-BR'], { type: 'language', fallback: 'none' })

function langName(s: MediaStream): string {
  if (s.DisplayLanguage) return s.DisplayLanguage
  const code = (s.Language ?? '').toLowerCase()
  if (!code || code === 'und') return ''
  try {
    const n = names.of(code)
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : code.toUpperCase()
  } catch {
    return code.toUpperCase()
  }
}

/** Idiomas distintos das faixas de áudio ou de legenda, em pt-BR, na ordem do arquivo. */
export function languages(streams: MediaStream[] | undefined, type: 'Audio' | 'Subtitle'): string[] {
  const out: string[] = []
  for (const s of streams ?? []) {
    if (s.Type !== type) continue
    const n = langName(s)
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

/** Aba do menu a que o título pertence. */
export function sectionOf(type: string | undefined): string | undefined {
  if (type === 'Movie') return '/cinema/filmes'
  if (type === 'Series') return '/cinema/series'
  if (type === 'BoxSet') return '/cinema/colecoes'
  return undefined
}

/** "3. Nome"; nome genérico ("Episódio 3") não repete o número. */
export function episodeTitle(e: Pick<Item, 'Name' | 'IndexNumber'>): string {
  if (e.IndexNumber == null || /^(epis[oó]dio|episode)\s+\d+$/i.test(e.Name.trim())) return e.Name
  return `${e.IndexNumber}. ${e.Name}`
}

/** Pessoas de um tipo, sem repetir o nome. */
export function peopleOf(people: Person[] | undefined, type: string): Person[] {
  const seen = new Set<string>()
  return (people ?? []).filter((p) => p.Type === type && !seen.has(p.Name) && !!seen.add(p.Name))
}

/** O trailer de fundo só toca se a pessoa não pediu menos movimento/dados e não há Cast. */
export function canPlayBackground(o: { reducedMotion: boolean; saveData: boolean; castActive: boolean; key: string | null }): boolean {
  return !!o.key && !o.reducedMotion && !o.saveData && !o.castActive
}

export interface CriticBadge {
  key: 'imdb' | 'rt' | 'mc'
  text: string
  /** só o número, sem o nome da fonte ("5,4", "20%", "38") */
  value: string
  label: string
  /** Rotten Tomatoes: fresco (>= 60%) ou podre. */
  fresh?: boolean
}

/** Selos das notas da crítica: só os que existem (IMDb, Rotten Tomatoes, Metacritic). */
export function criticBadges(item: Pick<Item, 'ImdbRating' | 'CriticRating' | 'Metascore'>): CriticBadge[] {
  const out: CriticBadge[] = []
  if (item.ImdbRating) {
    const v = item.ImdbRating.toFixed(1).replace('.', ',')
    out.push({ key: 'imdb', text: `★ IMDb ${v}`, value: v, label: `Nota no IMDb: ${v} de 10` })
  }
  if (item.CriticRating) {
    const v = Math.round(item.CriticRating)
    const fresh = v >= 60
    out.push({ key: 'rt', text: `${fresh ? '🍅' : '🤢'} ${v}%`, value: `${v}%`, label: `Rotten Tomatoes: ${v}%, ${fresh ? 'fresco' : 'podre'}`, fresh })
  }
  if (item.Metascore) {
    const v = Math.round(item.Metascore)
    out.push({ key: 'mc', text: `MC ${v}`, value: String(v), label: `Metacritic: ${v} de 100` })
  }
  return out
}

/** Destaque atual dentro da lista: se ela encolheu, fica no último em vez de sumir. */
export function clampIndex(index: number, count: number): number {
  return count > 0 ? Math.min(Math.max(index, 0), count - 1) : 0
}

/** Do mais novo no acervo pro mais antigo. */
export function byNewest(items: Item[]): Item[] {
  return [...items].sort((a, b) => (b.DateCreated ?? '').localeCompare(a.DateCreated ?? ''))
}

/** Destaques do dia: 4 entre os 12 de melhor nota com imagem de fundo, trocando a cada dia. */
export function pickFeatured(items: Item[], now = Date.now(), count = 4): Item[] {
  const pool = items
    .filter((i) => i.BackdropImageTags?.length)
    .sort((a, b) => (b.CommunityRating ?? 0) - (a.CommunityRating ?? 0))
    .slice(0, count * 3)
  const start = Math.floor(now / 86_400_000) * count
  return Array.from({ length: Math.min(count, pool.length) }, (_, k) => pool[(start + k) % pool.length])
}

/** Uma fileira por gênero com títulos suficientes, dos maiores pros menores. */
export function genreRows(items: Item[], min = 4, max = 8): Array<{ genre: string; items: Item[] }> {
  const by = new Map<string, Item[]>()
  for (const i of items) for (const g of new Set(i.Genres)) by.set(g, [...(by.get(g) ?? []), i])
  return [...by]
    .filter(([, list]) => list.length >= min)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt-BR'))
    .slice(0, max)
    .map(([genre, list]) => ({ genre, items: list }))
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** Onde a prévia da capa termina: 16:9, um pouco mais alta que a capa, centrada nela e sempre dentro da tela. */
export function previewBox(from: Box, viewport: number, margin = 16): Box {
  const height = Math.max(from.height * 1.08, 230)
  const width = Math.min((height * 16) / 9, viewport - margin * 2)
  const left = Math.min(Math.max(from.left + from.width / 2 - width / 2, margin), viewport - margin - width)
  return { left, top: from.top + (from.height - height) / 2, width, height }
}

/** Onde a pessoa está na série: o episódio mexido por último, se ficou no meio, ou o seguinte a ele.
 *  Vale a ordem de quem assiste: começar pela 2ª temporada não manda de volta pra 1ª. `eps` na ordem da série. */
export function currentEpisode(eps: Item[]): Item | null {
  let last = -1
  eps.forEach((e, i) => {
    const at = e.UserData?.LastPlayedDate ?? ''
    if (at && at >= (eps[last]?.UserData?.LastPlayedDate ?? '')) last = i
  })
  if (last >= 0 && !eps[last].UserData?.Played) return eps[last]
  return eps.slice(last + 1).find((e) => !e.UserData?.Played) ?? eps.find((e) => !e.UserData?.Played) ?? null
}

/** As duas listas do início sem repetir série: de cada uma, o episódio mexido por último em "continuar" (a lista
 *  vem do mais recente pro mais antigo) e, em "próximos", só as que não estão no meio de um episódio. */
export function homeQueues(resume: Item[], nextUp: Item[]): { resume: Item[]; nextUp: Item[] } {
  const seen = new Set<string>()
  const going = resume.filter((i) => {
    if (!i.SeriesId) return true
    if (seen.has(i.SeriesId)) return false
    seen.add(i.SeriesId)
    return true
  })
  return { resume: going, nextUp: nextUp.filter((i) => !i.SeriesId || !seen.has(i.SeriesId)) }
}
