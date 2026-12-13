// Smooth progressive reveal animations for scroll sections and cards.
export function initMotion() {
  const targets = [...document.querySelectorAll('[data-reveal]')];
  if (!targets.length) return;

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !('IntersectionObserver' in window)) {
    targets.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -36px 0px' },
  );

  targets.forEach((el, index) => {
    const delay = el.dataset.delay ?? String((index % 4) * 60);
    el.style.setProperty('--reveal-delay', `${delay}ms`);
    observer.observe(el);
  });
}
