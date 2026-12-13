// Keeps the small illustrated page in step with the list beside it.
// Without JavaScript the illustration simply shows the finished state.
export function initProcess() {
  const stage = document.querySelector('.stage');
  const steps = [...document.querySelectorAll('.steps li')];
  if (!stage || !steps.length) return;

  const show = (index) => {
    if (index < 0) return;
    stage.dataset.stage = String(index + 1);
    steps.forEach((step, i) => step.classList.toggle('active', i === index));
  };

  steps.forEach((step, index) => {
    step.addEventListener('click', () => show(index));
  });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) show(steps.indexOf(entry.target));
      }),
      { rootMargin: '-56% 0px -40% 0px' },
    );
    steps.forEach((step) => observer.observe(step));
  }

  show(0);
}
