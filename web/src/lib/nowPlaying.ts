/**
 * Título da aba: enquanto toca música vira "▶ Faixa · Artista" (⏸ na pausa), pra
 * aparecer na aba e na lista de abas do navegador; senão, o título da página.
 * Toda tela muda o título por aqui (setPageTitle), nunca direto no document.title.
 */
let page = 'Arkflix'
let playing: string | null = null

function apply() {
  document.title = playing ?? page
}

export function setPageTitle(title: string) {
  page = title
  apply()
}

export function setNowPlaying(title: string | null) {
  playing = title
  apply()
}

/** "▶ Faixa · Artista" ou "⏸ Faixa · Artista". */
export function nowPlayingTitle(title: string, artist: string | undefined, isPlaying: boolean): string {
  return `${isPlaying ? '▶' : '⏸'} ${title}${artist ? ` · ${artist}` : ''}`
}
