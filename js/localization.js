// Pages are pre-rendered per language, so switching is a normal link.
// This keeps the visitor at the same section and provides the runtime strings.

export function initLanguageLinks() {
  document.querySelectorAll('.lang a').forEach((link) => {
    link.addEventListener('click', () => {
      if (location.hash) link.hash = location.hash;
    });
  });
}

export function loadStrings() {
  return JSON.parse(document.querySelector('#strings').textContent);
}

export const format = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '');
