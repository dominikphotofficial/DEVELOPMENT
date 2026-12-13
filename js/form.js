import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import { CONTACT_EMAIL } from './config.js';
import { CONSENT_VERSION, LIMITS, questionsFor } from './schema.js';
import { checkField, cleanSubmission } from './validation.js';
import { loadStrings, format } from './localization.js';
import {
  OperationType,
  getFirebaseServices,
  handleFirestoreError,
  isAdminUser,
  logOut,
  signInWithGoogle,
  subscribeAuth,
} from './firebase.js';

const STEP_FIELDS = [['name', 'email', 'language'], ['title', 'category', 'description'], [], ['consent']];
const STATUS_VALUES = ['new', 'reviewing', 'accepted', 'declined'];

function generateReference() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `AID-${hex}`;
}

function sanitizeId(raw) {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `req_${Date.now()}`;
}

function isQuotaError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('Quota exceeded') || msg.includes('resource-exhausted');
}

export function initForm() {
  const t = loadStrings();
  const form = document.querySelector('#project-form');
  const panels = [...form.querySelectorAll('[data-step]')];
  const progress = [...document.querySelectorAll('.progress li')];
  const stepLabels = [...document.querySelectorAll('.step-labels span')];
  const status = document.querySelector('#step-status');
  const alertBox = document.querySelector('#form-alert');
  const back = form.querySelector('[data-back]');
  const next = form.querySelector('[data-next]');
  const send = form.querySelector('[data-send]');
  const authBar = document.querySelector('#auth-bar');
  const submissionsPanel = document.querySelector('#submissions-panel');
  const requestId = sanitizeId(
    crypto.randomUUID?.() ?? `req-${Date.now()}-${Math.random().toString(16).slice(2, 12)}`,
  );

  let step = 0;
  let dirty = false;
  let currentUser = null;
  let authReady = false;
  let firebaseConfig = null;

  const el = (name) => form.elements.namedItem(name);
  const value = (name) => (name === 'consent' ? el(name).checked : el(name).value);

  function setError(name, code) {
    const input = el(name);
    const box = form.querySelector(`#${name}-error`);
    input.setAttribute('aria-invalid', String(Boolean(code)));
    box.hidden = !code;
    const [min, max] = LIMITS[name] ?? LIMITS.answer;
    box.textContent = code ? format(t.errors[code] ?? t.errors.invalid, { min, max }) : '';
  }

  function validateStep() {
    let first;
    for (const name of STEP_FIELDS[step]) {
      const code = checkField(name, value(name));
      setError(name, code);
      if (code) first ??= el(name);
    }
    first?.focus();
    return !first;
  }

  function showQuestions() {
    const ids = questionsFor(value('category')).map((q) => q.id);
    form.querySelectorAll('[data-question]').forEach((field) => {
      field.hidden = !ids.includes(field.dataset.question);
    });
  }

  function collect() {
    const answers = {};
    for (const q of questionsFor(value('category'))) {
      answers[q.id] = el(q.id).value.trim().slice(0, LIMITS.answer[1]);
    }
    return {
      name: value('name'),
      email: value('email'),
      language: value('language'),
      title: value('title'),
      category: value('category'),
      description: value('description'),
      consent: value('consent'),
      answers,
    };
  }

  function summary() {
    const data = collect();
    const shown = (name, raw) => {
      const input = el(name);
      if (input.tagName === 'SELECT') return raw ? input.options[input.selectedIndex].text : '';
      return raw.trim();
    };
    return [
      ...STEP_FIELDS.slice(0, 2).map((names, i) => ({
        step: i,
        rows: names.map((n) => [t.fields[n], shown(n, data[n])]),
      })),
      { step: 2, rows: Object.entries(data.answers).map(([n, v]) => [t.fields[n], shown(n, v)]) },
    ];
  }

  function renderReview() {
    const review = form.querySelector('#review');
    review.replaceChildren();
    for (const group of summary()) {
      const head = document.createElement('div');
      head.className = 'review-head';
      const title = document.createElement('h3');
      title.textContent = t.steps[group.step];
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'link-btn';
      edit.textContent = t.edit;
      edit.setAttribute('aria-label', `${t.edit}: ${t.steps[group.step]}`);
      edit.addEventListener('click', () => go(group.step));
      head.append(title, edit);

      const list = document.createElement('dl');
      list.className = 'review';
      for (const [label, answer] of group.rows) {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = answer || t.empty;
        row.append(dt, dd);
        list.append(row);
      }
      review.append(head, list);
    }
  }

  function go(target, focus = true) {
    step = target;
    panels.forEach((panel, i) => {
      panel.hidden = i !== step;
    });
    progress.forEach((item, i) => item.classList.toggle('done', i <= step));
    stepLabels.forEach((label, i) => label.classList.toggle('current', i === step));
    status.textContent = `${format(t.progress, { current: step + 1, total: panels.length })}: ${t.steps[step]}`;
    back.hidden = step === 0;
    next.hidden = step === panels.length - 1;
    send.hidden = step !== panels.length - 1;
    alertBox.hidden = true;
    if (step === 2) showQuestions();
    if (step === 3) renderReview();
    if (focus) panels[step].querySelector('h2').focus();
  }

  function showAlert(...nodes) {
    alertBox.replaceChildren(...nodes);
    alertBox.hidden = false;
    alertBox.focus();
  }

  const paragraph = (content, tag = 'p') => {
    const node = document.createElement(tag);
    node.textContent = content;
    return node;
  };

  function quotaAlertNode(err) {
    const wrap = document.createElement('div');
    wrap.append(paragraph(t.firebase?.quota ?? t.errors.server));
    if (firebaseConfig?.projectId && firebaseConfig?.firestoreDatabaseId) {
      const link = document.createElement('a');
      link.href = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Firebase Console';
      wrap.append(link);
    }
    console.warn('Firestore quota reached:', err);
    return wrap;
  }

  function offerEmail(title, body, includeSignIn = false) {
    const plain = summary()
      .flatMap((g) => g.rows.filter(([, v]) => v).map(([k, v]) => `${k}\n${v}\n`))
      .join('\n');
    const subject = encodeURIComponent(`AI Development: ${value('title').trim()}`);
    const mail = document.createElement('a');
    mail.className = 'btn btn--ghost';
    mail.textContent = t.offline.mail;
    const encoded = encodeURIComponent(plain);
    mail.href = `mailto:${CONTACT_EMAIL}?subject=${subject}${encoded.length < 1800 ? `&body=${encoded}` : ''}`;

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn--ghost';
    copy.textContent = t.offline.copy;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(plain);
        copy.textContent = t.offline.copied;
      } catch {
        const area = document.createElement('textarea');
        area.readOnly = true;
        area.value = plain;
        area.rows = 8;
        area.setAttribute('aria-label', t.offline.copy);
        const field = document.createElement('div');
        field.className = 'field';
        field.append(area);
        alertBox.append(field);
        area.select();
      }
    });

    const actions = document.createElement('div');
    actions.className = 'actions';

    if (includeSignIn) {
      const signInBtn = document.createElement('button');
      signInBtn.type = 'button';
      signInBtn.className = 'btn';
      signInBtn.textContent = t.firebase?.signIn ?? 'Sign in with Google';
      signInBtn.addEventListener('click', async () => {
        try {
          await signInWithGoogle();
        } catch (err) {
          console.error('Google sign-in error:', err);
        }
      });
      actions.append(signInBtn);
    }

    actions.append(mail, copy);
    showAlert(paragraph(title, 'h3'), paragraph(body), actions);
  }

  function renderAuthBar() {
    if (!authBar) return;
    authBar.replaceChildren();
    const copyWrap = document.createElement('div');
    copyWrap.className = 'auth-bar-copy';
    const title = document.createElement('strong');
    const subtitle = document.createElement('p');
    subtitle.className = 'small muted';

    const btn = document.createElement('button');
    btn.type = 'button';

    if (currentUser) {
      title.textContent = `${t.firebase?.signedInAs ?? 'Signed in'}: ${currentUser.email ?? currentUser.displayName ?? ''}`;
      subtitle.textContent = isAdminUser(currentUser)
        ? (t.firebase?.adminBadge ?? 'Admin review mode active')
        : (t.firebase?.readyHint ?? 'Ready to save your project idea directly to Firebase.');
      btn.className = 'btn btn--ghost btn--small';
      btn.textContent = t.firebase?.signOut ?? 'Sign out';
      btn.addEventListener('click', () => {
        logOut().catch((err) => console.error('Sign out error:', err));
      });
    } else {
      title.textContent = t.firebase?.accountTitle ?? 'Save & track online';
      subtitle.textContent = t.firebase?.accountHint ?? 'Sign in with Google to submit directly to Firebase and track review status.';
      btn.className = 'btn btn--small';
      btn.textContent = t.firebase?.signIn ?? 'Sign in with Google';
      btn.addEventListener('click', async () => {
        try {
          await signInWithGoogle();
        } catch (err) {
          console.error('Sign-in failed:', err);
        }
      });
    }

    copyWrap.append(title, subtitle);
    authBar.append(copyWrap, btn);
    authBar.hidden = false;
  }

  async function loadSubmissions() {
    if (!submissionsPanel) return;
    if (!authReady || !currentUser || !currentUser.emailVerified) {
      submissionsPanel.hidden = true;
      submissionsPanel.replaceChildren();
      return;
    }

    const admin = isAdminUser(currentUser);
    const uid = currentUser.uid;
    const path = 'submissions';

    try {
      const { db } = await getFirebaseServices();
      const q = admin
        ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(50))
        : query(collection(db, path), where('ownerId', '==', uid), limit(50));

      const snapshot = await getDocs(q);
      const docs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!admin) {
        docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      }

      submissionsPanel.replaceChildren();
      if (!docs.length) {
        submissionsPanel.hidden = true;
        return;
      }

      const heading = document.createElement('h2');
      heading.textContent = admin
        ? (t.firebase?.adminHeading ?? 'Incoming submissions (Admin)')
        : (t.firebase?.userHeading ?? 'Your submitted ideas');
      submissionsPanel.append(heading);

      const list = document.createElement('div');
      list.className = 'submissions-list';

      for (const item of docs) {
        const card = document.createElement('article');
        card.className = 'submission-card';

        const head = document.createElement('div');
        head.className = 'submission-head';
        const refEl = document.createElement('span');
        refEl.className = 'mono small';
        refEl.textContent = `${item.reference} · ${item.category}`;
        const badge = document.createElement('span');
        badge.className = `status-tag status-tag--${item.status}`;
        badge.textContent = t.firebase?.statuses?.[item.status] ?? item.status;
        head.append(refEl, badge);

        const titleEl = document.createElement('h3');
        titleEl.textContent = item.title;

        const descEl = document.createElement('p');
        descEl.className = 'small muted';
        descEl.textContent = item.description.length > 220 ? `${item.description.slice(0, 220)}…` : item.description;

        const metaEl = document.createElement('p');
        metaEl.className = 'small muted';
        metaEl.textContent = admin ? `${item.name} (${item.email})` : item.email;

        const actions = document.createElement('div');
        actions.className = 'submission-actions';

        if (admin) {
          const select = document.createElement('select');
          select.setAttribute('aria-label', `${item.reference} status`);
          for (const st of STATUS_VALUES) {
            const opt = document.createElement('option');
            opt.value = st;
            opt.textContent = t.firebase?.statuses?.[st] ?? st;
            opt.selected = item.status === st;
            select.append(opt);
          }
          select.addEventListener('change', async () => {
            const targetPath = `submissions/${item.id}`;
            try {
              await updateDoc(doc(db, 'submissions', item.id), {
                status: select.value,
                updatedAt: serverTimestamp(),
              });
              badge.className = `status-tag status-tag--${select.value}`;
              badge.textContent = t.firebase?.statuses?.[select.value] ?? select.value;
            } catch (err) {
              if (isQuotaError(err)) {
                showAlert(quotaAlertNode(err));
                return;
              }
              handleFirestoreError(err, OperationType.UPDATE, targetPath);
            }
          });
          actions.append(select);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'link-btn';
        delBtn.textContent = t.firebase?.deleteLabel ?? 'Delete';
        delBtn.addEventListener('click', async () => {
          const targetPath = `submissions/${item.id}`;
          try {
            await deleteDoc(doc(db, 'submissions', item.id));
            await loadSubmissions();
          } catch (err) {
            if (isQuotaError(err)) {
              showAlert(quotaAlertNode(err));
              return;
            }
            handleFirestoreError(err, OperationType.DELETE, targetPath);
          }
        });
        actions.append(delBtn);

        card.append(head, titleEl, descEl, metaEl, actions);
        list.append(card);
      }

      submissionsPanel.append(list);
      submissionsPanel.hidden = false;
    } catch (err) {
      if (isQuotaError(err)) {
        submissionsPanel.replaceChildren(quotaAlertNode(err));
        submissionsPanel.hidden = false;
        return;
      }
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }

  async function submit() {
    if (!validateStep()) return;
    const payload = collect();
    const check = cleanSubmission(payload);
    if (!check.ok) return showAlert(paragraph(t.errors.fix));

    if (!currentUser || !currentUser.emailVerified) {
      return offerEmail(
        t.firebase?.signInRequiredTitle ?? t.offline.title,
        t.firebase?.signInRequiredBody ?? t.offline.body,
        true,
      );
    }

    send.disabled = true;
    send.textContent = t.sending;
    const targetPath = `submissions/${requestId}`;

    try {
      const { db } = await getFirebaseServices();
      const reference = generateReference();
      const clean = check.data;

      await setDoc(doc(db, 'submissions', requestId), {
        ownerId: currentUser.uid,
        ownerEmail: (currentUser.email ?? clean.email).slice(0, LIMITS.email[1]),
        name: clean.name.slice(0, LIMITS.name[1]),
        email: clean.email.toLowerCase().slice(0, LIMITS.email[1]),
        language: clean.language,
        title: clean.title.slice(0, LIMITS.title[1]),
        category: clean.category,
        description: clean.description.slice(0, LIMITS.description[1]),
        reference,
        status: 'new',
        consentGiven: true,
        consentVersion: CONSENT_VERSION,
        answers: clean.answers,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      dirty = false;
      document.querySelector('#form-intro').hidden = true;
      form.hidden = true;
      const done = document.querySelector('#done');
      done.querySelector('.reference').textContent = reference;
      done.hidden = false;
      done.querySelector('h1').focus();
      await loadSubmissions();
    } catch (err) {
      if (isQuotaError(err)) {
        showAlert(quotaAlertNode(err));
      } else {
        try {
          handleFirestoreError(err, OperationType.CREATE, targetPath);
        } catch {
          offerEmail(t.errors.server, t.offline.fallback);
        }
      }
    } finally {
      send.disabled = false;
      send.textContent = t.send;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (step < panels.length - 1) {
      if (validateStep()) go(step + 1);
    } else {
      submit();
    }
  });
  back.addEventListener('click', () => go(step - 1));
  form.addEventListener('input', (event) => {
    dirty = true;
    const { name } = event.target;
    if (event.target.getAttribute('aria-invalid') === 'true') setError(name, checkField(name, value(name)));
  });
  form.elements.namedItem('category').addEventListener('change', showQuestions);
  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault();
  });

  getFirebaseServices()
    .then(({ config }) => {
      firebaseConfig = config;
      return subscribeAuth((user) => {
        currentUser = user;
        authReady = true;
        if (user) {
          if (!el('name').value && user.displayName) el('name').value = user.displayName.slice(0, LIMITS.name[1]);
          if (!el('email').value && user.email) el('email').value = user.email.slice(0, LIMITS.email[1]);
          if (alertBox && !alertBox.hidden && step === panels.length - 1) alertBox.hidden = true;
        }
        renderAuthBar();
        loadSubmissions().catch((err) => console.error(err));
      });
    })
    .catch((err) => {
      console.warn('Firebase auth unavailable:', err);
      renderAuthBar();
    });

  form.hidden = false;
  go(0, false);
}
