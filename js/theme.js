/* Light by default; the choice is remembered in this browser. Loaded in <head> to avoid a flash. */
(function () {
  const root = document.documentElement;
  const apply = theme => {
    root.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#f1e3af' : '#242f61');
    const b = document.getElementById('themeToggle');
    if (b) {
      // The icon shows the mode the button switches to: moon while light, sun while dark.
      const img = b.querySelector('img');
      if (img) img.src = `assets/icon_${theme === 'light' ? 'dark' : 'light'}.png?v=23`;
      b.setAttribute('aria-label', `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`);
      b.title = b.getAttribute('aria-label');
    }
  };
  let saved = null;
  try { saved = localStorage.getItem('orientle-theme'); } catch (e) { /* private mode */ }
  apply(saved === 'dark' ? 'dark' : 'light');
  document.addEventListener('DOMContentLoaded', () => {
    apply(root.dataset.theme);
    document.getElementById('themeToggle')?.addEventListener('click', () => {
      const next = root.dataset.theme === 'light' ? 'dark' : 'light';
      const change = () => {
        apply(next);
        document.dispatchEvent(new Event('themechange'));
      };
      try { localStorage.setItem('orientle-theme', next); } catch (e) { /* private mode */ }
      // Cross-fade the whole page where the browser supports it.
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(change);
      else change();
    });
  });
})();
