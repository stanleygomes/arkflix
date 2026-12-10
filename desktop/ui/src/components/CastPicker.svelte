<script lang="ts">
  // Escolher a TV: procura Chromecasts na rede e manda o vídeo pro escolhido.
  import { onMount } from 'svelte'
  import { api } from '../lib/api'
  import type { CastDevice } from '../lib/types'
  import Icon from './Icon.svelte'

  let { id, at, onclose, ondone }: { id: string; at: number; onclose: () => void; ondone: () => void } = $props()

  let devices = $state<CastDevice[]>([])
  let busy = $state(true)
  let error = $state('')

  async function search() {
    busy = true
    error = ''
    try {
      devices = (await api.castDevices()) ?? []
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    busy = false
  }

  async function pick(d: CastDevice) {
    busy = true
    error = ''
    try {
      await api.castConnect(d)
      await api.castLoad(id, Math.floor(at))
      ondone()
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      busy = false
    }
  }

  onMount(search)
</script>

<div class="picker panel" data-nav-scope role="dialog" aria-modal="true" aria-label="Transmitir pro Chromecast">
  <h2>Transmitir pra TV</h2>
  {#if busy}
    <p role="status">{devices.length ? 'Abrindo no Chromecast…' : 'Procurando Chromecasts…'}</p>
  {:else if error}
    <p role="alert">{error}</p>
  {:else if !devices.length}
    <p>Nenhum Chromecast na rede.</p>
  {/if}
  {#each devices as d (d.id)}
    <button class="opt btn" data-nav data-nav-default disabled={busy} onclick={() => pick(d)}><Icon name="cast" /> {d.name}</button>
  {/each}
  <div class="row">
    <button class="btn" data-nav onclick={search} disabled={busy}>Procurar de novo</button>
    <button class="btn" data-nav onclick={onclose}><Icon name="close" /> Fechar</button>
  </div>
</div>

<style>
  .picker {
    position: fixed;
    inset-block-start: 50%;
    inset-inline-start: 50%;
    transform: translate(-50%, -50%);
    z-index: 60;
    min-width: 22rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 1.2rem;
    background: var(--surface);
    border: var(--edge) solid var(--outline);
    border-radius: var(--radii-sm);
    box-shadow: var(--hard-sm);
  }
  h2 {
    margin: 0;
  }
  .row {
    display: flex;
    gap: 0.6rem;
  }
</style>
