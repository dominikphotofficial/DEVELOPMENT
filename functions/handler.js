// Request handling, kept free of Firebase imports so it can be tested on its own.
import { createHmac, randomBytes } from 'node:crypto';
import { cleanSubmission } from './shared/validation.js';
import { CONSENT_VERSION } from './shared/schema.js';
import { confirmation, notification } from './emails.js';

const HOUR = 3600e3;
const DAY = 24 * HOUR;
export const RETENTION = { submission: 183 * DAY, mail: 30 * DAY };
const RATE = { ip: [5, HOUR], email: [3, DAY], all: [60, DAY] };
const MAX_BYTES = 40_000;

export function createHandler({ db, salt, allowedOrigins, mailCollection, notifyTo, now = Date.now }) {
  const hash = (value) => createHmac('sha256', salt()).update(value).digest('hex').slice(0, 40);

  return async function submitProject(req, res) {
    res.set('Cache-Control', 'no-store');
    const reply = (status, body) => res.status(status).json(body);

    if (req.method !== 'POST') return reply(405, { error: 'method' });
    if (!allowedOrigins.includes(req.get('origin'))) return reply(403, { error: 'origin' });
    if (!req.is('application/json')) return reply(415, { error: 'type' });
    if ((req.rawBody?.length ?? 0) > MAX_BYTES) return reply(413, { error: 'size' });

    const body = req.body ?? {};
    // Bots: filled honeypot or impossibly fast. Answer vaguely, store nothing.
    if (body.website || !(body.elapsedMs >= 3000)) return reply(400, { error: 'invalid' });
    if (body.consentVersion !== CONSENT_VERSION) return reply(400, { error: 'invalid' });
    if (!/^[A-Za-z0-9-]{16,64}$/.test(body.requestId ?? '')) return reply(400, { error: 'invalid' });

    const { ok, errors, data } = cleanSubmission(body);
    if (!ok) return reply(400, { error: 'invalid', fields: errors });

    // Google's front end appends the real client address last; earlier entries can be forged.
    const ip = String(req.get('x-forwarded-for') ?? '').split(',').pop().trim() || req.ip || 'unknown';
    const time = now();
    const submissionRef = db.collection('submissions').doc(body.requestId);
    const limits = [['ip', ip], ['email', data.email.toLowerCase()], ['all', 'all']].map(
      ([kind, value]) => ({ kind, ref: db.collection('rateLimits').doc(`${kind}_${hash(value)}`) }),
    );

    // One transaction: a retry cannot store twice, and parallel requests cannot slip past a limit.
    const result = await db.runTransaction(async (tx) => {
      const [existing, ...counters] = await Promise.all(
        [submissionRef, ...limits.map((l) => l.ref)].map((ref) => tx.get(ref)),
      );
      if (existing.exists) return { reference: existing.data().reference };

      const updates = [];
      for (const [i, { kind, ref }] of limits.entries()) {
        const [max, windowMs] = RATE[kind];
        const previous = counters[i].data();
        const fresh = !previous || time - previous.start >= windowMs;
        const count = fresh ? 1 : previous.count + 1;
        if (count > max) return { limited: true };
        const start = fresh ? time : previous.start;
        updates.push([ref, { count, start, expireAt: new Date(start + windowMs) }]);
      }

      const reference = `AID-${randomBytes(4).toString('hex').toUpperCase()}`;
      const { consent, email, ...rest } = data;
      tx.set(submissionRef, {
        ...rest,
        email: email.toLowerCase(),
        reference,
        status: 'new',
        consent: { given: consent, version: CONSENT_VERSION, at: new Date(time) },
        createdAt: new Date(time),
        expireAt: new Date(time + RETENTION.submission),
      });
      const mail = db.collection(mailCollection);
      const expireAt = new Date(time + RETENTION.mail);
      const about = email.toLowerCase();
      tx.set(mail.doc(`${body.requestId}-owner`), {
        to: [notifyTo], replyTo: email, message: notification(data, reference), about, expireAt,
      });
      tx.set(mail.doc(`${body.requestId}-sender`), {
        to: [email], replyTo: notifyTo, message: confirmation(data.language, reference), about, expireAt,
      });
      updates.forEach(([ref, value]) => tx.set(ref, value));
      return { reference };
    });

    if (result.limited) return reply(429, { error: 'rate' });
    return reply(200, { reference: result.reference });
  };
}
