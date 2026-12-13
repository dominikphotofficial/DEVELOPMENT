// Shared by the browser and the Cloud Function (copied to functions/shared/ by the build).
import { CATEGORIES, LANGUAGES, LIMITS, YESNO, questionsFor } from './schema.js';

const EMAIL = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]{2,}$/;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** Returns an error code, or null when the value is acceptable. */
export function checkField(name, value) {
  if (name === 'consent') return value === true ? null : 'consent';
  const v = text(value);
  if (!v) return 'required';
  if (name === 'language') return LANGUAGES.includes(v) ? null : 'required';
  if (name === 'category') return CATEGORIES.includes(v) ? null : 'required';
  const [min, max] = LIMITS[name];
  if (name === 'email' && (!EMAIL.test(v) || v.length > max)) return 'email';
  if (v.length < min) return 'short';
  if (v.length > max) return 'long';
  return null;
}

export const FIELDS = ['name', 'email', 'language', 'title', 'category', 'description', 'consent'];

/** Validates a whole submission and returns only known, trimmed fields. */
export function cleanSubmission(input) {
  const errors = {};
  const data = {};
  for (const name of FIELDS) {
    const code = checkField(name, input?.[name]);
    if (code) errors[name] = code;
    data[name] = name === 'consent' ? input?.[name] === true : text(input?.[name]);
  }
  // Line breaks in single-line fields could forge lines in the notification email.
  for (const name of ['name', 'title']) data[name] = data[name].replace(/\s+/g, ' ');

  data.answers = {};
  for (const q of questionsFor(data.category)) {
    const value = text(input?.answers?.[q.id]);
    if (!value) continue;
    if (q.type === 'yesno' && !YESNO.includes(value)) errors[q.id] = 'invalid';
    else if (value.length > LIMITS.answer[1]) errors[q.id] = 'long';
    else data.answers[q.id] = value;
  }
  return { ok: Object.keys(errors).length === 0, errors, data };
}
