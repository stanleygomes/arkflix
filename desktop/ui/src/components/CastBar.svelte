<script lang="ts">
  // Barra do Chromecast (em toda tela enquanto transmite): capa, título, tocar/
  // pausar, ±10 s, progresso (o seek vai só ao soltar), volume, legenda e parar.
  // Perdeu o sinal = "Reconectando…" no lugar; só some quando a sessão acaba.
  import { api } from '../lib/api'
  import { cast, castPlaying, castTime, castToggle } from '../lib/cast.svelte'
  import { clock } from '../lib/watch'
  import Icon from './Icon.svelte'

  const m = $derived(cast.s.media)
  const duration = $derived(m?.duration ?? 0)
  let drag = $state<number | null>(null)
  const time = $derived(drag ?? castTime())
  const pct = $derived(duration ? Math.min(100, (time / duration) * 100) : 0)
  const tracks = $derived(m?.tracks ?? [])
  const failed = $derived(m?.state === 'IDLE' && m.idleReason === 'ERROR')
  const retry = () => cast.s.item && api.castLoad(cast.s.item.id, Math.floor(castTime()), true).catch(() => {})

  const skip = (d: number) => api.castCommand('seek', Math.max(0, castTime() + d)).catch(() => {})
  function cycleTrack() {
    if (!m || !tracks.length) return
    const i = tracks.findIndex((t) => t.id === m.activeTrack)
    const next = i + 1 < tracks.length ? tracks[i + 1].id : -1
    api.castCommand('track', i === -1 ? tracks[0].id : next).catch(() => {})
  }
  const trackName = $derived(tracks.find((t) => t.id === m?.activeTrack)?.name ?? 'Sem legenda')
</script>

{#if m}
  <aside class="cast" aria-label="Transmitindo pro Chromecast">
    <span class="progress" aria-hidden="true"><span style:width={`${pct}%`}></span></span>
    <span class="now">
      {#if m.poster}<img class="art" src={m.poster} alt="" />{:else}<span class="art"></span>{/if}
      <span class="text">
        <span class="song">{m.title}</span>
        <span class="who"><Icon name="cast" /> {cast.s.device}{m.subtitle ? ` · ${m.subtitle}` : ''}</span>
      </span>
    </span>
    {#if failed}
      <span class="status" role="alert">A TV não conseguiu tocar este vídeo.</span>
      <button class="btn primary" data-nav onclick={retry}>Tentar de novo</button>
    {:else if cast.s.reconnecting}
      <span class="status" role="status">Reconectando…</span>
    {:else}
      <span class="time mono" aria-hidden="true">{clock(time)} / {clock(duration)}</span>
    {/if}
    <button class="btn cbtn" data-nav aria-label="Voltar 10 segundos" disabled={cast.s.reconnecting || failed} onclick={() => skip(-10)}><Icon name="rewind" /></button>
    <button class="btn primary cbtn" data-nav aria-label={castPlaying() ? 'Pausar' : 'Tocar'} disabled={cast.s.reconnecting || failed} onclick={castToggle}>
      <Icon name={castPlaying() ? 'pause' : 'play'} />
    </button>
    <button class="btn cbtn" data-nav aria-label="Avançar 10 segundos" disabled={cast.s.reconnecting || failed} onclick={() => skip(10)}><Icon name="forward" /></button>
    <input
      class="seek"
      type="range"
      data-nav
      min="0"
      max={Math.max(duration, 1)}
      step="1"
      value={time}
      disabled={cast.s.reconnecting || !duration}
      aria-label="Progresso"
      aria-valuetext={`${clock(time)} de ${clock(duration)}`}
      oninput={(e) => (drag = Number((e.currentTarget as HTMLInputElement).value))}
      onchange={(e) => {
        api.castCommand('seek', Number((e.currentTarget as HTMLInputElement).value)).catch(() => {})
        drag = null
      }}
    />
    {#if tracks.length}
      <button class="btn cbtn" data-nav aria-label={`Legenda: ${trackName}`} title={trackName} onclick={cycleTrack}><Icon name="cc" /></button>
    {/if}
    <button class="btn cbtn" data-nav aria-label={cast.s.muted ? 'Ligar o som' : 'Silenciar'} onclick={() => api.castCommand('mute', cast.s.muted ? 0 : 1).catch(() => {})}>
      <Icon name={cast.s.muted || cast.s.volume === 0 ? 'mute' : 'volume'} />
    </button>
    <button class="btn cbtn" data-nav aria-label="Volume menos" onclick={() => api.castCommand('volume', Math.max(0, cast.s.volume - 0.1)).catch(() => {})}>−</button>
    <button class="btn cbtn" data-nav aria-label="Volume mais" onclick={() => api.castCommand('volume', Math.min(1, cast.s.volume + 0.1)).catch(() => {})}>+</button>
    <button class="btn cbtn" data-nav aria-label="Parar de transmitir" onclick={() => api.castCommand('stop').catch(() => {})}><Icon name="close" /></button>
  </aside>
{/if}

<style>
  .cast {
    position: fixed;
    inset-inline: var(--safe);
    inset-block-end: var(--safe);
    height: var(--mini-h);
    z-index: 41;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 0.8rem 0.4rem 0.6rem;
    background: var(--surface);
    border: var(--edge) solid var(--outline);
    border-radius: var(--radii-sm);
    box-shadow: var(--hard-sm);
  }
  .progress {
    position: absolute;
    inset-inline: 0;
    inset-block-start: 0;
    height: 4px;
    background: color-mix(in srgb, var(--outline) 18%, transparent);
  }
  .progress span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .now {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .art {
    width: calc(var(--mini-h) - 1.4rem);
    height: calc(var(--mini-h) - 1.4rem);
    object-fit: cover;
    flex: none;
    border-radius: 4px;
    background: var(--surface-2, #0001);
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .song {
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .who {
    font-size: 0.9rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .time,
  .status {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .seek {
    width: 9rem;
    accent-color: var(--accent);
  }
  .cbtn {
    min-width: 2.8rem;
    min-height: 2.8rem;
    justify-content: center;
  }
</style>
