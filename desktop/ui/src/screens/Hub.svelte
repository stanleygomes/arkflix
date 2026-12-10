<script lang="ts">
  // Início: o hub do web. Saudação, os três mundos (Games, Cinema, Music) e as
  // ações da conta (Trocar, Editar, Sair). Tudo navegável pelo controle.
  import { tick } from 'svelte'
  import Avatar from '../components/Avatar.svelte'
  import HelpBar from '../components/HelpBar.svelte'
  import Icon from '../components/Icon.svelte'
  import { activity } from '../lib/activity.svelte'
  import { api } from '../lib/api'
  import { pushHandler } from '../lib/input'
  import { focusDefault } from '../lib/nav'
  import { playableCount, playableLabel } from '../lib/library'
  import { play } from '../lib/sound'
  import { app, applyBoot, confirm, currentProfile, go, isKids, resetTo, toast } from '../lib/state.svelte'

  const me = $derived(currentProfile())
  const hour = new Date().getHours()
  const hello = hour < 5 ? 'Boa madrugada' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'

  // sincronizando com o servidor (tarefa "remote" do Go): ainda não dá pra contar
  const loadingGames = $derived(activity.tasks.some((t) => t.id === 'remote' && t.state === 'running'))

  type Card = { id: string; title: string; hint: string; icon: 'pad' | 'film' | 'music'; on: boolean; open: () => void }
  const cards = $derived<Card[]>([
    { id: 'games', title: 'Games', hint: loadingGames ? 'Carregando…' : playableLabel(playableCount(app.games)), icon: 'pad', on: true, open: () => resetTo({ name: 'home' }) },
    {
      id: 'cinema',
      title: 'Cinema',
      hint: app.watch?.connected ? 'Filmes e séries' : 'Entre pra ver filmes e séries',
      icon: 'film',
      on: !!app.watch?.connected,
      open: () => go({ name: 'watch' }),
    },
    {
      id: 'music',
      title: 'Music',
      hint: app.music?.connected ? 'Sua música' : 'Entre pra ouvir sua música',
      icon: 'music',
      on: !!app.music?.connected,
      open: () => go({ name: 'music' }),
    },
  ])

  $effect(() => {
    tick().then(focusDefault)
  })
  // o início é a raiz: voltar não faz nada
  $effect(() =>
    pushHandler((a) => {
      if (app.pin || app.confirm || app.prompt) return false
      return a === 'back'
    }),
  )

  function open(c: Card) {
    play('accept')
    if (!c.on) {
      go({ name: 'settings', tab: 'server' })
      return
    }
    c.open()
  }

  async function signOut() {
    const ok = await confirm(`Sair da conta de ${me?.name ?? 'este perfil'}? As contas desse perfil saem deste computador.`, 'Sair', true)
    if (!ok) return
    try {
      await api.signOut('')
      applyBoot(await api.bootstrap())
      if (app.profile?.setup) resetTo({ name: 'welcome' })
      else resetTo({ name: 'profiles' })
    } catch (err) {
      play('error')
      toast((err as Error).message, 'error')
    }
  }
</script>

<div class="page">
  <main class="hub" aria-labelledby="hub-title">
    <header class="hello">
      {#if me}<Avatar name={me.name} color={me.color} size="4.5rem" />{/if}
      <div>
        <h1 id="hub-title">{hello}, {me?.name ?? ''}</h1>
        <p class="muted">{me?.username ? me.username : 'Perfil neste computador'}</p>
      </div>
    </header>
    <ul class="cards">
      {#each cards as c, i (c.id)}
        <li>
          <button class="card" class:off={!c.on} data-nav data-nav-default={i === 0 ? '' : undefined} data-card={c.id} onclick={() => open(c)}>
            <span class="ic" aria-hidden="true"><Icon name={c.icon} size="2.4rem" /></span>
            <span class="t">{c.title}</span>
            <span class="h">{c.on ? c.hint : c.hint}</span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="actions">
      <button class="btn" data-nav onclick={() => go({ name: 'profiles' })}><Icon name="resume" /> Trocar</button>
      {#if me && !isKids()}
        <button class="btn" data-nav onclick={() => go({ name: 'profile', id: me.id })}><Icon name="pencil" /> Editar</button>
        <button class="btn" data-nav onclick={signOut}><Icon name="power" /> Sair</button>
      {/if}
    </div>
  </main>
  <HelpBar hints={[{ button: 'south', label: 'Abrir' }]} />
</div>

<style>
  .page {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .hub {
    flex: 1;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 2.4rem;
    padding: 2rem;
    overflow-y: auto;
  }
  .hello {
    display: flex;
    align-items: center;
    gap: 1.25rem;
  }
  h1 {
    font-size: clamp(2.2rem, 5vw, 3.6rem);
  }
  .muted {
    color: var(--muted);
  }
  .cards {
    list-style: none;
    margin: 0;
    padding: 0.75rem;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 1.75rem;
  }
  .card {
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 0.6rem;
    width: 14rem;
    padding: 1.5rem 1rem 1.25rem;
    font: inherit;
    color: var(--text);
    background: var(--surface);
    border: var(--edge) solid var(--outline);
    border-radius: var(--radii-sm);
    box-shadow: var(--hard);
    cursor: pointer;
    transition:
      transform var(--t) var(--ease),
      box-shadow var(--t) var(--ease);
  }
  .card:hover,
  .card:focus-visible {
    transform: translate(-2px, -2px);
    box-shadow: var(--hard-up);
  }
  .card:active {
    transform: translate(4px, 4px);
    box-shadow: none;
  }
  .card.off {
    border-style: dashed;
    box-shadow: none;
  }
  .ic {
    color: var(--accent);
  }
  .t {
    font-family: var(--font-label);
    font-size: 1.3rem;
  }
  .h {
    font-size: 0.9rem;
    color: var(--muted);
    text-align: center;
  }
  .actions {
    display: flex;
    gap: 1rem;
  }
</style>
