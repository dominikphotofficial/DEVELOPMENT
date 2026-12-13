import { initNavigation } from './navigation.js';
import { initLanguageLinks } from './localization.js';
import { initMotion } from './motion.js';

initNavigation();
initLanguageLinks();
initMotion();

if (document.querySelector('.steps')) {
  import('./process.js').then(({ initProcess }) => initProcess());
}

if (document.querySelector('#project-form')) {
  import('./form.js').then(({ initForm }) => initForm());
}
