import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';
import { initNavigation } from './navigation.js';
import { initLanguageLinks } from './localization.js';
import {
  ADMIN_EMAILS,
  OperationType,
  handleFirestoreError,
  initFirebaseAuth,
  isAdminUser,
} from './firebase.js';

const PAGE_SIZE = 50;

const STATUS_LABELS = Object.freeze({
  new: 'New',
  reviewing: 'Reviewing',
  accepted: 'Accepted',
  declined: 'Declined',
});

const CATEGORY_LABELS = Object.freeze({
  personal: 'Personal website',
  portfolio: 'Portfolio',
  business: 'Small business',
  creative: 'Creative project',
  landing: 'Landing page',
  experimental: 'Experimental',
  custom: 'Custom',
});

const QUESTION_LABELS = Object.freeze({
  work: 'Portfolio work',
  business: 'Business overview',
  creative: 'Creative project details',
  action: 'Visitor action',
  experiment: 'Experiment focus',
  purpose: 'Website purpose',
  audience: 'Target audience',
  pages: 'Needed pages',
  references: 'Design references',
  domain: 'Existing domain',
  logo: 'Existing logo',
  style: 'Preferred visual style',
  technical: 'Technical requirements',
});

const LANGUAGE_LABELS = Object.freeze({
  en: 'English',
  lt: 'Lietuvių',
  ru: 'Русский',
});

function isQuotaError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('Quota exceeded') || msg.includes('resource-exhausted');
}

function formatDate(ts, withTime = false) {
  if (!ts) return '—';
  let date = null;
  if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'number' || typeof ts === 'string') {
    date = new Date(ts);
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  const options = withTime
    ? { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: 'short', day: '2-digit' };
  return new Intl.DateTimeFormat('en-GB', options).format(date);
}

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

function csvCell(value) {
  const str = String(value ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

async function copyText(text, btn, defaultLabel, doneLabel) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = doneLabel;
    window.setTimeout(() => {
      btn.textContent = defaultLabel;
    }, 1800);
  } catch {
    btn.textContent = defaultLabel;
  }
}

