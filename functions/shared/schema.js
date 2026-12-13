// Single source of truth for the project form. The build copies this to functions/shared/.
export const LANGUAGES = ['en', 'lt', 'ru'];
export const CONSENT_VERSION = '2026-12-12';
export const CATEGORIES = ['personal', 'portfolio', 'business', 'creative', 'landing', 'experimental', 'custom'];

export const LIMITS = {
  name: [2, 100],
  email: [6, 254],
  title: [2, 120],
  description: [30, 4000],
  answer: [0, 1000],
};

// `only` / `not` control which categories see a question. All are optional.
export const QUESTIONS = [
  { id: 'work', only: ['portfolio'] },
  { id: 'business', only: ['business'] },
  { id: 'creative', only: ['creative'] },
  { id: 'action', only: ['landing'] },
  { id: 'experiment', only: ['experimental'] },
  { id: 'purpose' },
  { id: 'audience' },
  { id: 'pages', not: ['landing'] },
  { id: 'references', hint: true },
  { id: 'domain', type: 'yesno' },
  { id: 'logo', type: 'yesno' },
  { id: 'style' },
  { id: 'technical' },
];

export const YESNO = ['yes', 'no', 'unsure'];

export const questionsFor = (category) =>
  QUESTIONS.filter((q) => (!q.only || q.only.includes(category)) && !q.not?.includes(category));
