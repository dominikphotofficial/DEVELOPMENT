// Public configuration only. Never put keys or secrets in this file.
// Paste the URL printed by `firebase deploy` for the submitProject function, then commit.
// While it is empty the form says that online sending is off and offers an email draft.
const isStaticPages =
  typeof location !== 'undefined' &&
  (location.hostname.endsWith('dominikphotofficial.lt') ||
    location.hostname.endsWith('.github.io') ||
    location.hostname.endsWith('.pages.dev'));

export const SUBMIT_ENDPOINT = isStaticPages ? '' : '/api/submit';
export const CONTACT_EMAIL = 'ai@dominikphotofficial.lt';