export async function initAdmin() {
  initNavigation();
  initLanguageLinks();

  const state = {
    user: null,
    authReady: false,
    loading: false,
    loadingMore: false,
    saving: false,
    deleting: false,
    confirmDelete: false,
    error: null,
    authError: null,
    items: [],
    lastDoc: null,
    hasMore: false,
    selectedId: null,
    filterStatus: 'all',
    filterLang: 'all',
    search: '',
    saveMessage: '',
    config: null,
    db: null,
    auth: null,
    googleProvider: null,
    authModule: null,
  };

  const els = {
    loadingView: document.querySelector('#admin-loading'),
    authGate: document.querySelector('#admin-auth-gate'),
    deniedView: document.querySelector('#admin-denied'),
    workspace: document.querySelector('#admin-workspace'),
    signInBtn: document.querySelector('#admin-signin-btn'),
    switchAccountBtn: document.querySelector('#admin-switch-btn'),
    signOutBtn: document.querySelector('#admin-signout-btn'),
    authAlert: document.querySelector('#admin-auth-alert'),
    deniedEmail: document.querySelector('#admin-denied-email'),
    allowedList: document.querySelector('#admin-allowed-list'),
    userName: document.querySelector('#admin-user-name'),
    userEmail: document.querySelector('#admin-user-email'),
    refreshBtn: document.querySelector('#admin-refresh-btn'),
    exportBtn: document.querySelector('#admin-export-btn'),
    statusAlert: document.querySelector('#admin-status-alert'),
    statTotal: document.querySelector('#stat-total'),
    statNew: document.querySelector('#stat-new'),
    statReviewing: document.querySelector('#stat-reviewing'),
    statAccepted: document.querySelector('#stat-accepted'),
    filterBar: document.querySelector('#admin-status-filters'),
    searchInput: document.querySelector('#admin-search'),
    langSelect: document.querySelector('#admin-lang-filter'),
    listContainer: document.querySelector('#admin-list'),
    listCount: document.querySelector('#admin-list-count'),
    loadMoreWrap: document.querySelector('#admin-load-more-wrap'),
    loadMoreBtn: document.querySelector('#admin-load-more-btn'),
    detailEmpty: document.querySelector('#admin-detail-empty'),
    detailBody: document.querySelector('#admin-detail-body'),
  };

  function showOnlyView(viewName) {
    els.loadingView.hidden = viewName !== 'loading';
    els.authGate.hidden = viewName !== 'signin';
    els.deniedView.hidden = viewName !== 'denied';
    els.workspace.hidden = viewName !== 'workspace';
  }

  function renderAuthError() {
    if (!state.authError) {
      els.authAlert.hidden = true;
      els.authAlert.replaceChildren();
      return;
    }
    const { code, message } = state.authError;
    els.authAlert.replaceChildren();
    els.authAlert.append(el('p', '', message));
    if (code === 'auth/unauthorized-domain' && state.config?.projectId) {
      const hint = el(
        'p',
        'small muted',
        `Add "${window.location.hostname}" to Firebase Console → Authentication → Settings → Authorized domains.`,
      );
      const link = el('a', 'project-link', 'Open Firebase Auth Settings');
      link.href = `https://console.firebase.google.com/project/${state.config.projectId}/authentication/settings`;
      link.target = '_blank';
      link.rel = 'noopener';
      els.authAlert.append(hint, link);
    }
    els.authAlert.hidden = false;
  }

  function renderWorkspaceError() {
    if (!state.error) {
      els.statusAlert.hidden = true;
      els.statusAlert.replaceChildren();
      return;
    }
    els.statusAlert.replaceChildren();
    els.statusAlert.append(el('p', '', state.error.message));
    if (state.error.quota && state.config?.projectId && state.config?.firestoreDatabaseId) {
      const link = el('a', 'project-link', 'Open Firebase Console');
      link.href = `https://console.firebase.google.com/project/${state.config.projectId}/firestore/databases/${state.config.firestoreDatabaseId}/data?openUpgradeDialog=true`;
      link.target = '_blank';
      link.rel = 'noopener';
      els.statusAlert.append(link);
    }
    els.statusAlert.hidden = false;
  }

  function filteredItems() {
    const term = state.search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (state.filterStatus !== 'all' && item.status !== state.filterStatus) return false;
      if (state.filterLang !== 'all' && item.language !== state.filterLang) return false;
      if (!term) return true;
      const haystack = [
        item.reference,
        item.title,
        item.name,
        item.email,
        item.category,
        item.description,
        item.adminNotes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(term);
    });
  }

  function renderStatsAndFilters() {
    const counts = { all: state.items.length, new: 0, reviewing: 0, accepted: 0, declined: 0 };
    for (const item of state.items) {
      if (counts[item.status] !== undefined) counts[item.status] += 1;
    }
    els.statTotal.textContent = String(counts.all);
    els.statNew.textContent = String(counts.new);
    els.statReviewing.textContent = String(counts.reviewing);
    els.statAccepted.textContent = String(counts.accepted);

    els.filterBar.querySelectorAll('[data-status-filter]').forEach((btn) => {
      const key = btn.dataset.statusFilter;
      const label = key === 'all' ? 'All' : STATUS_LABELS[key] ?? key;
      btn.textContent = `${label} (${counts[key] ?? 0})`;
      const active = state.filterStatus === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderList() {
    const visible = filteredItems();
    els.listCount.textContent = `${visible.length} shown · ${state.items.length} loaded`;
    els.loadMoreWrap.hidden = !state.hasMore;
    els.loadMoreBtn.disabled = state.loadingMore;
    els.loadMoreBtn.textContent = state.loadingMore ? 'Loading…' : 'Load older submissions';

    els.listContainer.replaceChildren();

    if (state.loading) {
      for (let i = 0; i < 4; i += 1) {
        const sk = el('div', 'admin-skeleton');
        sk.setAttribute('aria-hidden', 'true');
        sk.append(el('span', 'admin-skeleton-line admin-skeleton-line--short'), el('span', 'admin-skeleton-line'));
        els.listContainer.append(sk);
      }
      return;
    }

    if (visible.length === 0) {
      const empty = el('div', 'admin-empty');
      if (state.items.length === 0) {
        empty.append(
          el('h3', '', 'No project submissions yet'),
          el('p', 'small muted', 'Submissions sent through the public project form will appear here for review.'),
        );
        const startLink = el('a', 'btn btn--ghost btn--small', 'Open project form');
        startLink.href = '../pages/start.html';
        empty.append(startLink);
      } else {
        empty.append(
          el('h3', '', 'No matching submissions'),
          el('p', 'small muted', 'Try clearing your search term or switching the status filter.'),
        );
        const clearBtn = el('button', 'btn btn--ghost btn--small', 'Clear filters');
        clearBtn.type = 'button';
        clearBtn.addEventListener('click', () => {
          state.filterStatus = 'all';
          state.filterLang = 'all';
          state.search = '';
          els.searchInput.value = '';
          els.langSelect.value = 'all';
          render();
        });
        empty.append(clearBtn);
      }
      els.listContainer.append(empty);
      return;
    }

    if (!visible.some((item) => item.id === state.selectedId)) {
      state.selectedId = visible[0].id;
      state.confirmDelete = false;
      state.saveMessage = '';
    }

    for (const item of visible) {
      const btn = el('button', 'admin-row');
      btn.type = 'button';
      if (item.id === state.selectedId) {
        btn.classList.add('is-selected');
        btn.setAttribute('aria-current', 'true');
      }

      const top = el('div', 'admin-row-top');
      top.append(
        el('span', 'mono admin-ref', item.reference || item.id.slice(0, 12)),
        el('span', `status-tag status-tag--${item.status}`, STATUS_LABELS[item.status] ?? item.status),
      );

      const title = el('strong', 'admin-row-title', item.title || 'Untitled submission');

      const meta = el('div', 'admin-row-meta small muted');
      meta.append(
        el('span', '', item.name || 'Unknown'),
        el('span', '', '·'),
        el('span', '', CATEGORY_LABELS[item.category] ?? item.category),
        el('span', '', '·'),
        el('span', 'mono', (item.language || 'en').toUpperCase()),
        el('span', '', '·'),
        el('span', 'num', formatDate(item.createdAt)),
      );

      btn.append(top, title, meta);
      btn.addEventListener('click', () => {
        state.selectedId = item.id;
        state.confirmDelete = false;
        state.saveMessage = '';
        renderList();
        renderDetail();
      });
      els.listContainer.append(btn);
    }
  }

  function renderDetail() {
    const visible = filteredItems();
    const item = visible.find((entry) => entry.id === state.selectedId) ?? null;
    if (!item) {
      els.detailEmpty.hidden = false;
      els.detailBody.hidden = true;
      els.detailBody.replaceChildren();
      return;
    }

    els.detailEmpty.hidden = true;
    els.detailBody.hidden = false;
    els.detailBody.replaceChildren();

    // Header
    const head = el('div', 'admin-detail-head');
    const headCopy = el('div', 'admin-detail-head-copy');
    const kicker = el('div', 'admin-detail-kicker');
    kicker.append(
      el('span', 'mono admin-ref', item.reference || item.id),
      el('span', `status-tag status-tag--${item.status}`, STATUS_LABELS[item.status] ?? item.status),
    );
    headCopy.append(kicker, el('h2', '', item.title || 'Untitled submission'));
    const dates = el(
      'p',
      'small muted num',
      `Received ${formatDate(item.createdAt, true)} · Updated ${formatDate(item.updatedAt, true)}`,
    );
    headCopy.append(dates);

    const headActions = el('div', 'actions');
    const copyRefBtn = el('button', 'btn btn--ghost btn--small', 'Copy reference');
    copyRefBtn.type = 'button';
    copyRefBtn.addEventListener('click', () =>
      copyText(item.reference || item.id, copyRefBtn, 'Copy reference', 'Copied'),
    );
    const replyLink = el('a', 'btn btn--small', 'Reply by email');
    const mailSubject = encodeURIComponent(`Re: AI Development — ${item.title} (${item.reference})`);
    replyLink.href = `mailto:${encodeURIComponent(item.email)}?subject=${mailSubject}`;
    headActions.append(copyRefBtn, replyLink);
    head.append(headCopy, headActions);

    // Submitter metadata grid
    const metaGrid = el('dl', 'admin-meta-grid');
    const addMeta = (label, value, extraBtn = null) => {
      const cell = el('div', 'admin-meta-cell');
      cell.append(el('dt', 'small muted', label));
      const dd = el('dd', '');
      dd.append(el('span', '', value || '—'));
      if (extraBtn) dd.append(extraBtn);
      cell.append(dd);
      metaGrid.append(cell);
    };
    const copyEmailBtn = el('button', 'link-btn small', 'Copy');
    copyEmailBtn.type = 'button';
    copyEmailBtn.addEventListener('click', () => copyText(item.email || '', copyEmailBtn, 'Copy', 'Copied'));
    addMeta('Submitted by', item.name);
    addMeta('Email', item.email, copyEmailBtn);
    addMeta('Category', CATEGORY_LABELS[item.category] ?? item.category);
    addMeta('Language', LANGUAGE_LABELS[item.language] ?? item.language);

    // Description
    const descSection = el('div', 'admin-detail-block');
    descSection.append(
      el('h3', '', 'Project description'),
      el('p', 'admin-pre', item.description || '—'),
    );

    // Questionnaire answers
    const answersEntries = Object.entries(item.answers ?? {}).filter(([, val]) => String(val ?? '').trim() !== '');
    const answersSection = el('div', 'admin-detail-block');
    answersSection.append(el('h3', '', 'Additional details'));
    if (answersEntries.length === 0) {
      answersSection.append(el('p', 'small muted', 'No optional questionnaire answers provided.'));
    } else {
      const dl = el('dl', 'review');
      for (const [key, val] of answersEntries) {
        const row = el('div');
        row.append(el('dt', '', QUESTION_LABELS[key] ?? key), el('dd', '', String(val)));
        dl.append(row);
      }
      answersSection.append(dl);
    }

    // Triage Form (Status + Admin Notes)
    const triageForm = el('form', 'admin-triage-form');
    triageForm.append(el('h3', '', 'Review & status'));

    const statusField = el('div', 'field');
    const statusLabel = el('label', '', 'Submission status');
    statusLabel.htmlFor = 'admin-edit-status';
    const statusSelect = el('select');
    statusSelect.id = 'admin-edit-status';
    statusSelect.name = 'status';
    for (const [val, label] of Object.entries(STATUS_LABELS)) {
      const opt = el('option', '', label);
      opt.value = val;
      if (item.status === val) opt.selected = true;
      statusSelect.append(opt);
    }
    statusField.append(statusLabel, statusSelect);

    const notesField = el('div', 'field');
    const notesLabelRow = el('div', 'admin-label-row');
    const notesLabel = el('label', '', 'Private admin notes');
    notesLabel.htmlFor = 'admin-edit-notes';
    const notesCounter = el('span', 'small muted num', `${(item.adminNotes ?? '').length} / 2000`);
    notesLabelRow.append(notesLabel, notesCounter);
    const notesInput = el('textarea');
    notesInput.id = 'admin-edit-notes';
    notesInput.name = 'adminNotes';
    notesInput.rows = 4;
    notesInput.maxLength = 2000;
    notesInput.placeholder = 'Internal review notes, follow-up date, feasibility assessment…';
    notesInput.value = item.adminNotes ?? '';
    notesInput.addEventListener('input', () => {
      notesCounter.textContent = `${notesInput.value.length} / 2000`;
    });
    notesField.append(notesLabelRow, notesInput);

    const triageActions = el('div', 'admin-triage-actions');
    const saveBtn = el('button', 'btn', state.saving ? 'Saving…' : 'Save changes');
    saveBtn.type = 'submit';
    saveBtn.disabled = state.saving;
    const saveStatus = el('span', 'small muted', state.saveMessage);
    triageActions.append(saveBtn, saveStatus);

    triageForm.append(statusField, notesField, triageActions);
    triageForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      await saveSubmission(item.id, statusSelect.value, notesInput.value);
    });

    // Delete section (two-step inline confirmation)
    const dangerZone = el('div', 'admin-danger-zone');
    if (!state.confirmDelete) {
      const delBtn = el('button', 'btn btn--ghost btn--small admin-delete-btn', 'Delete submission');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => {
        state.confirmDelete = true;
        renderDetail();
      });
      dangerZone.append(delBtn);
    } else {
      dangerZone.append(el('span', 'small muted', 'Permanently delete this submission from Firestore?'));
      const confirmGroup = el('div', 'actions');
      const confirmBtn = el(
        'button',
        'btn btn--coral btn--small',
        state.deleting ? 'Deleting…' : 'Confirm delete',
      );
      confirmBtn.type = 'button';
      confirmBtn.disabled = state.deleting;
      confirmBtn.addEventListener('click', () => removeSubmission(item.id));
      const cancelBtn = el('button', 'btn btn--ghost btn--small', 'Cancel');
      cancelBtn.type = 'button';
      cancelBtn.disabled = state.deleting;
      cancelBtn.addEventListener('click', () => {
        state.confirmDelete = false;
        renderDetail();
      });
      confirmGroup.append(confirmBtn, cancelBtn);
      dangerZone.append(confirmGroup);
    }

    els.detailBody.append(head, metaGrid, descSection, answersSection, triageForm, dangerZone);
  }

  function render() {
    if (!state.authReady) {
      showOnlyView('loading');
      return;
    }
    if (!state.user) {
      showOnlyView('signin');
      renderAuthError();
      return;
    }
    if (!isAdminUser(state.user)) {
      els.deniedEmail.textContent = state.user.email || 'Unknown account';
      els.allowedList.textContent = ADMIN_EMAILS.join(', ');
      showOnlyView('denied');
      return;
    }

    showOnlyView('workspace');
    els.userName.textContent = state.user.displayName || 'Administrator';
    els.userEmail.textContent = state.user.email || '';
    renderWorkspaceError();
    renderStatsAndFilters();
    renderList();
    renderDetail();
  }

  async function loadSubmissions({ append = false } = {}) {
    if (!state.db || !isAdminUser(state.user)) return;
    if (append) {
      if (!state.lastDoc || state.loadingMore) return;
      state.loadingMore = true;
    } else {
      state.loading = true;
      state.lastDoc = null;
      state.error = null;
    }
    render();

    const targetPath = 'submissions';
    try {
      const constraints = [orderBy('createdAt', 'desc'), limit(PAGE_SIZE)];
      if (append && state.lastDoc) {
        constraints.push(startAfter(state.lastDoc));
      }
      const q = query(collection(state.db, targetPath), ...constraints);
      const snapshot = await getDocs(q);
      const rows = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      }));

      state.items = append ? [...state.items, ...rows] : rows;
      state.lastDoc = snapshot.docs[snapshot.docs.length - 1] ?? null;
      state.hasMore = snapshot.docs.length === PAGE_SIZE;
      state.error = null;
    } catch (err) {
      if (isQuotaError(err)) {
        state.error = {
          quota: true,
          message:
            'Daily Firestore free-tier quota exceeded. Quota resets daily at midnight Pacific.',
        };
      } else {
        try {
          handleFirestoreError(err, OperationType.LIST, targetPath);
        } catch {
          state.error = {
            quota: false,
            message:
              'Could not load submissions. Check your Firebase permissions or deploy the latest firestore.rules.',
          };
        }
      }
    } finally {
      state.loading = false;
      state.loadingMore = false;
      render();
    }
  }

  async function saveSubmission(id, nextStatus, nextNotes) {
    if (!state.db || !isAdminUser(state.user) || state.saving) return;
    state.saving = true;
    state.saveMessage = '';
    state.error = null;
    renderDetail();

    const targetPath = `submissions/${id}`;
    const trimmedNotes = String(nextNotes ?? '').trim().slice(0, 2000);
    try {
      await updateDoc(doc(state.db, 'submissions', id), {
        status: nextStatus,
        adminNotes: trimmedNotes,
        updatedAt: serverTimestamp(),
      });
      const idx = state.items.findIndex((item) => item.id === id);
      if (idx !== -1) {
        state.items[idx] = {
          ...state.items[idx],
          status: nextStatus,
          adminNotes: trimmedNotes,
          updatedAt: new Date(),
        };
      }
      state.saveMessage = 'Saved to Firestore.';
    } catch (err) {
      if (isQuotaError(err)) {
        state.error = {
          quota: true,
          message:
            'Daily Firestore free-tier quota exceeded. Quota resets daily at midnight Pacific.',
        };
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, targetPath);
        } catch {
          state.error = {
            quota: false,
            message: 'Could not save changes to Firestore. Check permissions and try again.',
          };
        }
      }
    } finally {
      state.saving = false;
      render();
    }
  }

  async function removeSubmission(id) {
    if (!state.db || !isAdminUser(state.user) || state.deleting) return;
    state.deleting = true;
    state.error = null;
    renderDetail();

    const targetPath = `submissions/${id}`;
    try {
      await deleteDoc(doc(state.db, 'submissions', id));
      state.items = state.items.filter((item) => item.id !== id);
      state.confirmDelete = false;
      state.selectedId = state.items[0]?.id ?? null;
    } catch (err) {
      if (isQuotaError(err)) {
        state.error = {
          quota: true,
          message:
            'Daily Firestore free-tier quota exceeded. Quota resets daily at midnight Pacific.',
        };
      } else {
        try {
          handleFirestoreError(err, OperationType.DELETE, targetPath);
        } catch {
          state.error = {
            quota: false,
            message: 'Could not delete submission. Check permissions and try again.',
          };
        }
      }
    } finally {
      state.deleting = false;
      render();
    }
  }

  function exportCsv() {
    const rows = filteredItems();
    if (!rows.length) return;
    const headers = [
      'reference',
      'status',
      'createdAt',
      'name',
      'email',
      'language',
      'category',
      'title',
      'description',
      'adminNotes',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((item) =>
        [
          csvCell(item.reference),
          csvCell(item.status),
          csvCell(formatDate(item.createdAt, true)),
          csvCell(item.name),
          csvCell(item.email),
          csvCell(item.language),
          csvCell(item.category),
          csvCell(item.title),
          csvCell(item.description),
          csvCell(item.adminNotes ?? ''),
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ai-webdev-submissions-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleSignIn() {
    if (!state.auth || !state.authModule || !state.googleProvider) return;
    state.authError = null;
    els.signInBtn.disabled = true;
    els.signInBtn.textContent = 'Signing in…';
    try {
      await state.authModule.signInWithPopup(state.auth, state.googleProvider);
    } catch (err) {
      const code = err?.code ?? '';
      let message = 'Google sign-in could not be completed. Please try again.';
      if (code === 'auth/popup-blocked') {
        message = 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
      } else if (code === 'auth/popup-closed-by-user') {
        message = 'Sign-in popup was closed before completing authentication.';
      } else if (code === 'auth/unauthorized-domain') {
        message = `This domain (${window.location.hostname}) is not authorized for Firebase sign-in yet.`;
      }
      state.authError = { code, message };
      renderAuthError();
    } finally {
      els.signInBtn.disabled = false;
      els.signInBtn.textContent = 'Sign in with Google';
    }
  }

  async function handleSignOut() {
    if (!state.auth || !state.authModule) return;
    state.items = [];
    state.selectedId = null;
    state.error = null;
    state.authError = null;
    await state.authModule.signOut(state.auth);
  }

  els.signInBtn.addEventListener('click', handleSignIn);
  els.switchAccountBtn.addEventListener('click', async () => {
    await handleSignOut();
    await handleSignIn();
  });
  els.signOutBtn.addEventListener('click', handleSignOut);
  els.refreshBtn.addEventListener('click', () => loadSubmissions({ append: false }));
  els.loadMoreBtn.addEventListener('click', () => loadSubmissions({ append: true }));
  els.exportBtn.addEventListener('click', exportCsv);

  els.filterBar.querySelectorAll('[data-status-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterStatus = btn.dataset.statusFilter;
      state.confirmDelete = false;
      state.saveMessage = '';
      render();
    });
  });

  els.searchInput.addEventListener('input', () => {
    state.search = els.searchInput.value;
    renderList();
    renderDetail();
  });

  els.langSelect.addEventListener('change', () => {
    state.filterLang = els.langSelect.value;
    renderList();
    renderDetail();
  });

  render();

  try {
    const services = await initFirebaseAuth();
    state.db = services.db;
    state.config = services.config;
    state.auth = services.auth;
    state.googleProvider = services.googleProvider;
    state.authModule = services.authModule;

    services.authModule.onAuthStateChanged(services.auth, (user) => {
      state.user = user;
      state.authReady = true;
      state.authError = null;
      if (isAdminUser(user)) {
        loadSubmissions({ append: false });
      } else {
        state.items = [];
        state.selectedId = null;
        render();
      }
    });
  } catch (err) {
    state.authReady = true;
    state.authError = {
      code: 'init-error',
      message: err instanceof Error ? err.message : 'Failed to initialize Firebase Authentication.',
    };
    render();
  }
}

initAdmin();
