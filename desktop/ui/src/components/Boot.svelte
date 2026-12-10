<script lang="ts">
  // Ao abrir (só no app desktop): toca o som de abertura, a não ser que
  // "reduzir animações" esteja ligado.
  import { onMount } from 'svelte'
  import { play, unlock } from '../lib/sound'
  import { app } from '../lib/state.svelte'

  onMount(() => {
    if (app.mode !== 'desktop' || app.settings?.a11y.reduceMotion) return
    unlock()
    play('boot')
  })
</script>
