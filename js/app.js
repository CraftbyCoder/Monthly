import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ================= DATE HELPERS ================= */
function toISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function formatShort(iso) { if (!iso) return ''; return parseISO(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
function formatShortNoYear(iso) { if (!iso) return ''; return parseISO(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
function formatMonthYear(y, m) { return new Date(y, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); }
function monthKey(y, m) { return `${y}-${String(m + 1).padStart(2, '0')}`; }
function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

const TODAY = new Date();
const TODAY_ISO = toISO(TODAY);

let currentUser = null;
let state = null;
let localTrackUrls = {};

/* ================= EMPTY STATE FOR NEW USERS ================= */
function getEmptyState(name = '', email = '') {
  const y = TODAY.getFullYear();
  const m = TODAY.getMonth();
  return {
    user: { name, email },
    viewYear: y,
    viewMonth: m,
    workbookYear: y,
    workbookMonth: m,
    journalYear: y,
    journalMonth: m,
    selectedDate: TODAY_ISO,
    completedDays: {},
    habitLogs: {},
    habits: [],
    goals: [],
    visionImage: null,
    affirmations: [],
    workbooksByMonth: {},
    journal: [],
    focusHistory: [],
    localTracks: [],
    tourCompleted: false
  };
}

function makeDefaultWorkbookForMonth(year, month) {
  return {
    monthKey: monthKey(year, month),
    weeks: [
      { id: 'wk1', week: 'Week 1 · Foundation', title: 'Clarity & Audit', tasks: [] },
      { id: 'wk2', week: 'Week 2 · Image', title: 'Skincare Reset', tasks: [] },
      { id: 'wk3', week: 'Week 3 · Presence', title: 'Voice & Visuals', tasks: [] },
      { id: 'wk4', week: 'Week 4 · Momentum', title: 'Systems & Boundaries', tasks: [] }
    ]
  };
}

/* ================= TOAST ================= */
let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ================= FIRESTORE SYNC ================= */
async function loadUserState(uid, email, fallbackName = '') {
  let localData = null;
  try {
    const raw = localStorage.getItem('rebrand_state_' + uid);
    if (raw) localData = JSON.parse(raw);
  } catch {}

  try {
    const ref = doc(db, 'users', uid);
    const snap = await Promise.race([
      getDoc(ref),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore timeout')), 4000))
    ]);
    if (snap.exists()) {
      const data = snap.data();
      const base = getEmptyState(data.user?.name || fallbackName, email);
      state = {
        ...base,
        ...data,
        user: { ...base.user, ...(data.user || {}) },
        workbooksByMonth: { ...(data.workbooksByMonth || {}) }
      };
    } else if (localData) {
      state = { ...getEmptyState(fallbackName || email.split('@')[0], email), ...localData };
    } else {
      state = getEmptyState(fallbackName || email.split('@')[0], email);
      saveState(true);
    }
  } catch (err) {
    console.warn('Firestore blocked/unavailable, using local state:', err);
    state = localData
      ? { ...getEmptyState(fallbackName || email.split('@')[0], email), ...localData }
      : getEmptyState(fallbackName || email.split('@')[0], email);
  }
}

async function saveState(silent = false) {
  if (!currentUser || !state) return;
  try {
    // Store locally first so mobile/offline always keeps data
    localStorage.setItem('rebrand_state_' + currentUser.uid, JSON.stringify(state));

    // Try Firestore with a 2s timeout so UI never hangs
    await Promise.race([
      setDoc(doc(db, 'users', currentUser.uid), state, { merge: true }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore timeout')), 2000)),
      console.log('Firestore save completed for user:', currentUser.uid)
    ]);
  } catch (e) {
    if (!silent) console.warn('Firestore save skipped:', e);
  }
}

/* ================= ONBOARDING TOUR ================= */
function showTourIfNeeded() {
  if (!state || state.tourCompleted) return;
  const overlay = document.createElement('div');
  overlay.id = 'tour-overlay';
  overlay.style.cssText = `
    position:fixed;inset:0;z-index:3000;background:rgba(36,32,46,0.55);
    display:grid;place-items:center;padding:20px;backdrop-filter:blur(4px);
  `;
  overlay.innerHTML = `
    <div style="max-width:480px;background:#fdfcfa;border-radius:20px;padding:28px;border:1px solid #e5e1dc;box-shadow:0 20px 50px rgba(0,0,0,0.2);">
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6f6a7c;margin-bottom:8px;">Welcome to Rebrand</div>
      <h2 style="font-family:'Instrument Serif',serif;font-size:30px;color:#2d2358;margin-bottom:10px;">Let’s set up your first month</h2>
      <ol style="font-size:14px;line-height:1.7;color:#24202e;padding-left:18px;margin-bottom:18px;">
        <li><strong>Calendar:</strong> Click any day and mark it complete when you show up.</li>
        <li><strong>My Habits:</strong> Add 2–3 daily habits (e.g. Morning routine, Water).</li>
        <li><strong>My Workbook:</strong> Add tasks for each week of the month.</li>
        <li><strong>My Goals, Vision &amp; Journal:</strong> Pin goals with dates, upload a vision board, and log reflections.</li>
        <li><strong>Focus:</strong> Run a 90-minute timer with built-in sounds or your own device music.</li>
      </ol>
      <button id="tour-start-btn" class="btn-primary">Start My First Month</button>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.querySelector('#tour-start-btn').addEventListener('click', async () => {
    state.tourCompleted = true;
    await saveState();
    overlay.remove();
    showToast('You’re ready to begin!');
  });
}

/* ================= AUTH ================= */
function bindAuthEvents() {
  const loginBox = document.getElementById('login-box');
  const registerBox = document.getElementById('register-box');

  document.getElementById('show-register-btn')?.addEventListener('click', () => {
    if (loginBox) loginBox.style.display = 'none';
    if (registerBox) registerBox.style.display = 'block';
  });
  document.getElementById('show-login-btn')?.addEventListener('click', () => {
    if (registerBox) registerBox.style.display = 'none';
    if (loginBox) loginBox.style.display = 'block';
  });

  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    const pass = document.getElementById('login-pass').value;
    try {
      await signInWithEmailAndPassword(auth, email, pass);
    } catch (err) {
      handleAuthError(err);
    }
  });

  document.getElementById('register-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const pass = document.getElementById('reg-pass').value;
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      state = getEmptyState(name, email);
      await setDoc(doc(db, 'users', cred.user.uid), state);
      showToast('Account created!');
    } catch (err) {
      handleAuthError(err, email);
    }
  });

  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    await signOut(auth);
  });

    onAuthStateChanged(auth, async (user) => {
  const appEl = document.getElementById('app');
  const authEl = document.getElementById('auth-screen');

  if (user) {
    currentUser = user;
    // Set fallback state immediately so app opens right away
    state = getEmptyState(user.displayName || (user.email || '').split('@')[0], user.email || '');
    authEl.classList.add('hidden');
    appEl.classList.add('ready');
    renderAll();

    // Now try to load Firestore data in background
    try {
      await loadUserState(user.uid, user.email || '', user.displayName || '');
      renderAll();
      showTourIfNeeded();
    } catch (e) {
      console.warn('Firestore load skipped/blocked:', e);
      showTourIfNeeded();
    }
  } else {
    currentUser = null;
    state = null;
    appEl.classList.remove('ready');
    authEl.classList.remove('hidden');
  }
});
}

function handleAuthError(err, email = '') {
  if (err.code === 'auth/email-already-in-use') {
    showToast('This email is already registered. Switching to Sign In...');
    document.getElementById('register-box').style.display = 'none';
    document.getElementById('login-box').style.display = 'block';
    document.getElementById('login-email').value = email;
    return;
  }
  if (err.code === 'auth/invalid-email') {
    showToast('Please enter a valid email address.');
    return;
  }
  if (err.code === 'auth/weak-password') {
    showToast('Password should be at least 6 characters.');
    return;
  }
  if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found') {
    showToast('Invalid email or password. Please try again.');
    return;
  }
  showToast(err.message.replace('Firebase: ', ''));
}

/* ================= BOOT ================= */
window.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => document.getElementById('splash')?.classList.add('hidden'), 800);
  bindAuthEvents();
  bindNavEvents();
  bindCalendarEvents();
  bindGoalsEvents();
  bindHabitsEvents();
  bindVisionEvents();
  bindWorkbookEvents();
  bindJournalEvents();
  bindFocusEvents();
});

/* ================= NAV ================= */
function bindNavEvents() {
  document.querySelectorAll('.nav-item').forEach(btn =>
    btn.addEventListener('click', () => switchView(btn.dataset.view))
  );
}
function switchView(viewName) {
  document.querySelectorAll('.nav-item').forEach(b =>
    b.classList.toggle('active', b.dataset.view === viewName)
  );
  document.querySelectorAll('.view').forEach(v =>
    v.classList.toggle('active', v.id === `view-${viewName}`)
  );
  document.querySelector('.main-area').scrollTop = 0;
}
function renderAll() {
  if (!state) return;
  renderSidebarProgress();
  renderHome();
  renderGoals();
  renderHabits();
  renderVision();
  renderWorkbook();
  renderJournal();
  renderFocus();
}

/* ================= SIDEBAR / HELPERS ================= */
function getMonthPrefix(y = state.viewYear, m = state.viewMonth) {
  return `${y}-${String(m + 1).padStart(2, '0')}-`;
}
function countMonthCompleted(y = state.viewYear, m = state.viewMonth) {
  const p = getMonthPrefix(y, m);
  return Object.keys(state.completedDays || {}).filter(k => k.startsWith(p) && state.completedDays[k]).length;
}
function renderSidebarProgress() {
  const total = daysInMonth(state.viewYear, state.viewMonth);
  const done = countMonthCompleted();
  document.getElementById('side-month-title').textContent = formatMonthYear(state.viewYear, state.viewMonth);
  document.getElementById('side-progress-fill').style.width =
    `${Math.max(4, Math.min(100, Math.round((done / total) * 100)))}%`;
  document.getElementById('side-days-complete').textContent = `${done} of ${total} days complete`;
}
function computeStreak() {
  let streak = 0, cursor = new Date();
  if (!state.completedDays?.[toISO(cursor)]) cursor.setDate(cursor.getDate() - 1);
  while (true) {
    if (state.completedDays?.[toISO(cursor)]) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else break;
  }
  return streak;
}
function getAffirmationForDate(iso) {
  const dayNum = parseISO(iso).getDate();
  if (state.affirmations?.length) return state.affirmations[(dayNum - 1) % state.affirmations.length].text;
  return 'Add your first affirmation in My Vision.';
}
function getWorkbookForMonth(y, m) {
  const mk = monthKey(y, m);
  if (!state.workbooksByMonth) state.workbooksByMonth = {};
  if (!state.workbooksByMonth[mk]) state.workbooksByMonth[mk] = makeDefaultWorkbookForMonth(y, m);
  return state.workbooksByMonth[mk];
}
function getModuleForDate(iso) {
  const dt = parseISO(iso);
  const wb = getWorkbookForMonth(dt.getFullYear(), dt.getMonth());
  return wb.weeks[Math.min(3, Math.floor((dt.getDate() - 1) / 7))] || wb.weeks[0];
}
function getHabitLogFor(dateISO, habit) {
  const dayLog = state.habitLogs?.[dateISO];
  if (dayLog && dayLog[habit.id]) return dayLog[habit.id];
  return habit.type === 'counter' ? { current: 0 } : { done: false };
}
function setHabitLogFor(dateISO, habitId, val) {
  if (!state.habitLogs) state.habitLogs = {};
  if (!state.habitLogs[dateISO]) state.habitLogs[dateISO] = {};
  state.habitLogs[dateISO][habitId] = val;
  saveState();
}

/* ================= CALENDAR ================= */
function bindCalendarEvents() {
  document.getElementById('prev-month-btn')?.addEventListener('click', () => changeMonth(-1));
  document.getElementById('next-month-btn')?.addEventListener('click', () => changeMonth(1));
  document.getElementById('today-btn')?.addEventListener('click', () => {
    state.viewYear = TODAY.getFullYear();
    state.viewMonth = TODAY.getMonth();
    state.selectedDate = TODAY_ISO;
    saveState();
    renderAll();
    showToast('Jumped to today');
  });
  document.getElementById('toggle-selected-complete-btn')?.addEventListener('click', toggleSelectedDateComplete);
}
function changeMonth(delta) {
  let m = state.viewMonth + delta, y = state.viewYear;
  if (m < 0) { m = 11; y--; }
  if (m > 11) { m = 0; y++; }
  state.viewMonth = m;
  state.viewYear = y;
  const p = getMonthPrefix(y, m);
  if (!state.selectedDate.startsWith(p)) {
    const dayToSelect = (y === TODAY.getFullYear() && m === TODAY.getMonth()) ? TODAY.getDate() : 1;
    state.selectedDate = `${p}${String(dayToSelect).padStart(2, '0')}`;
  }
  saveState();
  renderSidebarProgress();
  renderHome();
  renderHabits();
  renderJournalDateLabel();
}
function selectDate(iso) {
  state.selectedDate = iso;
  const dt = parseISO(iso);
  state.viewYear = dt.getFullYear();
  state.viewMonth = dt.getMonth();
  saveState();
  renderSidebarProgress();
  renderHome();
  renderHabits();
  renderJournalDateLabel();
}
function toggleSelectedDateComplete() {
  const iso = state.selectedDate;
  if (!state.completedDays) state.completedDays = {};
  if (state.completedDays[iso]) {
    delete state.completedDays[iso];
    showToast(`${formatShortNoYear(iso)} unchecked`);
  } else {
    state.completedDays[iso] = true;
    showToast(`${formatShortNoYear(iso)} completed!`);
  }
  saveState();
  renderSidebarProgress();
  renderHome();
}

function renderHome() {
  const firstName = (state.user?.name || 'Friend').split(' ')[0];
  document.getElementById('welcome-heading').textContent = `Welcome back, ${firstName}.`;
  document.getElementById('welcome-sub').textContent =
    `Viewing ${formatMonthYear(state.viewYear, state.viewMonth)} · Selected: ${formatShort(state.selectedDate)}. One checked day at a time.`;
  document.getElementById('home-affirmation').textContent = `“${getAffirmationForDate(state.selectedDate)}”`;
  document.getElementById('calendar-month-title').textContent = formatMonthYear(state.viewYear, state.viewMonth);

  const isSelectedDone = !!state.completedDays?.[state.selectedDate];
  document.getElementById('toggle-selected-complete-btn').textContent = isSelectedDone
    ? `✓ ${formatShortNoYear(state.selectedDate)} Completed`
    : `Mark ${formatShortNoYear(state.selectedDate)} Complete`;

  const mod = getModuleForDate(state.selectedDate);
  const selDt = parseISO(state.selectedDate);
  const weekNum = Math.min(4, Math.floor((selDt.getDate() - 1) / 7) + 1);
  document.getElementById('daily-task-meta').textContent =
    `Week ${weekNum} · ${mod.week.split('·')[1]?.trim() || 'Focus Module'}`;
  document.getElementById('daily-task-title').textContent = mod.title;

  const y = state.viewYear, m = state.viewMonth;
  const firstDay = new Date(y, m, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(y, m, 1 - startOffset);
  const grid = document.getElementById('calendar-grid');
  grid.innerHTML = '';
  for (let i = 0; i < 42; i++) {
    const dt = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const iso = toISO(dt);
    const inCurrentMonth = dt.getMonth() === m && dt.getFullYear() === y;
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'day-cell';
    if (!inCurrentMonth) cell.classList.add('other-month');
    if (state.completedDays?.[iso]) cell.classList.add('done');
    if (iso === TODAY_ISO) cell.classList.add('today');
    if (iso === state.selectedDate) cell.classList.add('selected');
    cell.innerHTML = `
      <span>${dt.getDate()}</span>
      ${state.completedDays?.[iso] ? '<span class="mini-check">✓</span>' : ''}
      ${iso === TODAY_ISO ? '<span class="today-dot"></span>' : ''}
    `;
    cell.addEventListener('click', () => selectDate(iso));
    grid.appendChild(cell);
  }

  const totalDays = daysInMonth(y, m);
  const doneCount = countMonthCompleted(y, m);
  const focusPrefix = getMonthPrefix(y, m);
  const focusCount = (state.focusHistory || []).filter(f => (f.dateISO || '').startsWith(focusPrefix)).length;
  const daysLeft = (y === TODAY.getFullYear() && m === TODAY.getMonth())
    ? Math.max(0, totalDays - TODAY.getDate())
    : (new Date(y, m, 1) > TODAY ? totalDays : 0);

  document.getElementById('stat-month-done').textContent = doneCount;
  document.getElementById('stat-streak').textContent = computeStreak();
  document.getElementById('stat-focus-month').textContent = focusCount;
  document.getElementById('stat-month-left').textContent = daysLeft;

  document.getElementById('selected-day-habits-label').textContent =
    state.selectedDate === TODAY_ISO
      ? `Today's Habits · ${formatShortNoYear(state.selectedDate)}`
      : `Habits · ${formatShort(state.selectedDate)}`;

  const list = document.getElementById('home-habits-list');
  list.innerHTML = '';
  if (!state.habits?.length) {
    list.innerHTML = `<p style="font-size:13px;color:var(--text-muted);padding:8px 0;">No habits yet. Add some in <strong>My Habits</strong>.</p>`;
    return;
  }
  state.habits.forEach(h => {
    const log = getHabitLogFor(state.selectedDate, h);
    const row = document.createElement('div');
    row.className = 'habit-mini-row';
    if (h.type === 'counter') {
      const current = log.current || 0;
      const full = current >= h.goal;
      const controlsHtml = h.goal <= 12
        ? `<div class="water-glasses">${Array.from({ length: h.goal }, (_, idx) =>
            `<button class="glass-btn ${idx < current ? 'filled' : ''}" data-idx="${idx}"></button>`).join('')}</div>`
        : `<div class="counter-controls">
             <button class="mini-btn" data-action="minus">−</button>
             <span style="font-size:12px;font-weight:600;color:var(--primary);">${current}/${h.goal}</span>
             <button class="mini-btn" data-action="plus">+</button>
           </div>`;
      row.innerHTML = `
        <div class="habit-mini-info" style="flex:1;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <div class="habit-name-text">${escapeHtml(h.name)}</div>
              <span class="habit-sub-text">${current} of ${h.goal} ${escapeHtml(h.unit || '')}</span>
            </div>
            <label class="check-box-label ${full ? 'checked' : ''}">
              <input type="checkbox" ${full ? 'checked' : ''} data-counter-toggle />
              <span>${escapeHtml(h.name)}</span>
            </label>
          </div>
          ${controlsHtml}
        </div>`;
      row.querySelectorAll('.glass-btn').forEach(g => g.addEventListener('click', () => {
        const idx = Number(g.dataset.idx);
        setHabitLogFor(state.selectedDate, h.id, { current: current === idx + 1 ? idx : idx + 1 });
        renderHome();
        renderHabits();
      }));
      row.querySelector('[data-action="minus"]')?.addEventListener('click', () => {
        setHabitLogFor(state.selectedDate, h.id, { current: Math.max(0, current - 1) });
        renderHome(); renderHabits();
      });
      row.querySelector('[data-action="plus"]')?.addEventListener('click', () => {
        setHabitLogFor(state.selectedDate, h.id, { current: Math.min(h.goal, current + 1) });
        renderHome(); renderHabits();
      });
      row.querySelector('[data-counter-toggle]').addEventListener('change', (e) => {
        setHabitLogFor(state.selectedDate, h.id, { current: e.target.checked ? h.goal : 0 });
        renderHome(); renderHabits();
      });
    } else {
      row.innerHTML = `
        <div class="habit-mini-info" style="flex:1;">
          <div class="habit-name-text">${escapeHtml(h.name)}</div>
          <span class="habit-sub-text">Daily check-off</span>
        </div>
        <label class="check-box-label ${log.done ? 'checked' : ''}">
          <input type="checkbox" ${log.done ? 'checked' : ''} />
          <span>${escapeHtml(h.name)}</span>
        </label>`;
      row.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
        setHabitLogFor(state.selectedDate, h.id, { done: e.target.checked });
        renderHome(); renderHabits();
      });
    }
    list.appendChild(row);
  });
}

/* ================= GOALS ================= */
function bindGoalsEvents() {
  document.getElementById('goal-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = document.getElementById('goal-input').value.trim();
    const category = document.getElementById('goal-cat').value;
    const targetDate = document.getElementById('goal-date').value || state.selectedDate;
    if (!text) return;
    state.goals.unshift({ id: 'g' + Date.now(), text, category, targetDate, done: false });
    document.getElementById('goal-input').value = '';
    saveState();
    renderGoals();
    showToast('Goal added');
  });
}
function renderGoals() {
  const dateInput = document.getElementById('goal-date');
  if (dateInput) dateInput.value = state.selectedDate || TODAY_ISO;
  const wrap = document.getElementById('goals-list');
  wrap.innerHTML = '';
  if (!state.goals?.length) {
    wrap.innerHTML = `<div class="card" style="color:var(--text-muted);text-align:center;">No goals yet. Add your first monthly milestone above.</div>`;
    return;
  }
  state.goals.forEach(g => {
    const div = document.createElement('div');
    div.className = 'goal-card';
    div.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;">
        <button class="check-box-label ${g.done ? 'checked' : ''}" style="padding:4px 8px;">${g.done ? '✓' : '○'}</button>
        <div>
          <div style="font-weight:600;${g.done ? 'text-decoration:line-through;color:var(--text-muted);' : ''}">${escapeHtml(g.text)}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">
            ${escapeHtml(g.category)}
            ${g.targetDate ? `<span class="date-pill">📅 ${formatShort(g.targetDate)}</span>` : ''}
          </div>
        </div>
      </div>
      <button class="icon-x">✕</button>`;
    div.querySelector('.check-box-label').addEventListener('click', () => {
      g.done = !g.done; saveState(); renderGoals();
    });
    div.querySelector('.icon-x').addEventListener('click', () => {
      state.goals = state.goals.filter(x => x.id !== g.id);
      saveState(); renderGoals(); showToast('Goal removed');
    });
    wrap.appendChild(div);
  });
}

/* ================= HABITS ================= */
const QUICK_HABITS = [
  { name: 'Sleep 7+ hours', type: 'check' },
  { name: 'Walk 8,000 steps', type: 'counter', goal: 8000, unit: 'steps' },
  { name: 'Protein', type: 'counter', goal: 100, unit: 'g' },
  { name: 'Meditation', type: 'check' },
  { name: 'Read 10 pages', type: 'check' },
  { name: 'No spend', type: 'check' },
  { name: 'Screen-free hour', type: 'check' },
  { name: 'Stretch', type: 'check' }
];

function bindHabitsEvents() {
  const typeSelect = document.getElementById('habit-type');
  typeSelect?.addEventListener('change', () => {
    const isCounter = typeSelect.value === 'counter';
    document.getElementById('habit-goal-group').style.display = isCounter ? 'block' : 'none';
    document.getElementById('habit-unit-group').style.display = isCounter ? 'block' : 'none';
  });
  document.getElementById('habit-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('habit-name').value.trim();
    const type = typeSelect.value;
    if (!name) return;
    state.habits.push(type === 'counter'
      ? {
          id: 'h' + Date.now(),
          name,
          type,
          goal: Math.max(1, Number(document.getElementById('habit-goal').value) || 8),
          unit: document.getElementById('habit-unit').value.trim() || 'times'
        }
      : { id: 'h' + Date.now(), name, type: 'check' });
    document.getElementById('habit-name').value = '';
    saveState();
    renderHabits();
    renderHome();
    showToast(`Habit "${name}" added`);
  });
  ['hab-tab-selected', 'hab-tab-7', 'hab-tab-month'].forEach(id => {
    document.getElementById(id)?.addEventListener('click', () => {
      ['hab-tab-selected', 'hab-tab-7', 'hab-tab-month'].forEach(t =>
        document.getElementById(t).classList.remove('active')
      );
      document.getElementById(id).classList.add('active');
      renderHabits();
    });
  });
}

function renderHabits() {
  document.getElementById('hab-tab-selected').textContent = formatShort(state.selectedDate);
  const wrap = document.getElementById('habits-full-list');
  wrap.innerHTML = '';
  const is7 = document.getElementById('hab-tab-7').classList.contains('active');
  const isMonth = document.getElementById('hab-tab-month').classList.contains('active');

  if (!state.habits?.length) {
    wrap.innerHTML = `<div style="color:var(--text-muted);font-size:13.5px;padding:12px 0;">No habits yet. Pick a quick-add habit below or create your own on the right.</div>`;
    renderQuickAdd();
    return;
  }

  if (isMonth) {
    const y = state.viewYear, m = state.viewMonth, totalDays = daysInMonth(y, m);
    let html = `
      <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">
        Showing habit completions for <strong>${formatMonthYear(y, m)}</strong>
      </div>
      <div style="overflow-x:auto;">
        <table class="history-table">
          <thead><tr><th>Date</th><th>Completed Habits</th><th>Status</th></tr></thead>
          <tbody>`;
    for (let day = 1; day <= totalDays; day++) {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const doneNames = state.habits
        .filter(h => {
          const l = getHabitLogFor(iso, h);
          return h.type === 'counter' ? (l.current || 0) >= h.goal : !!l.done;
        })
        .map(h => h.name);
      html += `
        <tr style="cursor:pointer;" data-day-iso="${iso}">
          <td><strong>${formatShortNoYear(iso)}</strong></td>
          <td>${doneNames.length ? escapeHtml(doneNames.join(', ')) : '—'}</td>
          <td>${doneNames.length
            ? `<span class="badge-done">${doneNames.length}/${state.habits.length} done</span>`
            : `<span class="badge-miss">0/${state.habits.length}</span>`}</td>
        </tr>`;
    }
    html += `</tbody></table></div>`;
    wrap.innerHTML = html;
    wrap.querySelectorAll('tr[data-day-iso]').forEach(tr => tr.addEventListener('click', () => {
      selectDate(tr.dataset.dayIso);
      document.getElementById('hab-tab-selected').classList.add('active');
      document.getElementById('hab-tab-month').classList.remove('active');
      renderHabits();
    }));
    renderQuickAdd();
    return;
  }

  state.habits.forEach(h => {
    const log = getHabitLogFor(state.selectedDate, h);
    const row = document.createElement('div');
    row.className = 'habit-row';
    let dotsHtml = '';
    if (is7) {
      const baseDt = parseISO(state.selectedDate);
      const dots = [];
      for (let i = 6; i >= 0; i--) {
        const dt = new Date(baseDt.getFullYear(), baseDt.getMonth(), baseDt.getDate() - i);
        const iso = toISO(dt);
        const l = getHabitLogFor(iso, h);
        const done = h.type === 'counter' ? (l.current || 0) >= h.goal : !!l.done;
        dots.push(`<span class="h-dot ${done ? 'done' : ''}" title="${formatShortNoYear(iso)}"></span>`);
      }
      dotsHtml = `<div class="habit-dots">${dots.join('')}</div>`;
    }
    const sub = h.type === 'counter'
      ? `${log.current || 0} of ${h.goal} ${escapeHtml(h.unit || '')}`
      : 'Daily check-off';
    row.innerHTML = `
      <div>
        <div style="font-weight:600;font-size:14.5px;">${escapeHtml(h.name)}</div>
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${sub}</div>
        ${dotsHtml}
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <label class="check-box-label ${(h.type === 'counter' ? (log.current || 0) >= h.goal : log.done) ? 'checked' : ''}">
          <input type="checkbox" ${(h.type === 'counter' ? (log.current || 0) >= h.goal : log.done) ? 'checked' : ''} />
          <span>${escapeHtml(h.name)}</span>
        </label>
        <button class="icon-x">✕</button>
      </div>`;
    row.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
      if (h.type === 'counter') setHabitLogFor(state.selectedDate, h.id, { current: e.target.checked ? h.goal : 0 });
      else setHabitLogFor(state.selectedDate, h.id, { done: e.target.checked });
      renderHabits();
      renderHome();
    });
    row.querySelector('.icon-x').addEventListener('click', () => {
      state.habits = state.habits.filter(x => x.id !== h.id);
      saveState();
      renderHabits();
      renderHome();
      showToast('Habit removed');
    });
    wrap.appendChild(row);
  });
  renderQuickAdd();
}

function renderQuickAdd() {
  const quickWrap = document.getElementById('quick-habits-wrap');
  quickWrap.innerHTML = '';
  QUICK_HABITS.forEach(q => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = q.name;
    b.addEventListener('click', () => {
      if (state.habits.some(h => h.name.toLowerCase() === q.name.toLowerCase())) {
        showToast('Already in your habits');
        return;
      }
      state.habits.push({
        id: 'h' + Date.now(),
        name: q.name,
        type: q.type,
        goal: q.goal || 1,
        unit: q.unit || ''
      });
      saveState();
      renderHabits();
      renderHome();
      showToast(`Added "${q.name}"`);
    });
    quickWrap.appendChild(b);
  });
}

/* ================= VISION ================= */
function bindVisionEvents() {
  const dropzone = document.getElementById('vision-dropzone');
  const fileInput = document.getElementById('vision-file');
  dropzone?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (f) handleVisionFile(f);
  });
  document.getElementById('remove-vision-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.visionImage = null;
    saveState();
    renderVision();
    showToast('Vision board removed');
  });
  document.getElementById('affirmation-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('affirmation-input');
    const text = input.value.trim();
    if (!text) return;
    const colors = ['lavender', 'sage', 'blush'];
    state.affirmations.push({
      id: 'a' + Date.now(),
      text,
      color: colors[state.affirmations.length % colors.length]
    });
    input.value = '';
    saveState();
    renderVision();
    renderHome();
    showToast('Affirmation pinned');
  });
}
function handleVisionFile(file) {
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 800 / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      state.visionImage = canvas.toDataURL('image/jpeg', 0.72);
      saveState();
      renderVision();
      showToast('Vision board updated');
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}
function renderVision() {
  const preview = document.getElementById('vision-preview');
  const placeholder = document.getElementById('vision-placeholder');
  const removeBtn = document.getElementById('remove-vision-btn');
  if (state.visionImage) {
    preview.src = state.visionImage;
    preview.style.display = 'block';
    placeholder.style.display = 'none';
    removeBtn.style.display = 'inline-block';
  } else {
    preview.style.display = 'none';
    placeholder.style.display = 'block';
    removeBtn.style.display = 'none';
  }
  const grid = document.getElementById('affirmations-grid');
  grid.innerHTML = '';
  if (!state.affirmations?.length) {
    grid.innerHTML = `<div style="font-size:13px;color:var(--text-muted);">No affirmations yet. Add one above.</div>`;
    return;
  }
  state.affirmations.forEach(a => {
    const note = document.createElement('div');
    note.className = `sticky-note ${a.color || 'lavender'}`;
    note.innerHTML = `<div>${escapeHtml(a.text)}</div><button class="del-note">Remove</button>`;
    note.querySelector('.del-note').addEventListener('click', () => {
      state.affirmations = state.affirmations.filter(x => x.id !== a.id);
      saveState();
      renderVision();
      renderHome();
    });
    grid.appendChild(note);
  });
}

/* ================= WORKBOOK ================= */
function bindWorkbookEvents() {
  document.getElementById('wb-prev-month')?.addEventListener('click', () => {
    let m = state.workbookMonth - 1, y = state.workbookYear;
    if (m < 0) { m = 11; y--; }
    state.workbookMonth = m;
    state.workbookYear = y;
    saveState();
    renderWorkbook();
  });
  document.getElementById('wb-next-month')?.addEventListener('click', () => {
    let m = state.workbookMonth + 1, y = state.workbookYear;
    if (m > 11) { m = 0; y++; }
    state.workbookMonth = m;
    state.workbookYear = y;
    saveState();
    renderWorkbook();
  });
}
function renderWorkbook() {
  document.getElementById('wb-month-title').textContent = formatMonthYear(state.workbookYear, state.workbookMonth);
  const wb = getWorkbookForMonth(state.workbookYear, state.workbookMonth);
  const wrap = document.getElementById('workbook-list');
  wrap.innerHTML = '';
  wb.weeks.forEach(sec => {
    const card = document.createElement('div');
    card.className = 'workbook-week';
    const tasksHtml = sec.tasks.length
      ? sec.tasks.map(t => `
        <div class="workbook-task ${t.done ? 'done' : ''}" data-task-id="${t.id}">
          <label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;">
            <input type="checkbox" ${t.done ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--primary);" />
            <span class="task-text">${escapeHtml(t.text)}</span>
          </label>
          <button class="icon-x">✕</button>
        </div>`).join('')
      : `<div style="font-size:13px;color:var(--text-muted);padding:6px 0;">No tasks yet — add one below.</div>`;
    card.innerHTML = `
      <div class="workbook-week-head">
        <div style="flex:1;">
          <div class="section-label" style="margin-bottom:2px;">${escapeHtml(sec.week)}</div>
          <input type="text" class="wb-title-input" value="${escapeHtml(sec.title)}"
            style="font-family:'Instrument Serif',serif;font-size:22px;border:1px solid transparent;background:transparent;width:100%;padding:2px 4px;border-radius:6px;" />
        </div>
      </div>
      <div>${tasksHtml}</div>
      <form class="add-task-inline">
        <input type="text" placeholder="Add a new task for this week..." required />
        <button type="submit" class="btn-pill solid" style="padding:7px 14px;">+ Add Task</button>
      </form>`;
    card.querySelector('.wb-title-input').addEventListener('change', (e) => {
      sec.title = e.target.value.trim() || sec.title;
      saveState();
      renderHome();
      showToast('Week title updated');
    });
    card.querySelectorAll('.workbook-task input[type="checkbox"]').forEach(cb =>
      cb.addEventListener('change', () => {
        const task = sec.tasks.find(x => x.id === cb.closest('.workbook-task').dataset.taskId);
        if (task) {
          task.done = cb.checked;
          saveState();
          renderWorkbook();
        }
      })
    );
    card.querySelectorAll('.workbook-task .icon-x').forEach(btn =>
      btn.addEventListener('click', () => {
        sec.tasks = sec.tasks.filter(x => x.id !== btn.closest('.workbook-task').dataset.taskId);
        saveState();
        renderWorkbook();
        showToast('Task deleted');
      })
    );
    card.querySelector('.add-task-inline').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = e.target.querySelector('input');
      const text = inp.value.trim();
      if (!text) return;
      sec.tasks.push({ id: 't' + Date.now(), text, done: false });
      saveState();
      renderWorkbook();
      showToast('Task added');
    });
    wrap.appendChild(card);
  });
}

/* ================= JOURNAL ================= */
function bindJournalEvents() {
  document.getElementById('jn-prev-month')?.addEventListener('click', () => {
    let m = state.journalMonth - 1, y = state.journalYear;
    if (m < 0) { m = 11; y--; }
    state.journalMonth = m;
    state.journalYear = y;
    saveState();
    renderJournal();
  });
  document.getElementById('jn-next-month')?.addEventListener('click', () => {
    let m = state.journalMonth + 1, y = state.journalYear;
    if (m > 11) { m = 0; y++; }
    state.journalMonth = m;
    state.journalYear = y;
    saveState();
    renderJournal();
  });
  document.getElementById('journal-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = document.getElementById('journal-text').value.trim();
    if (!text) return;
    const mood = document.getElementById('journal-mood').value;
    const entryDate = state.selectedDate || TODAY_ISO;
    const dt = parseISO(entryDate);
    state.journalYear = dt.getFullYear();
    state.journalMonth = dt.getMonth();
    state.journal.unshift({ id: 'j' + Date.now(), dateISO: entryDate, mood, text });
    document.getElementById('journal-text').value = '';
    saveState();
    renderJournal();
    showToast('Journal entry saved');
  });
}
function renderJournalDateLabel() {
  const lbl = document.getElementById('journal-date-label');
  if (lbl) {
    lbl.textContent = state.selectedDate === TODAY_ISO
      ? `Reflection for Today (${formatShort(state.selectedDate)})`
      : `Reflection for ${formatShort(state.selectedDate)}`;
  }
}
function renderJournal() {
  renderJournalDateLabel();
  const y = state.journalYear, m = state.journalMonth, mk = monthKey(y, m);
  const monthLabel = formatMonthYear(y, m);
  document.getElementById('jn-month-title').textContent = monthLabel;
  document.getElementById('journal-month-count-label').textContent = `${monthLabel} Entries`;
  const entries = (state.journal || []).filter(j => (j.dateISO || '').startsWith(mk + '-'));
  const wrap = document.getElementById('journal-list');
  wrap.innerHTML = '';
  if (!entries.length) {
    wrap.innerHTML = `<div class="card" style="color:var(--text-muted);text-align:center;">No journal entries for ${monthLabel} yet.</div>`;
    return;
  }
  entries.forEach(j => {
    const el = document.createElement('div');
    el.className = 'journal-entry';
    el.innerHTML = `
      <div class="meta">
        <span>${formatShort(j.dateISO)} · <strong>${escapeHtml(j.mood)}</strong></span>
        <button class="icon-x">✕</button>
      </div>
      <p style="font-size:14.5px;line-height:1.55;">${escapeHtml(j.text)}</p>`;
    el.querySelector('.icon-x').addEventListener('click', () => {
      state.journal = state.journal.filter(x => x.id !== j.id);
      saveState();
      renderJournal();
    });
    wrap.appendChild(el);
  });
}

/* ================= FOCUS ================= */
let timerSeconds = 90 * 60, timerTotal = 90 * 60, timerInterval = null, timerRunning = false;
let activeAudioNodes = [], currentSound = 'river', currentPlayingTrackId = null;

function bindFocusEvents() {
  document.getElementById('timer-start-btn')?.addEventListener('click', toggleTimer);
  document.getElementById('timer-reset-btn')?.addEventListener('click', resetTimer);
  document.querySelectorAll('#sound-buttons .chip').forEach(btn =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('#sound-buttons .chip').forEach(b => b.classList.remove('active-chip'));
      console.log('Selected sound:', btn.dataset.sound);
      btn.classList.add('active-chip');
      currentSound = btn.dataset.sound;
      if (timerRunning) startSound(currentSound);
      else showToast(`Selected sound: ${btn.textContent}`);
    })
  );
  document.getElementById('sound-volume')?.addEventListener('input', (e) => {
    const vol = parseFloat(e.target.value);
    activeAudioNodes.forEach(n => {
      if (n.audioEl) n.audioEl.volume = vol;
      if (n.gain) n.gain.gain.value = vol;
    });
  });
  const musicInput = document.getElementById('local-music-input');
  document.getElementById('upload-music-btn')?.addEventListener('click', () => musicInput.click());
  musicInput?.addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    files.forEach(file => {
      const id = 'trk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      localTrackUrls[id] = URL.createObjectURL(file);
      state.localTracks.push({
        id,
        name: file.name.replace(/\.[^/.]+$/, ''),
        size: Math.round(file.size / 1024) + ' KB'
      });
    });
    if (files.length) {
      saveState();
      renderFocus();
      showToast(`${files.length} track(s) added`);
    }
  });
}
function playLocalTrack(trackId) {
  const player = document.getElementById('local-audio-player');
  const url = localTrackUrls[trackId];
  if (!url) {
    showToast('Re-select file from device to play in this session');
    return;
  }
  if (currentPlayingTrackId === trackId && !player.paused) {
    player.pause();
    currentPlayingTrackId = null;
    renderFocus();
    return;
  }
  player.src = url;
  player.style.display = 'block';
  player.play()
    .then(() => {
      currentPlayingTrackId = trackId;
      renderFocus();
      showToast('Playing local track');
    })
    .catch(() => showToast('Click play on the audio bar'));
}
function setTimerDuration(mins) {
  if (timerRunning) return;
  timerTotal = mins * 60;
  timerSeconds = mins * 60;
  updateTimerUI();
  showToast(`Timer set to ${mins} minutes`);
}
function toggleTimer() {
  if (!timerRunning) {
    timerRunning = true;
    document.getElementById('timer-start-btn').textContent = 'Pause';
    document.getElementById('timer-status').textContent = 'Focusing';
    startSound(currentSound);
    timerInterval = setInterval(() => {
      if (timerSeconds > 0) {
        timerSeconds--;
        updateTimerUI();
      } else {
        completeFocusBlock();
      }
    }, 1000);
  } else {
    timerRunning = false;
    clearInterval(timerInterval);
    stopSound();
    document.getElementById('timer-start-btn').textContent = 'Resume';
    document.getElementById('timer-status').textContent = 'Paused';
  }
}
function resetTimer() {
  timerRunning = false;
  clearInterval(timerInterval);
  stopSound();
  timerSeconds = timerTotal;
  document.getElementById('timer-start-btn').textContent = 'Start';
  document.getElementById('timer-status').textContent = 'Ready';
  updateTimerUI();
}
function completeFocusBlock() {
  clearInterval(timerInterval);
  timerRunning = false;
  stopSound();
  const task = document.getElementById('focus-task-input').value.trim() || 'Deep focus session';
  state.focusHistory.unshift({
    id: 'f' + Date.now(),
    dateISO: state.selectedDate,
    task,
    minutes: Math.round(timerTotal / 60)
  });
  saveState();
  resetTimer();
  renderFocus();
  renderHome();
  showToast('Focus block complete!');
}
function updateTimerUI() {
  const m = Math.floor(timerSeconds / 60), s = timerSeconds % 60;
  document.getElementById('timer-display').textContent =
    `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  document.getElementById('timer-progress').style.strokeDashoffset =
    2 * Math.PI * 100 * (1 - timerSeconds / timerTotal);
}
function renderFocus() {
  document.getElementById('focus-block-count').textContent = (state.focusHistory || []).length;
  updateTimerUI();
  const histWrap = document.getElementById('focus-history-list');
  histWrap.innerHTML = '';
  if (!state.focusHistory?.length) {
    histWrap.innerHTML = `<div style="font-size:13px;color:var(--text-muted);padding:6px 0;">No focus blocks logged yet.</div>`;
  } else {
    state.focusHistory.slice(0, 5).forEach(f => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;gap:8px;';
      row.innerHTML = `
        <span><strong>${escapeHtml(formatShortNoYear(f.dateISO))}</strong> · ${escapeHtml(f.task)}</span>
        <span style="color:var(--text-muted);white-space:nowrap;">${f.minutes} min</span>`;
      histWrap.appendChild(row);
    });
  }
  const listEl = document.getElementById('local-music-list');
  listEl.innerHTML = '';
  if (!state.localTracks?.length) {
    listEl.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted);padding:6px 0;">No device tracks added yet.</div>`;
    return;
  }
  state.localTracks.forEach(trk => {
    const div = document.createElement('div');
    div.className = 'local-track-item' + (currentPlayingTrackId === trk.id ? ' playing' : '');
    div.innerHTML = `
      <div style="min-width:0;flex:1;">
        <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(trk.name)}</div>
        <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(trk.size || '')}</div>
      </div>
      <button class="btn-pill solid" style="padding:5px 12px;font-size:11.5px;">${currentPlayingTrackId === trk.id ? 'Pause' : 'Play'}</button>
      <button class="icon-x">✕</button>`;
    div.querySelector('.btn-pill').addEventListener('click', () => playLocalTrack(trk.id));
    div.querySelector('.icon-x').addEventListener('click', () => {
      if (currentPlayingTrackId === trk.id) {
        document.getElementById('local-audio-player').pause();
        currentPlayingTrackId = null;
      }
      if (localTrackUrls[trk.id]) {
        URL.revokeObjectURL(localTrackUrls[trk.id]);
        delete localTrackUrls[trk.id];
      }
      state.localTracks = state.localTracks.filter(x => x.id !== trk.id);
      saveState();
      renderFocus();
      showToast('Track removed');
    });
    listEl.appendChild(div);
  });
}
function startSound(type) {
  stopSound();
  const assetMap = {
    river: 'assets/audio/gentle-river.mp3',
    ocean: 'assets/audio/ocean-waves.mp3',
    brown: 'assets/audio/brown-noise.mp3',
    pad: 'assets/audio/calm-pad.mp3',
    garden: 'assets/audio/magical-garden.mp3'
  };
  const audio = new Audio(assetMap[type]);
  audio.loop = true;
  audio.volume = parseFloat(document.getElementById('sound-volume').value) || 0.4;
  audio.play().catch(() => {});
  activeAudioNodes = [{
    audioEl: audio,
    source: { stop: () => audio.pause() },
    gain: { gain: { value: audio.volume } }
  }];
}
function stopSound() {
  activeAudioNodes.forEach(n => {
    try { n.source.stop(); } catch {}
    try { if (n.audioEl) n.audioEl.pause(); } catch {}
  });
  activeAudioNodes = [];
}

/* ================= UTIL ================= */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Expose switchView / setTimerDuration for inline HTML onclick handlers
window.switchView = switchView;
window.setTimerDuration = setTimerDuration;