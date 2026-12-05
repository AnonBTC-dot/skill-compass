// @ts-check
// Small, dependency-free client for the skill-compass API. Every capability on this page is a
// plain call to the documented REST API (see /docs). All text from the API or the LLM goes into
// the page as text nodes, never as HTML.

const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (document.querySelector(sel));
const el = (/** @type {string} */ tag, /** @type {Record<string,string>} */ attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return node;
};
const SVG_NS = 'http://www.w3.org/2000/svg';
const svg = (/** @type {string} */ tag, /** @type {Record<string, string | number>} */ attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

/** Line icons on a 24px grid. Constant path data, never user text. */
const ICONS = {
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  check: 'M5 12.5 10 17 19 7',
  skip: 'M5 5l8 7-8 7M15 5v14',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 5v16',
  x: 'M6 6l12 12M18 6 6 18',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  tool: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  link: 'M10 14 21 3M15 3h6v6M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
};
function icon(/** @type {keyof typeof ICONS} */ name) {
  const node = svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  node.append(svg('path', { d: ICONS[name] }));
  return node;
}

const state = {
  /** @type {any} */ learner: null,
  goalKind: 'role',
  /** @type {string[]} */ stackSkills: [],
  /** @type {any[]} */ roles: [],
  /** Step whose study panel is open, and the last answer per step, so ticking a topic does not call the LLM again. */
  /** @type {string | null} */ openStudy: null,
  /** @type {Map<string, any>} */ studyCache: new Map(),
  /** Bumped whenever cached study answers go stale, so late responses are dropped. */
  studyGeneration: 0,
  /** @type {Set<string>} */ studyLoading: new Set(),
  /** Replay the route's entrance animation on the next render (new plan or learner). */
  animateRoute: true,
  /** @type {string | null} Step just marked done, to celebrate it once. */ justDone: null,
  /** @type {string | null} Control inside the study panel to focus once it is redrawn. */ refocus: null,
  studyJustOpened: false,
  /** @type {{ role: 'learner' | 'coach', text: string }[]} Last turns of the coach chat. */
  chat: [],
  /** Bumped when the chat is cleared, so a late reply for an old chat is dropped. */
  chatGeneration: 0,
  chatBusy: false,
  /** @type {{ stepId: string, learnerId: string, sheet: any, meta: any, picks: number[], submitted: number[] | null, result: any } | null} Open quiz, kept across redraws. */
  quiz: null,
  /** @type {number | null} Daily minutes in the "what if" slider. */
  paceMinutes: null,
  paceTouched: false,
};

async function api(path, { method = 'GET', body, agent = false } = /** @type {any} */ ({})) {
  /** @type {Record<string,string>} */
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (agent) headers['x-llm-fault'] = /** @type {HTMLSelectElement} */ ($('#fault')).value;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (agent) void pollMonitor();
  if (!res.ok) throw new Error(data.message ?? `Request failed (${res.status})`);
  return data;
}

async function busy(/** @type {HTMLButtonElement} */ button, /** @type {() => Promise<void>} */ work) {
  button.disabled = true;
  button.classList.add('busy');
  try {
    await work();
  } catch (error) {
    alertError(error);
  } finally {
    button.disabled = false;
    button.classList.remove('busy');
  }
}

function toast(/** @type {string} */ message, kind = 'info') {
  const box = el('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  $('#toasts').append(box);
  setTimeout(() => {
    box.classList.add('leaving');
    setTimeout(() => box.remove(), 320);
  }, 5000);
}

function alertError(error) {
  toast(error instanceof Error ? error.message : String(error), 'error');
}

const seconds = (/** @type {number} */ ms) => `${(ms / 1000).toFixed(1)}s`;

/** Shows who answered: Claude, or the built-in planner and why. */
function sourceBanner(meta) {
  if (meta.source === 'llm') {
    return el('div', { class: 'source llm' }, icon('sparkle'), el('div', {}, el('b', {}, `Claude answered in ${seconds(meta.latencyMs)}`), el('span', {}, meta.model)));
  }
  if (meta.reason === 'not_needed') return el('div', { class: 'source info' }, icon('info'), el('div', {}, el('span', {}, meta.detail)));
  return el(
    'div',
    { class: 'source fallback' },
    icon('shield'),
    el(
      'div',
      {},
      el('b', {}, `Built-in planner answered (${String(meta.reason).replaceAll('_', ' ')})`),
      el('span', {}, `${meta.detail} ${meta.attempts} attempt${meta.attempts === 1 ? '' : 's'}, ${seconds(meta.latencyMs)}.`),
    ),
  );
}

// ---------- 1. Skill profile ----------

function addSkillRow(name = '', level = 3) {
  const row = el('div', { class: 'skill-row' });
  const input = /** @type {HTMLInputElement} */ (el('input', { list: 'skill-names', placeholder: 'e.g. Python', value: name, 'aria-label': 'Skill' }));
  const select = el('select', { 'aria-label': 'Level' });
  for (const [v, label] of [[1, '1 · heard of it'], [2, '2 · tried it'], [3, '3 · productive'], [4, '4 · strong'], [5, '5 · could teach it']]) {
    const option = el('option', { value: String(v) }, label);
    if (v === level) option.setAttribute('selected', '');
    select.append(option);
  }
  const remove = el('button', { type: 'button', class: 'btn ghost icon', title: 'Remove skill', 'aria-label': 'Remove skill' }, icon('x'));
  remove.addEventListener('click', () => row.remove());
  row.append(input, select, remove);
  $('#skills').append(row);
}

function readSkills() {
  return [...document.querySelectorAll('#skills .skill-row')]
    .map((row) => ({
      skill: /** @type {HTMLInputElement} */ (row.querySelector('input')).value.trim(),
      level: Number(/** @type {HTMLSelectElement} */ (row.querySelector('select')).value),
    }))
    .filter((s) => s.skill !== '');
}

function setGoalKind(kind) {
  state.goalKind = kind;
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.getAttribute('data-goal') === kind;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-pressed', String(active));
  }
  for (const panel of document.querySelectorAll('.goal-panel')) panel.classList.toggle('hidden', panel.getAttribute('data-panel') !== kind);
}

function renderStackChips() {
  $('#stack-chips').replaceChildren(
    ...state.stackSkills.map((name) => {
      const remove = el('button', { type: 'button', title: `Remove ${name}`, 'aria-label': `Remove ${name}` }, '×');
      remove.addEventListener('click', () => {
        state.stackSkills = state.stackSkills.filter((s) => s !== name);
        renderStackChips();
      });
      return el('span', { class: 'chip' }, name, remove);
    }),
  );
}

/** Moves whatever is typed in the stack box into the goal skills. */
function addPendingStackSkill() {
  const input = /** @type {HTMLInputElement} */ ($('#stack-input'));
  const name = input.value.trim();
  if (!name) return;
  if (!state.stackSkills.includes(name)) state.stackSkills.push(name);
  input.value = '';
  renderStackChips();
}

function readGoal() {
  if (state.goalKind === 'stack') addPendingStackSkill();
  if (state.goalKind === 'role') return { kind: 'role', roleId: /** @type {HTMLSelectElement} */ ($('#role-select')).value };
  if (state.stackSkills.length === 0) {
    throw new Error(
      state.goalKind === 'stack'
        ? 'Pick at least one skill for your stack (choose it from the list or press Enter).'
        : 'Paste a job posting and press "Extract skills with Claude" first.',
    );
  }
  if (state.goalKind === 'text') {
    const description = /** @type {HTMLTextAreaElement} */ ($('#goal-text')).value.trim().slice(0, 2000) || 'Project';
    return { kind: 'project', description, skills: state.stackSkills };
  }
  return { kind: 'stack', skills: state.stackSkills };
}

async function saveProfile(event) {
  event.preventDefault();
  const form = /** @type {HTMLFormElement} */ (event.target);
  const data = new FormData(form);
  await busy(/** @type {HTMLButtonElement} */ ($('#save-profile')), async () => {
    const body = {
      name: String(data.get('name')),
      experienceYears: Number(data.get('years')),
      minutesPerDay: Number(data.get('minutes')),
      skills: readSkills(),
      goal: readGoal(),
    };
    const learner = state.learner
      ? await api(`/api/learners/${encodeURIComponent(state.learner.id)}`, { method: 'PATCH', body })
      : await api('/api/learners', { method: 'POST', body });
    state.animateRoute = true;
    await showLearner(learner);
    await loadLearnerList(learner.id);
    $('#plan').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function fillProfileForm(learner) {
  const form = /** @type {HTMLFormElement} */ ($('#profile-form'));
  /** @type {HTMLInputElement} */ (form.elements.namedItem('name')).value = learner.name;
  /** @type {HTMLInputElement} */ (form.elements.namedItem('years')).value = String(learner.experienceYears);
  /** @type {HTMLInputElement} */ (form.elements.namedItem('minutes')).value = String(learner.minutesPerDay);
  $('#skills').replaceChildren();
  for (const s of learner.skills) addSkillRow(s.name, s.level);
  if (learner.goal.kind === 'role') {
    setGoalKind('role');
    /** @type {HTMLSelectElement} */ ($('#role-select')).value = learner.goal.roleId;
  } else {
    state.stackSkills = learner.goal.skills.map((s) => s.name);
    renderStackChips();
    setGoalKind(learner.goal.kind === 'project' ? 'text' : 'stack');
    if (learner.goal.kind === 'project') /** @type {HTMLTextAreaElement} */ ($('#goal-text')).value = learner.goal.description;
  }
  $('#save-profile').textContent = 'Update and replan';
}

// ---------- 2-4. Gaps, path, progress ----------

async function showLearner(learner, change) {
  const otherLearner = state.learner?.id !== learner.id;
  // Another learner, or a replanned path, makes cached study answers stale.
  if (otherLearner || change || learner.change) {
    state.studyCache.clear();
    state.studyGeneration += 1;
    if (state.learner?.id !== learner.id) state.openStudy = null;
  }
  state.learner = learner;
  if (state.openStudy && !learner.path.steps.some((s) => s.id === state.openStudy)) state.openStudy = null;
  for (const id of ['#plan', '#pace', '#gaps-card', '#agent-card', '#stats', '#progress-track']) $(id).classList.remove('hidden');
  // The slider starts at the saved pace; it only differs while the user is comparing.
  if (otherLearner || !state.paceTouched) {
    state.paceMinutes = learner.minutesPerDay;
    state.paceTouched = false;
  }
  $('#empty').classList.add('hidden');
  // Refill the form only for a new learner or a saved profile, so ticking a topic or a step
  // never wipes edits the user has not saved yet.
  if (otherLearner || learner.change) fillProfileForm(learner);
  const gaps = await api(`/api/learners/${encodeURIComponent(learner.id)}/gaps`);
  renderGaps(gaps);
  renderPath(learner);
  renderProgress(learner, change ?? learner.change);
  renderPace(otherLearner || Boolean(change ?? learner.change));
  drawRouteMap(true);
  renderDebateOptions(learner);
  if (otherLearner) {
    state.chat = [];
    state.chatGeneration += 1;
    $('#chat-log').replaceChildren();
  }
  renderChatSuggestions(learner);
  const base = `/api/learners/${encodeURIComponent(learner.id)}`;
  $('#export-md').setAttribute('href', `${base}/export.md`);
  // "Tomorrow" on the learner's own clock, not the server's.
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const start = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  $('#export-ics').setAttribute('href', `${base}/export.ics?start=${start}&time=19:00`);
}

function renderGaps(analysis) {
  $('#gaps').replaceChildren(
    ...analysis.gaps.map((gap, i) => {
      const remove = el('button', { title: `Remove ${gap.skill.name} from my goal`, 'aria-label': `Remove ${gap.skill.name}` }, icon('x'));
      remove.addEventListener('click', () => changeOverrides({ remove: gap.skill.name }));
      const meta = el('div', { class: 'gap-meta' });
      if (gap.reason !== 'goal') meta.append(el('span', { class: `badge ${gap.reason}` }, gap.reason === 'added' ? 'you added it' : gap.reason));
      if (gap.transfer) meta.append(el('span', { class: 'badge transfer' }, `${Math.round(gap.transfer.discount * 100)}% faster: you know ${gap.transfer.from.name}`));
      const levels = el('span', { class: 'levels', title: `Level ${gap.currentLevel} now, ${gap.targetLevel} needed` });
      for (let level = 1; level <= 5; level += 1) levels.append(el('i', { class: level <= gap.currentLevel ? 'have' : level <= gap.targetLevel ? 'need' : '' }));
      return el('li', { style: `animation-delay:${i * 30}ms` }, el('div', {}, el('div', { class: 'gap-name' }, gap.skill.name), meta), levels, remove);
    }),
  );
  $('#covered').textContent = analysis.alreadyCovered.length
    ? `Already covered: ${analysis.alreadyCovered.map((c) => `${c.skill.name} (level ${c.level})`).join(', ')}.`
    : '';
}

async function changeOverrides({ add, remove }) {
  const current = state.learner.overrides;
  const added = new Set(current.added.map((s) => s.name));
  const removed = new Set(current.removed.map((s) => s.name));
  if (add) {
    added.add(add);
    removed.delete(add);
  }
  if (remove) {
    removed.add(remove);
    added.delete(remove);
  }
  try {
    const learner = await api(`/api/learners/${encodeURIComponent(state.learner.id)}`, {
      method: 'PATCH',
      body: { overrides: { added: [...added], removed: [...removed] } },
    });
    await showLearner(learner);
  } catch (error) {
    alertError(error);
  }
}

const STATUS_LABEL = { in_progress: 'In progress', done: 'Done', skipped: 'Skipped' };

function renderPath(learner) {
  const { path, progress } = learner;
  // The list is rebuilt, so remember which control had focus and put it back afterwards.
  const active = /** @type {HTMLElement | null} */ (document.activeElement);
  const focusKey = active?.closest('.step') ? active.dataset.focus : undefined;
  const open = path.steps.filter((s) => s.status !== 'done' && s.status !== 'skipped').length;
  $('#path-summary').textContent = `${path.steps.length} steps, about ${path.totalHours} hours in total. ${open} still open.`;
  const route = $('#steps');
  route.classList.toggle('animate', state.animateRoute);
  state.animateRoute = false;
  route.replaceChildren(
    ...path.steps.map((step, i) => {
      const meta = el('div', { class: 'step-meta' }, `Level ${step.fromLevel} → ${step.toLevel}`);
      if (step.status !== 'todo') meta.append(el('span', { class: `status-chip ${step.status}` }, STATUS_LABEL[step.status]));
      if (step.reason === 'prerequisite') meta.append(el('span', { class: 'badge prerequisite' }, 'prerequisite'));
      if (step.reason === 'added') meta.append(el('span', { class: 'badge added' }, 'you added it'));
      if (step.transferFrom) meta.append(el('span', { class: 'badge transfer' }, `builds on ${step.transferFrom}`));
      const ticked = step.topicsDone?.length ?? 0;
      if (ticked > 0) meta.append(el('span', { class: 'badge' }, `${ticked} topic${ticked === 1 ? '' : 's'} studied`));

      const actions = el('div', { class: 'step-actions' });
      /** @type {[string, string, keyof typeof ICONS, string][]} */
      const buttons =
        step.status === 'done' || step.status === 'skipped'
          ? [['todo', 'Undo', 'undo', '']]
          : [
              step.status === 'in_progress' ? ['todo', 'Pause', 'pause', ''] : ['in_progress', 'Start', 'play', 'go'],
              ['done', 'Done', 'check', 'ok'],
              ['skipped', 'Skip', 'skip', ''],
            ];
      for (const [status, label, iconName, cls] of buttons) {
        const button = el('button', { class: cls, 'aria-label': `${label} ${step.skillName}`, 'data-focus': `${step.id}:${status}` }, icon(iconName), label);
        button.addEventListener('click', () => setStatus(step.id, status));
        actions.append(button);
      }
      const studyOpen = state.openStudy === step.id;
      const studyButton = el('button', { class: 'study-toggle', 'aria-expanded': String(studyOpen), 'aria-controls': `study-${step.id}`, 'data-focus': `${step.id}:study` }, icon('book'), studyOpen ? 'Hide topics' : 'What to study');
      studyButton.addEventListener('click', () => toggleStudy(step.id));
      actions.append(studyButton);

      const card = el(
        'div',
        { class: 'step-card' },
        el('div', { class: 'step-top' }, el('div', {}, el('div', { class: 'step-name' }, step.skillName), meta), el('div', { class: 'step-hours' }, String(step.estimatedHours), el('small', {}, ' h'))),
        actions,
        el('div', { class: `study-wrap${studyOpen && !state.studyJustOpened ? ' open' : ''}` }, el('div', { class: 'study', id: `study-${step.id}` }, studyOpen ? studySkeleton() : '')),
      );
      const isNext = progress.next?.id === step.id;
      const cls = ['step', step.status, isNext ? 'next' : '', state.justDone === step.id ? 'just-done' : ''].filter(Boolean).join(' ');
      return el('li', { class: cls, style: `--i:${i}` }, el('span', { class: 'node', 'aria-hidden': 'true' }), card);
    }),
  );
  if (state.justDone && path.steps.find((s) => s.id === state.justDone)?.status === 'done') {
    const node = route.querySelector('.step.just-done .node');
    if (node) celebrate(node.getBoundingClientRect());
  }
  state.justDone = null;
  if (state.openStudy) void loadStudy(state.openStudy, false);
  if (focusKey) /** @type {HTMLElement | null} */ (document.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`))?.focus();
}

function studySkeleton() {
  return el('div', { class: 'study-inner' }, el('div', { class: 'skeleton' }), el('div', { class: 'skeleton' }), el('div', { class: 'skeleton' }));
}

function renderProgress(learner, change) {
  const p = learner.progress;
  const goal = learner.goal.kind === 'role' ? learner.goal.title : learner.goal.skills.map((s) => s.name).slice(0, 3).join(', ');
  $('#hero-title').textContent = `${learner.name}'s route to ${goal}`;
  $('#hero-sub').textContent = `${p.totalSteps} steps from what you know today, at ${learner.minutesPerDay} minutes a day.`;
  countTo($('#stat-percent'), p.percent);
  countTo($('#stat-hours'), Math.round(p.hoursRemaining));
  countTo($('#stat-days'), p.etaDays);
  $('#progress-bar').style.width = `${p.percent}%`;
  $('#next-step').replaceChildren(
    p.next
      ? el('span', {}, p.next.status === 'in_progress' ? 'You are on ' : 'Next stop: ', el('strong', {}, p.next.skillName), `, about ${p.next.estimatedHours} hours.`)
      : el('strong', {}, 'Route complete. Time to pick a new summit.'),
  );
  const box = $('#replan');
  if (change && (change.added.length || change.removed.length)) {
    box.classList.remove('hidden');
    box.textContent = `Route updated. Added: ${change.added.join(', ') || 'none'}. Dropped: ${change.removed.join(', ') || 'none'}. Finished steps were kept.`;
  } else {
    box.classList.add('hidden');
  }
}

/** Animates a number from what it shows now to its new value. */
const counters = new WeakMap();
function countTo(/** @type {HTMLElement} */ node, /** @type {number} */ target) {
  const run = (counters.get(node) ?? 0) + 1;
  counters.set(node, run);
  const from = Number(node.textContent) || 0;
  if (from === target || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    node.textContent = String(target);
    return;
  }
  const start = performance.now();
  const tick = (/** @type {number} */ now) => {
    if (counters.get(node) !== run) return; // a newer count took over
    const t = Math.min(1, (now - start) / 700);
    node.textContent = String(Math.round(from + (target - from) * (1 - (1 - t) ** 3)));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------- Route map: the hero picture ----------

/** Example route shown before a learner exists, labelled as an example on the map. */
const SAMPLE_ROUTE = ['JavaScript', 'TypeScript', 'Node.js', 'SQL', 'PostgreSQL', 'Docker', 'REST API'].map((skillName, i) => ({
  id: `sample-${i}`,
  skillName,
  status: i < 2 ? 'done' : i === 2 ? 'in_progress' : 'todo',
}));

let lastMapKey = '';
let lastMapSize = '';

function drawRouteMap(/** @type {boolean} */ animate) {
  const box = $('#route-map');
  const W = box.clientWidth;
  const H = box.clientHeight;
  if (W < 50 || H < 50) return;
  // A resize redraw that changes nothing visible would cut the entrance animation short.
  const size = `${W}x${H}`;
  if (!animate && size === lastMapSize) return;
  lastMapSize = size;
  const learner = state.learner;
  const steps = learner ? learner.path.steps : SAMPLE_ROUTE;
  const nextId = learner ? learner.progress.next?.id : 'sample-2';
  const key = steps.map((s) => `${s.id}:${s.status}`).join('|');
  const draw = animate && key !== lastMapKey && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  lastMapKey = key;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  // Contour lines: the topographic texture of the map, seeded so they never jump.
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let ring = 0; ring < 7; ring += 1) {
    const r = 40 + ring * 46;
    const pts = Array.from({ length: 10 }, (_, k) => {
      const a = (k / 10) * Math.PI * 2;
      const rr = r * (0.85 + rand() * 0.3);
      return [W * 0.72 + Math.cos(a) * rr * 1.5, H * 0.3 + Math.sin(a) * rr];
    });
    root.append(svg('path', { class: 'contour', d: smoothClosed(pts) }));
  }

  const n = steps.length;
  const padX = Math.min(70, W * 0.08);
  const usable = W - padX * 2;
  const points = steps.map((_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    return [padX + usable * t, H * 0.8 - H * 0.6 * t + Math.sin(t * Math.PI * 2.2) * H * 0.1];
  });
  const start = [Math.max(14, padX * 0.35), H * 0.93];
  const all = [start, ...points];
  root.append(svg('path', { class: 'trail-base', d: smoothOpen(all) }));

  // The walked part runs up to the last station that is started or finished.
  let walked = 0;
  steps.forEach((s, i) => {
    if (s.status !== 'todo') walked = i + 1;
  });
  if (walked > 0) {
    const path = svg('path', { class: `trail-walked${draw ? ' trail-draw' : ''}`, d: smoothOpen(all.slice(0, walked + 1)) });
    root.append(path);
  }

  // Labels alternate sides of the trail; any that would still collide are dropped below.
  const below = (i, current) => current || i % 2 === 1;
  const r = n > 14 ? 6 : 8;
  steps.forEach((s, i) => {
    const [x, y] = points[i];
    const current = s.id === nextId;
    const g = svg('g', { class: `station ${s.status}${current ? ' current' : ''}`, style: draw ? `animation-delay:${200 + i * 70}ms` : 'animation:none' });
    if (current) g.append(svg('circle', { class: 'halo', cx: x, cy: y, r }));
    g.append(svg('circle', { class: 'dot', cx: x, cy: y, r }));
    const anchor = i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle';
    const label = svg('text', { x, y: below(i, current) ? y + r + 20 : y - r - 10, 'text-anchor': anchor, class: s.status === 'done' ? 'label-muted' : '' });
    label.textContent = s.skillName;
    g.append(label);
    root.append(g);
  });
  root.append(svg('circle', { class: 'summit', cx: start[0], cy: start[1], r: 4 }));
  const startLabel = svg('text', { x: start[0] - 4, y: start[1] + 18, class: 'label-muted' });
  startLabel.textContent = learner ? 'you today' : 'example route';
  root.append(startLabel);
  box.replaceChildren(root);
  // Measure the walked trail once it is in the document, so every engine returns its length.
  const walkedPath = /** @type {SVGPathElement | null} */ (root.querySelector('.trail-walked'));
  walkedPath?.setAttribute('style', `--len:${Math.ceil(walkedPath.getTotalLength())}`);
  hideOverlappingLabels(root);
}

/** Drops labels that would hit a dot or another label, keeping the current station's and the summit's first. */
function hideOverlappingLabels(/** @type {SVGSVGElement} */ root) {
  const labels = [...root.querySelectorAll('text')];
  const rank = new Map(labels.map((t, i) => [t, t.closest('.current') ? 0 : i >= labels.length - 2 ? 1 : 2]));
  const priority = (t) => rank.get(t) ?? 2;
  // Station dots are obstacles too, so no label runs across one.
  /** @type {DOMRect[]} */
  const placed = [...root.querySelectorAll('circle.dot')].map((c) => /** @type {SVGCircleElement} */ (c).getBBox());
  for (const label of [...labels].sort((a, b) => priority(a) - priority(b))) {
    const r = /** @type {SVGTextElement} */ (label).getBBox();
    const hit = placed.some((p) => r.x < p.x + p.width + 6 && p.x < r.x + r.width + 6 && r.y < p.y + p.height && p.y < r.y + r.height);
    if (hit) label.remove();
    else placed.push(r);
  }
}

function smoothOpen(pts) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i += 1) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return d;
}

function smoothClosed(pts) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${mid(pts[pts.length - 1], pts[0]).join(',')}`;
  pts.forEach((p, i) => {
    const m = mid(p, pts[(i + 1) % pts.length]);
    d += ` Q${p[0]},${p[1]} ${m[0]},${m[1]}`;
  });
  return `${d}Z`;
}

// ---------- What to study (agent + curated guide) ----------

function toggleStudy(stepId) {
  const wrap = document.getElementById(`study-${stepId}`)?.parentElement;
  if (state.openStudy === stepId) {
    // Let the panel fold away before the list is redrawn.
    state.openStudy = null;
    wrap?.classList.remove('open');
    setTimeout(() => renderPath(state.learner), 400);
    return;
  }
  state.openStudy = stepId;
  state.studyJustOpened = true;
  renderPath(state.learner);
  state.studyJustOpened = false;
  // Open on the next frame so the unfold transition plays.
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`study-${stepId}`)?.parentElement?.classList.add('open')));
}

/** Fills the open study panel. Uses the cached answer unless `refresh` asks the agent again. */
async function loadStudy(stepId, refresh) {
  const generation = state.studyGeneration;
  const learnerId = state.learner.id;
  const cached = refresh ? undefined : state.studyCache.get(stepId);
  if (cached) return renderStudy(stepId, cached);
  const key = `${generation}:${stepId}`;
  if (state.studyLoading.has(key)) return; // already asking; that answer will render
  state.studyLoading.add(key);
  try {
    const study = await api(`/api/learners/${encodeURIComponent(learnerId)}/steps/${encodeURIComponent(stepId)}/study`, { method: 'POST', agent: true });
    // A learner switch or replan while we waited makes this answer stale: drop it.
    if (generation !== state.studyGeneration || learnerId !== state.learner?.id) return;
    state.studyCache.set(stepId, study);
    renderStudy(stepId, study);
  } catch (error) {
    alertError(error);
    const box = document.getElementById(`study-${stepId}`);
    if (box && learnerId === state.learner?.id) {
      const retry = el('button', { class: 'btn ghost small' }, icon('refresh'), 'Try again');
      retry.addEventListener('click', () => {
        box.replaceChildren(studySkeleton());
        void loadStudy(stepId, true);
      });
      box.replaceChildren(el('div', { class: 'study-inner' }, el('p', { class: 'muted' }, 'Could not load what to study.'), retry));
    }
  } finally {
    state.studyLoading.delete(key);
  }
}

function renderStudy(stepId, { value, meta }) {
  const box = document.getElementById(`study-${stepId}`);
  if (!box) return;
  const refocus = state.refocus;
  state.refocus = null;
  const step = state.learner.path.steps.find((s) => s.id === stepId);
  const done = new Set(step?.topicsDone ?? []);
  const { plan } = value;
  const list = el(
    'ul',
    { class: 'topics' },
    ...plan.topics.map((topic, i) => {
      const checkbox = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox', class: 'topic-check', 'data-focus': `${stepId}:topic:${topic.title}` }));
      checkbox.checked = done.has(topic.title);
      checkbox.addEventListener('change', () => tickTopic(stepId, topic.title, checkbox.checked));
      return el(
        'li',
        { style: `--i:${i}` },
        el('label', {}, checkbox, el('span', {}, topic.title), el('span', { class: 'badge lvl' }, `level ${topic.level}`)),
        ...(topic.tip ? [el('div', { class: 'tip' }, topic.tip)] : []),
      );
    }),
  );
  const again = el('button', { class: 'btn ghost small' }, icon('refresh'), 'Ask Claude again');
  again.addEventListener('click', () => {
    box.replaceChildren(studySkeleton());
    void loadStudy(stepId, true);
  });
  const doneCount = plan.topics.filter((t) => done.has(t.title)).length;
  box.replaceChildren(
    el(
      'div',
      { class: 'study-inner' },
      sourceBanner(meta),
      ...(value.intro ? [el('p', {}, value.intro)] : []),
      el('h4', {}, `Topics for level ${plan.fromLevel} → ${plan.toLevel}: ${doneCount} of ${plan.topics.length} done`),
      list,
      el('h4', {}, 'Prove it'),
      el('div', { class: 'project' }, icon('tool'), el('span', {}, plan.project)),
      el(
        'div',
        { class: 'study-actions' },
        ...(plan.docsUrl ? [el('a', { href: plan.docsUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Official docs ', icon('link'))] : []),
        again,
        quizButton(stepId),
      ),
      ...(state.quiz?.stepId === stepId && state.quiz.learnerId === state.learner.id ? [renderQuiz(stepId)] : []),
    ),
  );
  if (refocus) /** @type {HTMLElement | null} */ (box.querySelector(`[data-focus="${CSS.escape(refocus)}"]`))?.focus();
}

// ---------- Pace: when you'll finish, and what if you studied more ----------

const DAY_MS = 86_400_000;

/** Open steps along the path, with the day each one is finished at a daily budget. */
function paceModel(steps, /** @type {number} */ rawMinutes) {
  const minutes = Math.max(1, rawMinutes);
  const open = steps.filter((/** @type {any} */ s) => s.status !== 'done' && s.status !== 'skipped');
  const total = open.reduce((/** @type {number} */ sum, /** @type {any} */ s) => sum + s.estimatedHours, 0);
  let acc = 0;
  const milestones = open.map((/** @type {any} */ step) => {
    acc += step.estimatedHours;
    return { step, hoursLeft: total - acc, day: (acc * 60) / minutes };
  });
  return { minutes, total, days: (total * 60) / minutes, milestones };
}

/** The calendar date `day` days from today (calendar days, so daylight saving never skips one). */
const fmtDate = (/** @type {number} */ day, /** @type {Intl.DateTimeFormatOptions} */ opts = { day: 'numeric', month: 'short', year: 'numeric' }) => {
  const date = new Date();
  date.setDate(date.getDate() + Math.ceil(day));
  return date.toLocaleDateString(undefined, opts);
};
const plural = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A round step for about `count` ticks: 1, 2, 5 times a power of ten. */
function niceStep(/** @type {number} */ span, count = 4) {
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  return ([1, 2, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
}

function renderPace(/** @type {boolean} */ animate = false, chartOnly = false) {
  const learner = state.learner;
  if (!learner) return;
  const minutesNow = learner.minutesPerDay;
  const minutesIf = state.paceMinutes ?? minutesNow;
  const now = paceModel(learner.path.steps, minutesNow);
  const whatIf = minutesIf === minutesNow ? null : paceModel(learner.path.steps, minutesIf);
  if (chartOnly) return drawPaceChart(now, whatIf, false);

  const slider = /** @type {HTMLInputElement} */ ($('#pace-minutes'));
  // The slider covers every pace the API accepts, so it can always return to "now".
  slider.min = '5';
  slider.max = String(Math.max(240, minutesNow));
  slider.step = minutesNow % 5 === 0 ? '5' : '1';
  if (Number(slider.value) !== minutesIf) slider.value = String(minutesIf);
  slider.setAttribute('aria-valuetext', `${minutesIf} minutes a day`);
  $('#pace-minutes-out').textContent = `${minutesIf} min a day`;
  const summary = $('#pace-summary');
  if (now.total === 0) {
    summary.replaceChildren('Every step is finished. Time to pick a new goal.');
  } else {
    summary.replaceChildren(`At ${minutesNow} minutes a day you finish on `, el('b', {}, fmtDate(now.days)), `, in ${plural(Math.ceil(now.days), 'day')}.`);
  }
  const delta = $('#pace-delta');
  if (whatIf && now.total > 0) {
    const diff = Math.ceil(now.days) - Math.ceil(whatIf.days);
    delta.replaceChildren('Finish on ', el('b', {}, fmtDate(whatIf.days)), diff > 0 ? `, ${plural(diff, 'day')} sooner` : diff < 0 ? `, ${plural(-diff, 'day')} later` : ', same day');
  } else delta.replaceChildren(now.total > 0 ? 'Move the slider to compare.' : '');
  $('#pace-save').classList.toggle('hidden', !whatIf);
  $('#pace-th-if').classList.toggle('hidden', !whatIf);

  $('#pace-legend').replaceChildren(
    ...(whatIf
      ? [
          el('span', {}, el('i', { style: 'background: var(--series-now)' }), `Now, ${minutesNow} min a day`),
          el('span', {}, el('i', { style: 'background: var(--series-if)' }), `What if, ${minutesIf} min a day`),
        ]
      : []),
  );
  $('#pace-table').replaceChildren(
    ...now.milestones.map((m, i) =>
      el('tr', {}, el('td', {}, m.step.skillName), el('td', {}, String(m.step.estimatedHours)), el('td', {}, fmtDate(m.day)), ...(whatIf ? [el('td', {}, fmtDate(whatIf.milestones[i]?.day ?? 0))] : [])),
    ),
  );
  drawPaceChart(now, whatIf, animate);
}

function drawPaceChart(now, whatIf, /** @type {boolean} */ animate) {
  const box = $('#pace-chart');
  box.classList.remove('hovering');
  const width = box.clientWidth;
  const height = box.clientHeight;
  if (width === 0 || now.total === 0) {
    box.tabIndex = -1;
    box.onfocus = box.onblur = box.onkeydown = null;
    return box.replaceChildren();
  }
  const pad = { top: 26, right: 16, bottom: 26, left: 40 };
  const maxDays = Math.max(now.days, whatIf?.days ?? 0, 1);
  const x = (/** @type {number} */ day) => pad.left + (day / maxDays) * (width - pad.left - pad.right);
  const y = (/** @type {number} */ hours) => pad.top + (1 - hours / now.total) * (height - pad.top - pad.bottom);
  const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `Hours left by date. ${$('#pace-summary').textContent}` });

  const yStep = niceStep(now.total);
  for (let h = 0; h <= now.total + 1e-9; h += yStep) {
    root.append(svg('line', { class: 'gridline', x1: pad.left, x2: width - pad.right, y1: Math.round(y(h)) + 0.5, y2: Math.round(y(h)) + 0.5 }));
    const label = svg('text', { class: 'tick', x: pad.left - 8, y: y(h) + 4, 'text-anchor': 'end' });
    label.textContent = h === 0 ? '0 h' : String(h);
    root.append(label);
  }
  const ticks = width < 480 ? 3 : 5;
  const long = maxDays > 300;
  for (let i = 0; i <= ticks; i++) {
    const day = (maxDays * i) / ticks;
    const label = svg('text', { class: 'tick', x: x(day), y: height - 6, 'text-anchor': i === 0 ? 'start' : i === ticks ? 'end' : 'middle' });
    label.textContent = i === 0 ? 'Today' : fmtDate(day, long ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });
    root.append(label);
  }

  const line = (/** @type {any} */ model) => `M${x(0)},${y(model.total)} L${x(model.days)},${y(0)}`;
  root.append(svg('path', { class: 'wash', d: `M${x(0)},${y(now.total)} L${x(now.days)},${y(0)} L${x(0)},${y(0)} Z` }));
  const nowPath = svg('path', { class: `series now${animate ? ' draw' : ''}`, d: line(now) });
  root.append(nowPath);
  if (whatIf) root.append(svg('path', { class: 'series if', d: line(whatIf) }));
  for (const m of now.milestones) {
    const dot = svg('circle', { class: 'milestone', cx: x(m.day), cy: y(m.hoursLeft), r: 4 });
    const title = svg('title');
    title.textContent = `${m.step.skillName} done by ${fmtDate(m.day)}`;
    dot.append(title);
    root.append(dot);
  }

  // Finish labels at the line ends, only when they do not collide.
  const ends = [{ model: now, cls: '' }, ...(whatIf ? [{ model: whatIf, cls: '' }] : [])];
  const apart = !whatIf || Math.abs(x(now.days) - x(whatIf.days)) > 120;
  for (const [i, { model }] of ends.entries()) {
    if (!apart && i === 0) continue;
    const ex = x(model.days);
    const anchor = ex > width - 90 ? 'end' : 'middle';
    const label = svg('text', { class: 'end-label', x: ex, y: y(0) - 12, 'text-anchor': anchor });
    label.textContent = fmtDate(model.days, { month: 'short', day: 'numeric', year: 'numeric' });
    root.append(label);
  }

  // Hover layer: a crosshair that snaps to whole days, and one tooltip for every series.
  const cross = svg('line', { class: 'crosshair', y1: pad.top, y2: height - pad.bottom });
  const dotNow = svg('circle', { class: 'hover-dot now', r: 5 });
  const dotIf = svg('circle', { class: 'hover-dot if', r: 5 });
  root.append(cross, dotNow, ...(whatIf ? [dotIf] : []));
  const tip = el('div', { class: 'chart-tip', role: 'presentation' });
  const hoursAt = (/** @type {any} */ model, /** @type {number} */ day) => Math.max(0, model.total - (day * model.minutes) / 60);
  const show = (/** @type {number} */ day) => {
    const d = Math.max(0, Math.min(Math.round(maxDays), Math.round(day)));
    const cx = x(d);
    cross.setAttribute('x1', String(cx));
    cross.setAttribute('x2', String(cx));
    dotNow.setAttribute('cx', String(cx));
    dotNow.setAttribute('cy', String(y(hoursAt(now, d))));
    if (whatIf) {
      dotIf.setAttribute('cx', String(cx));
      dotIf.setAttribute('cy', String(y(hoursAt(whatIf, d))));
    }
    const studying = now.milestones.find((/** @type {any} */ m) => m.day >= d)?.step.skillName;
    const row = (/** @type {string} */ color, /** @type {any} */ model, /** @type {string} */ name) =>
      el('div', { class: 'tip-row' }, el('i', { style: `background: ${color}` }), el('b', {}, `${Math.round(hoursAt(model, d))} h left`), el('span', {}, name));
    tip.replaceChildren(
      el('div', { class: 'tip-date' }, d === 0 ? 'Today' : fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })),
      row('var(--series-now)', now, whatIf ? 'now' : ''),
      ...(whatIf ? [row('var(--series-if)', whatIf, 'what if')] : []),
      ...(studying && hoursAt(now, d) > 0 ? [el('div', { class: 'tip-step' }, `Studying ${studying}`)] : []),
    );
    const left = Math.min(width - 190, Math.max(0, cx + 12));
    tip.style.transform = `translate(${left}px, ${pad.top}px)`;
    box.classList.add('hovering');
    return tip.textContent ?? '';
  };
  const dayAt = (/** @type {number} */ px) => ((px - pad.left) / (width - pad.left - pad.right)) * maxDays;
  root.addEventListener('pointermove', (event) => show(dayAt(event.clientX - root.getBoundingClientRect().left)));
  root.addEventListener('pointerleave', () => box.classList.remove('hovering'));
  // Keyboard: focus the chart, then arrows move a week (shift: a month), Home and End jump.
  // A hidden live region reads out what the tooltip shows.
  let focusDay = 0;
  const say = (/** @type {string} */ text) => {
    $('#pace-announce').textContent = text;
  };
  box.tabIndex = 0;
  box.onfocus = () => say(show(focusDay));
  box.onblur = () => box.classList.remove('hovering');
  box.onkeydown = (event) => {
    const stepDays = event.shiftKey ? 30 : 7;
    if (event.key === 'ArrowRight') focusDay = Math.min(maxDays, focusDay + stepDays);
    else if (event.key === 'ArrowLeft') focusDay = Math.max(0, focusDay - stepDays);
    else if (event.key === 'Home') focusDay = 0;
    else if (event.key === 'End') focusDay = maxDays;
    else return;
    event.preventDefault();
    say(show(focusDay));
  };
  box.replaceChildren(root, tip);
  if (animate) {
    const len = nowPath.getTotalLength();
    nowPath.style.setProperty('--len', String(Math.ceil(len)));
  }
}

async function savePace() {
  const minutesPerDay = state.paceMinutes;
  if (!state.learner || minutesPerDay === null) return;
  await busy(/** @type {HTMLButtonElement} */ ($('#pace-save')), async () => {
    const learner = await api(`/api/learners/${encodeURIComponent(state.learner.id)}`, { method: 'PATCH', body: { minutesPerDay } });
    /** @type {HTMLInputElement} */ (/** @type {HTMLFormElement} */ ($('#profile-form')).elements.namedItem('minutes')).value = String(minutesPerDay);
    state.paceTouched = false;
    toast(`Saved: ${minutesPerDay} minutes a day.`);
    await showLearner(learner);
  });
}

// ---------- Celebration ----------

/** A short confetti burst from a point; skipped when the user prefers reduced motion. */
function celebrate(/** @type {DOMRect} */ from) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = /** @type {HTMLCanvasElement} */ (el('canvas', { class: 'confetti', 'aria-hidden': 'true' }));
  const ratio = devicePixelRatio || 1;
  canvas.width = innerWidth * ratio;
  canvas.height = innerHeight * ratio;
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas.remove();
  ctx.scale(ratio, ratio);
  const colors = ['#ff6a2b', '#1f8f5c', '#2f5bea', '#f0b44c'];
  const ox = from.left + from.width / 2;
  const oy = from.top + from.height / 2;
  const bits = Array.from({ length: 90 }, (_, i) => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 3 + Math.random() * 6;
    return { x: ox, y: oy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 4, size: 4 + Math.random() * 5, spin: Math.random() * 6, color: colors[i % colors.length] ?? '#ff6a2b' };
  });
  const started = performance.now();
  let last = started;
  const frame = (/** @type {number} */ t) => {
    const age = (t - started) / 1000;
    // Physics per elapsed time (in 60 Hz frames), so 120 Hz screens are not twice as fast.
    const k = Math.min(3, (t - last) / (1000 / 60));
    last = t;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalAlpha = Math.max(0, 1 - age / 1.3);
    for (const b of bits) {
      b.vy += 0.25 * k;
      b.vx *= 0.98 ** k;
      b.x += b.vx * k;
      b.y += b.vy * k;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.spin * age);
      ctx.fillStyle = b.color;
      ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
      ctx.restore();
    }
    if (age < 1.3) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

// ---------- Quiz: verify a step ----------

function quizButton(/** @type {string} */ stepId) {
  const button = /** @type {HTMLButtonElement} */ (el('button', { class: 'btn agent small', 'data-focus': `${stepId}:quiz` }, icon('check'), state.quiz?.stepId === stepId ? 'New quiz' : 'Verify with a quiz'));
  button.addEventListener('click', () =>
    busy(button, async () => {
      const learnerId = state.learner.id;
      const { value, meta } = await api(`/api/learners/${encodeURIComponent(learnerId)}/steps/${encodeURIComponent(stepId)}/quiz`, { method: 'POST', agent: true });
      if (state.learner?.id !== learnerId) return;
      state.quiz = { stepId, learnerId, sheet: value, meta, picks: [], submitted: null, result: null };
      redrawStudy(stepId, `${stepId}:q0:0`);
    }),
  );
  return button;
}

function redrawStudy(/** @type {string} */ stepId, /** @type {string | null} */ focus = null) {
  const cached = state.studyCache.get(stepId);
  if (!cached) return;
  state.refocus = focus;
  renderStudy(stepId, cached);
}

function renderQuiz(/** @type {string} */ stepId) {
  const quiz = /** @type {NonNullable<typeof state.quiz>} */ (state.quiz);
  const { sheet, result } = quiz;
  const locked = quiz.submitted !== null;
  const graded = quiz.submitted ?? quiz.picks;
  const questions = sheet.questions.map((/** @type {any} */ q, /** @type {number} */ qi) => {
    const outcome = result?.results[qi];
    const options = q.options.map((/** @type {string} */ option, /** @type {number} */ oi) => {
      const radio = /** @type {HTMLInputElement} */ (el('input', { type: 'radio', name: `quiz-${qi}`, value: String(oi), 'data-focus': `${stepId}:q${qi}:${oi}` }));
      radio.checked = graded[qi] === oi;
      radio.disabled = locked;
      radio.addEventListener('change', () => {
        quiz.picks[qi] = oi;
        submit.disabled = sheet.questions.some((/** @type {any} */ _q, /** @type {number} */ i) => quiz.picks[i] === undefined);
      });
      const mark = outcome ? (oi === outcome.answer ? 'right' : graded[qi] === oi ? 'wrong' : '') : '';
      const note = mark === 'right' ? ' (right answer)' : mark === 'wrong' ? ' (your answer)' : '';
      return el('label', { class: `quiz-option ${mark}` }, radio, el('span', {}, option, ...(mark ? [icon(mark === 'right' ? 'check' : 'x'), el('span', { class: 'sr-only' }, note)] : [])));
    });
    return el(
      'fieldset',
      { class: 'quiz-q', style: `--i:${qi}` },
      el('legend', {}, `${qi + 1}. ${q.question}`),
      ...options,
      ...(outcome ? [el('p', { class: `quiz-explain ${outcome.correct ? 'right' : 'wrong'}` }, outcome.correct ? 'Right. ' : 'Not quite. ', outcome.explain)] : []),
    );
  });
  const submit = /** @type {HTMLButtonElement} */ (el('button', { class: 'btn primary small', type: 'submit', 'data-focus': `${stepId}:quiz-submit` }, 'Check my answers'));
  submit.disabled = result !== null || sheet.questions.some((/** @type {any} */ _q, /** @type {number} */ i) => quiz.picks[i] === undefined);
  const form = el(
    'form',
    { class: 'quiz', 'aria-label': `Quiz on ${sheet.skillName}` },
    el('h4', {}, `Quiz: ${sheet.skillName}`),
    sourceBanner(quiz.meta),
    ...questions,
    result ? quizSummary(result) : submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void busy(submit, () => answerQuiz(stepId));
  });
  return form;
}

/** Result line; focusable so the redraw can move focus (and screen readers) to it. */
function quizSummary(/** @type {any} */ result) {
  const score = `${result.score} of ${result.total} right.`;
  if (result.passed) {
    const after = result.verified
      ? 'Step verified and marked done.'
      : result.source === 'fallback'
        ? 'This built-in quiz only checks the topic names, so it does not verify the step. Mark it done yourself when you are ready.'
        : 'Passed.';
    return el('div', { class: 'quiz-summary passed', tabindex: '-1', 'data-focus': 'quiz-summary' }, icon('check'), el('span', {}, `${score} ${after}`));
  }
  return el('div', { class: 'quiz-summary failed', tabindex: '-1', 'data-focus': 'quiz-summary' }, icon('book'), el('span', {}, `${score} Review: ${result.review.join(', ')}. Then try a new quiz.`));
}

async function answerQuiz(/** @type {string} */ stepId) {
  const quiz = state.quiz;
  if (!quiz || quiz.stepId !== stepId) return;
  // Grade exactly what was submitted, and lock the choices while the server answers.
  quiz.submitted = [...quiz.picks];
  for (const radio of document.querySelectorAll(`#study-${CSS.escape(stepId)} .quiz input`)) /** @type {HTMLInputElement} */ (radio).disabled = true;
  try {
    const result = await api(`/api/learners/${encodeURIComponent(quiz.learnerId)}/quizzes/${encodeURIComponent(quiz.sheet.quizId)}`, { method: 'POST', body: { answers: quiz.submitted } });
    if (state.quiz !== quiz) return;
    quiz.result = result;
    if (result.verified) {
      toast(`${quiz.sheet.skillName} verified by quiz: step done.`);
      state.justDone = stepId;
      await showLearner(result.learner).catch(alertError);
    }
  } catch (error) {
    quiz.submitted = null;
    throw error;
  } finally {
    if (state.quiz === quiz) redrawStudy(stepId, quiz.result ? 'quiz-summary' : `${stepId}:quiz-submit`);
  }
}

/** Ticks run one at a time: checkboxes are disabled until the server has answered. */
async function tickTopic(stepId, topic, done) {
  state.refocus = `${stepId}:topic:${topic}`;
  for (const c of document.querySelectorAll('.topic-check')) /** @type {HTMLInputElement} */ (c).disabled = true;
  try {
    const learner = await api(`/api/learners/${encodeURIComponent(state.learner.id)}/steps/${encodeURIComponent(stepId)}/topics`, { method: 'PUT', body: { topic, done } });
    await showLearner(learner);
  } catch (error) {
    alertError(error);
    void loadStudy(stepId, false); // redraw the panel from the last known state
  }
}

async function setStatus(stepId, status) {
  if (status === 'done') state.justDone = stepId;
  try {
    const learner = await api(`/api/learners/${encodeURIComponent(state.learner.id)}/steps/${encodeURIComponent(stepId)}`, { method: 'PUT', body: { status } });
    await showLearner(learner);
  } catch (error) {
    state.justDone = null;
    alertError(error);
  }
}

// ---------- 5. Agent ----------

async function extractGoal() {
  const text = /** @type {HTMLTextAreaElement} */ ($('#goal-text')).value.trim();
  if (text.length < 10) return alertError(new Error('Paste at least a sentence or two'));
  await busy(/** @type {HTMLButtonElement} */ ($('#extract')), async () => {
    const { value, meta } = await api('/api/agent/goal-from-text', { method: 'POST', body: { text }, agent: true });
    state.stackSkills = value.skills.map((s) => s.name);
    renderStackChips();
    $('#extract-result').replaceChildren(
      sourceBanner(meta),
      el('p', { class: 'muted small' }, value.summary),
      el('ul', { class: 'small' }, ...value.skills.map((s) => el('li', {}, el('strong', {}, s.name), ` level ${s.level}: ${s.why}`))),
    );
  });
}

async function coach() {
  await busy(/** @type {HTMLButtonElement} */ ($('#coach')), async () => {
    const { value, meta } = await api(`/api/learners/${encodeURIComponent(state.learner.id)}/coach`, { method: 'POST', agent: true });
    const names = new Map(state.learner.path.steps.map((s) => [s.id, s.skillName]));
    $('#coach-result').replaceChildren(
      sourceBanner(meta),
      el('p', { class: 'overview' }, value.overview),
      ...(value.orderConcerns.length ? [el('p', { class: 'muted small' }, `Order notes: ${value.orderConcerns.join(' ')}`)] : []),
      el(
        'div',
        { class: 'advice' },
        ...value.steps.map((a, i) =>
          el(
            'article',
            { style: `--i:${i}` },
            el('h4', {}, names.get(a.stepId) ?? a.stepId, ...(a.canSkip ? [el('span', { class: 'badge transfer' }, 'maybe skip')] : [])),
            el('dl', {}, el('dt', {}, 'Why'), el('dd', {}, a.why), el('dt', {}, 'Use what you know'), el('dd', {}, a.useWhatYouKnow), el('dt', {}, 'Practice'), el('dd', {}, a.practiceTask)),
          ),
        ),
      ),
    );
  });
}

// ---------- Coach chat with guarded tools ----------

const CHAT_HISTORY = 10;

function renderChatSuggestions(learner) {
  const open = learner.path.steps.filter((s) => s.status === 'todo' || s.status === 'in_progress');
  const [first, second] = open;
  const ideas = [
    ...(first ? [`I finished ${first.skillName}`, `What should I study for ${first.skillName}?`] : []),
    ...(first && second ? [`I want ${second.skillName} before ${first.skillName}`] : []),
    'I only have 30 minutes a day',
  ];
  $('#chat-suggest').replaceChildren(...ideas.map((text) => el('button', { type: 'button', 'data-say': text }, text)));
}

function toolLabel(action) {
  switch (action.tool) {
    case 'set_status':
      return `set_status(${action.status})`;
    case 'move_before':
      return 'move_before';
    case 'set_minutes':
      return `set_minutes(${action.minutesPerDay})`;
    default:
      return action.tool;
  }
}

function setChatBusy(/** @type {boolean} */ value) {
  state.chatBusy = value;
  for (const button of document.querySelectorAll('#chat-form button, #chat-suggest button')) /** @type {HTMLButtonElement} */ (button).disabled = value;
}

/** @returns {Promise<boolean>} whether the message was sent and answered */
async function sendChat(/** @type {string} */ text) {
  const message = text.trim();
  if (!message || !state.learner || state.chatBusy) return false;
  const log = $('#chat-log');
  log.append(el('li', { class: 'bubble learner' }, el('p', {}, message)));
  const pending = el('li', { class: 'bubble coach pending' }, el('p', {}, 'Thinking'));
  log.append(pending);
  log.scrollTop = log.scrollHeight;
  const learnerId = state.learner.id;
  const generation = state.chatGeneration;
  const history = state.chat.slice(-CHAT_HISTORY);
  setChatBusy(true);
  try {
    const { value, meta } = await api(`/api/learners/${encodeURIComponent(learnerId)}/chat`, { method: 'POST', body: { message, history }, agent: true });
    if (state.chatGeneration !== generation) return false;
    const calls = value.actions.map((/** @type {any} */ a) =>
      el('li', { class: a.applied ? 'ok' : 'blocked' }, icon(a.applied ? 'check' : 'x'), el('span', {}, a.note, ' ', el('code', {}, toolLabel(a)))),
    );
    pending.replaceWith(
      el(
        'li',
        { class: 'bubble coach' },
        el('p', {}, value.reply),
        ...(calls.length ? [el('ul', { class: 'tool-calls' }, ...calls)] : []),
        el(
          'span',
          { class: `chat-src ${meta.source}` },
          meta.source === 'llm' ? `Claude · ${seconds(meta.latencyMs)}` : `Built-in planner · ${String(meta.reason).replaceAll('_', ' ')}`,
        ),
      ),
    );
    state.chat.push({ role: 'learner', text: message }, { role: 'coach', text: value.reply });
    state.chat = state.chat.slice(-CHAT_HISTORY);
    const applied = value.actions.filter((/** @type {any} */ a) => a.applied);
    const minutes = applied.find((/** @type {any} */ a) => a.tool === 'set_minutes');
    if (minutes) /** @type {HTMLInputElement} */ (/** @type {HTMLFormElement} */ ($('#profile-form')).elements.namedItem('minutes')).value = String(minutes.minutesPerDay);
    if (applied.some((/** @type {any} */ a) => a.tool !== 'open_study')) await showLearner(value.learner);
    const study = applied.find((/** @type {any} */ a) => a.tool === 'open_study');
    if (study && state.openStudy !== study.stepId) {
      toggleStudy(study.stepId);
      // toggleStudy unfolds the panel two frames later; scroll once it has started.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => document.getElementById(`study-${study.stepId}`)?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' })),
      );
    }
    return true;
  } catch (error) {
    pending.remove();
    alertError(error);
    return false;
  } finally {
    setChatBusy(false);
    log.scrollTop = log.scrollHeight;
  }
}

function renderDebateOptions(learner) {
  const open = learner.path.steps.filter((s) => s.status !== 'done' && s.status !== 'skipped');
  const fill = (select, offset) => {
    const previous = select.value;
    select.replaceChildren(...open.map((s) => el('option', { value: s.id }, s.skillName)));
    if (open.some((s) => s.id === previous)) select.value = previous;
    else if (open[offset]) select.value = open[offset].id;
  };
  fill($('#debate-step'), Math.max(0, open.length - 1));
  fill($('#debate-before'), 0);
  /** @type {HTMLButtonElement} */ ($('#debate button')).disabled = open.length < 2;
}

async function debate(event) {
  event.preventDefault();
  const button = /** @type {HTMLButtonElement} */ (/** @type {HTMLFormElement} */ (event.target).querySelector('button'));
  await busy(button, async () => {
    const body = {
      stepId: /** @type {HTMLSelectElement} */ ($('#debate-step')).value,
      moveBefore: /** @type {HTMLSelectElement} */ ($('#debate-before')).value,
      argument: /** @type {HTMLInputElement} */ ($('#debate-argument')).value,
    };
    const { value, meta } = await api(`/api/learners/${encodeURIComponent(state.learner.id)}/debate`, { method: 'POST', body, agent: true });
    $('#debate-result').replaceChildren(
      sourceBanner(meta),
      el(
        'div',
        { class: `reply ${value.verdict}` },
        el('strong', {}, value.verdict === 'agree' ? 'Agreed.' : 'I would keep the order.'),
        value.guardrail ? ' The prerequisite rules overruled the LLM.' : '',
        el('p', {}, value.reply),
        value.applied ? el('p', { class: 'muted small' }, 'Your route was reordered.') : '',
      ),
    );
    if (value.applied) {
      state.animateRoute = true;
      await showLearner(await api(`/api/learners/${encodeURIComponent(state.learner.id)}`));
    }
  });
}

// ---------- Startup ----------

async function loadLearnerList(selectedId = '') {
  const learners = await api('/api/learners');
  const select = /** @type {HTMLSelectElement} */ ($('#learner-select'));
  select.replaceChildren(el('option', { value: '' }, 'New learner'), ...learners.map((l) => el('option', { value: l.id }, `${l.name} · ${l.goal.kind === 'role' ? l.goal.title : l.goal.kind}`)));
  select.value = selectedId;
}

async function init() {
  wireEvents();
  new ResizeObserver(() => drawRouteMap(false)).observe($('#route-map'));
  drawRouteMap(true);
  addSkillRow();
  // Each startup call fails on its own, so one bad answer never leaves the page dead.
  const load = (/** @type {Promise<void>} */ p) => p.catch(alertError);
  await Promise.all([
    load(api('/api/skills').then((skills) => $('#skill-names').replaceChildren(...skills.map((s) => el('option', { value: s.name }))))),
    load(
      api('/api/roles').then((roles) => {
        state.roles = roles;
        $('#role-select').replaceChildren(...roles.map((r) => el('option', { value: r.id }, r.title)));
      }),
    ),
    load(api('/api/agent/status').then(showAgentStatus)),
    load(loadLearnerList()),
  ]);
}

// ---------- Agent monitor: every LLM call, live ----------

const monitor = {
  lastSeq: 0,
  /** @type {ReturnType<typeof setInterval> | undefined} */ timer: undefined,
  polling: false,
  /** Breaker state seen on the last poll; null right after opening, so no stale toast. */
  /** @type {string | null} */ circuit: null,
};
const TASK_LABELS = /** @type {Record<string, string>} */ ({
  'goal-from-text': 'Goal from text',
  coach: 'Coach',
  study: 'What to study',
  debate: 'Order debate',
});
const MAX_CALL_ROWS = 30;

function setMonitorOpen(/** @type {boolean} */ open) {
  const panel = $('#monitor');
  const wasOpen = !panel.hidden;
  panel.hidden = !open;
  $('#agent-status').setAttribute('aria-expanded', String(open));
  clearInterval(monitor.timer);
  monitor.timer = undefined;
  if (!open) {
    if (wasOpen && panel.contains(document.activeElement)) $('#agent-status').focus();
    return;
  }
  if (!wasOpen) {
    monitor.circuit = null;
    $('#monitor-close').focus();
  }
  void pollMonitor();
  monitor.timer = setInterval(() => void pollMonitor(), 1500);
}

async function pollMonitor() {
  if ($('#monitor').hidden || monitor.polling) return;
  monitor.polling = true;
  try {
    const { health, calls } = await api(`/api/agent/calls?after=${monitor.lastSeq}`);
    if ($('#monitor').hidden) return;
    const list = $('#calls');
    // The server restarted (its counter went back): start the list over.
    if (health.totals.llm + health.totals.fallback < monitor.lastSeq) {
      list.replaceChildren();
      monitor.lastSeq = 0;
      return;
    }
    renderHealth(health);
    for (const call of calls) {
      list.prepend(callRow(call));
      monitor.lastSeq = Math.max(monitor.lastSeq, call.seq);
    }
    while (list.children.length > MAX_CALL_ROWS) list.lastElementChild?.remove();
    $('#calls-empty').classList.toggle('hidden', list.children.length > 0);
  } catch {
    // The monitor is a side view: a failed poll just waits for the next tick.
  } finally {
    monitor.polling = false;
  }
}

function renderHealth(health) {
  const { circuit, reopensInMs, consecutiveFailures, threshold, totals } = health;
  const box = $('#breaker');
  const warn = circuit === 'closed' && consecutiveFailures > 0;
  if (circuit === 'open' && monitor.circuit === 'closed') toast('Circuit breaker opened: the built-in planner answers until Claude recovers.', 'error');
  if (circuit === 'closed' && monitor.circuit === 'open') toast('Circuit breaker closed: calls go to Claude again.');
  monitor.circuit = circuit;
  box.className = `breaker ${circuit === 'open' ? 'open' : warn ? 'warn' : 'closed'}`;
  $('#breaker-state').textContent = circuit === 'open' ? 'Circuit open' : 'Circuit closed';
  $('#breaker-detail').textContent =
    circuit === 'open'
      ? `Skipping Claude, retry in ${Math.ceil(reopensInMs / 1000)}s`
      : warn
        ? `${consecutiveFailures} of ${threshold} failures before it opens`
        : 'Calls go to Claude';
  const filled = circuit === 'open' ? 1 : consecutiveFailures / threshold;
  $('#breaker-ring').setAttribute('stroke-dashoffset', String(100 - Math.round(filled * 100)));
  $('#mon-llm').textContent = String(totals.llm);
  $('#mon-fallback').textContent = String(totals.fallback);
  const all = totals.llm + totals.fallback;
  $('#mon-rate').textContent = all === 0 ? '-' : `${Math.round((totals.llm / all) * 100)}%`;
}

function callRow(call) {
  const label = TASK_LABELS[call.task] ?? call.task;
  const skipped = call.attempts === 0;
  const trail = el('div', { class: 'trail' });
  call.failures.forEach((/** @type {string} */ kind, /** @type {number} */ i) => {
    if (i > 0) trail.append('→');
    trail.append(el('span', { class: 'chip-fail' }, kind.replaceAll('_', ' ')));
  });
  if (call.source === 'fallback' && call.failures.at(-1) !== call.reason) {
    if (call.failures.length > 0) trail.append('→');
    trail.append(el('span', { class: 'chip-fail' }, call.reason.replaceAll('_', ' ')));
  }
  if (trail.childNodes.length > 0) trail.append('→');
  trail.append(call.source === 'llm' ? el('span', { class: 'chip-ok' }, 'Claude answered') : el('span', { class: 'chip-fb' }, 'built-in planner'));
  trail.append(skipped ? ' · not called' : ` · ${call.attempts} attempt${call.attempts === 1 ? '' : 's'}`);
  const when = new Date(call.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return el(
    'li',
    { class: `call ${call.source}${skipped ? ' skipped' : ''}`, title: `#${call.seq} at ${when}` },
    el('i', { 'aria-hidden': 'true' }),
    el('b', {}, label),
    el('time', {}, seconds(call.latencyMs)),
    trail,
  );
}

const BURST_TEXTS = [
  'Backend role building REST APIs with Node.js, TypeScript and PostgreSQL.',
  'Frontend job: React, Next.js and Tailwind CSS for a design system.',
  'Data engineer: Python, Airflow and SQL pipelines on AWS.',
  'Platform team: Docker, Kubernetes and Terraform on Google Cloud.',
  'Mobile developer shipping React Native apps with GraphQL.',
  'Machine learning engineer: Python, PyTorch and MLOps.',
];

/** Fires a few small calls two at a time, so the monitor shows retries and the breaker live. */
async function burst() {
  setMonitorOpen(true);
  const queue = [...BURST_TEXTS];
  const tally = { llm: 0, fallback: 0, errors: 0 };
  const worker = async () => {
    for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
      try {
        const { meta } = await api('/api/agent/goal-from-text', { method: 'POST', body: { text }, agent: true });
        tally[meta.source === 'llm' ? 'llm' : 'fallback']++;
      } catch {
        tally.errors++;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  const failed = tally.errors === 0 ? 'None failed for the user.' : `${tally.errors} failed.`;
  toast(`${BURST_TEXTS.length} calls done: ${tally.llm} by Claude, ${tally.fallback} by the built-in planner. ${failed}`, tally.errors === 0 ? 'info' : 'error');
}

function showAgentStatus(status) {
  const pill = $('#agent-status');
  /** @type {HTMLElement} */ (pill.querySelector('span')).textContent = status.model === 'none' ? 'No API key: built-in planner' : `Claude · ${status.model}`;
  pill.classList.toggle('offline', status.model === 'none');
  pill.title = status.model === 'none' ? 'Set ANTHROPIC_API_KEY to let Claude answer. Everything works without it.' : 'Claude answers agent requests';
  if (!status.faultInjection) $('.fault').classList.add('hidden');
}

function wireEvents() {
  $('#add-skill').addEventListener('click', () => addSkillRow());
  for (const tab of document.querySelectorAll('.tab')) tab.addEventListener('click', () => setGoalKind(tab.getAttribute('data-goal') ?? 'role'));
  $('#stack-input').addEventListener('keydown', (event) => {
    if (/** @type {KeyboardEvent} */ (event).key !== 'Enter') return;
    event.preventDefault();
    addPendingStackSkill();
  });
  // Picking a suggestion from the list is not a keystroke: browsers fire a plain `input`
  // event or one with inputType 'insertReplacementText'. Add it right away. (Not on `change`:
  // that fires on blur, and the chip appearing would move the Build button under the click.)
  $('#stack-input').addEventListener('input', (event) => {
    if (!(event instanceof InputEvent) || event.inputType === 'insertReplacementText') addPendingStackSkill();
  });
  $('#add-stack-skill').addEventListener('click', addPendingStackSkill);
  $('#extract').addEventListener('click', extractGoal);
  $('#profile-form').addEventListener('submit', saveProfile);
  $('#add-gap').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = /** @type {HTMLInputElement} */ ($('#add-gap-input'));
    if (input.value.trim()) void changeOverrides({ add: input.value.trim() });
    input.value = '';
  });
  $('#coach').addEventListener('click', coach);
  $('#agent-status').addEventListener('click', () => setMonitorOpen($('#monitor').hidden));
  $('#monitor-close').addEventListener('click', () => setMonitorOpen(false));
  $('#burst').addEventListener('click', (event) => busy(/** @type {HTMLButtonElement} */ (event.currentTarget), burst));
  $('#monitor').addEventListener('keydown', (event) => {
    if (/** @type {KeyboardEvent} */ (event).key === 'Escape') setMonitorOpen(false);
  });
  $('#debate').addEventListener('submit', debate);
  $('#pace-minutes').addEventListener('input', (event) => {
    state.paceMinutes = Number(/** @type {HTMLInputElement} */ (event.target).value);
    state.paceTouched = state.paceMinutes !== state.learner?.minutesPerDay;
    renderPace();
  });
  // Announce the result once the slider is let go, not on every step of a drag.
  $('#pace-minutes').addEventListener('change', () => {
    $('#pace-announce').textContent = $('#pace-delta').textContent ?? '';
  });
  $('#pace-save').addEventListener('click', savePace);
  // Redraw only the chart, and only when the width really changed (not on first layout).
  let paceWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry?.contentRect.width ?? 0);
    if (width === paceWidth) return;
    const first = paceWidth === 0;
    paceWidth = width;
    if (!first) renderPace(false, true);
  }).observe($('#pace-chart'));
  $('#chat-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = /** @type {HTMLInputElement} */ ($('#chat-input'));
    const text = input.value;
    void sendChat(text).then((sent) => {
      // Keep the text after an error so it can be sent again.
      if (sent && input.value === text) input.value = '';
    });
  });
  $('#chat-suggest').addEventListener('click', (event) => {
    const say = /** @type {HTMLElement} */ (event.target).closest('[data-say]')?.getAttribute('data-say');
    if (say) void sendChat(say);
  });
  $('#learner-select').addEventListener('change', async (event) => {
    const id = /** @type {HTMLSelectElement} */ (event.target).value;
    if (!id) return location.reload();
    try {
      state.animateRoute = true;
      await showLearner(await api(`/api/learners/${encodeURIComponent(id)}`));
    } catch (error) {
      alertError(error);
    }
  });
}

init().catch(alertError);
