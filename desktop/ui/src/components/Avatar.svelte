<script lang="ts">
  // Avatar do perfil: a inicial do nome sobre a cor do perfil (igual ao web).
  let { name, color = '#e8c9a0', size = '6rem' }: { name: string; color?: string; size?: string } = $props()
  const initial = $derived((name.trim().charAt(0) || '?').toUpperCase())
</script>

<span class="avatar" style:--size={size} style:background={color} aria-hidden="true" data-initial={initial}></span>

<style>
  .avatar {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    font-family: var(--font-display);
    font-weight: 600;
    font-size: calc(var(--size) * 0.46);
    line-height: 1;
    color: #1f1e1b;
    user-select: none;
  }
  /* a letra vem do CSS: não vira texto do botão (o nome acessível é o aria-label) */
  .avatar::before {
    content: attr(data-initial);
  }
</style>
