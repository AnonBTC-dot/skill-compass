// @ts-check
// Small, dependency-free client for the skill-compass API. Every capability on this page is a
// plain call to the documented REST API (see /docs).

const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (document.querySelector(sel));
const el = (/** @type {string} */ tag, /** @type {Record<string,string>} */ attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  return node;
};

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
};

async function api(path, { method = 'GET', body, agent = false } = /** @type {any} */ ({})) {
  /** @type {Record<string,string>} */
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (agent) headers['x-llm-fault'] = /** @type {HTMLSelectElement} */ ($('#fault')).value;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? `Request failed (${res.status})`);
  return data;
}

async function busy(/** @type {HTMLButtonElement} */ button, /** @type {() => Promise<void>} */ work) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Working…';
  try {
    await work();
  } catch (error) {
    alertError(error);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function alertError(error) {
  const box = el('div', { class: 'error' }, `⚠️ ${error instanceof Error ? error.message : String(error)}`);
  document.querySelector('main')?.prepend(box);
  setTimeout(() => box.remove(), 6000);
}

/** Shows who answered: Claude, or the built-in planner and why. */
function sourceBanner(meta) {
  if (meta.source === 'llm') {
    return el('div', { class: 'source llm' }, `✅ Answered by Claude (${meta.model}) in ${(meta.latencyMs / 1000).toFixed(1)}s`);
  }
  if (meta.reason === 'not_needed') return el('div', { class: 'source llm' }, `ℹ️ ${meta.detail}`);
  return el(
    'div',
    { class: 'source fallback' },
    `🛟 Fallback (${meta.reason}): ${meta.detail} The built-in planner answered after ${meta.attempts} attempt(s), ${(meta.latencyMs / 1000).toFixed(1)}s.`,
  );
}

// ---------- 1. Skill profile ----------

function addSkillRow(name = '', level = 3) {
  const row = el('div', { class: 'skill-row' });
  const input = /** @type {HTMLInputElement} */ (el('input', { list: 'skill-names', placeholder: 'e.g. Python', value: name }));
  const select = el('select', {});
  for (const [v, label] of [[1, '1 · heard of it'], [2, '2 · tried it'], [3, '3 · productive'], [4, '4 · strong'], [5, '5 · could teach it']]) {
    const option = el('option', { value: String(v) }, label);
    if (v === level) option.setAttribute('selected', '');
    select.append(option);
  }
  const remove = el('button', { type: 'button', class: 'ghost', title: 'Remove' }, '✕');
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
  for (const tab of document.querySelectorAll('.tab')) tab.classList.toggle('active', tab.getAttribute('data-goal') === kind);
  for (const panel of document.querySelectorAll('.panel')) panel.classList.toggle('hidden', panel.getAttribute('data-panel') !== kind);
}

function renderStackChips() {
  const box = $('#stack-chips');
  box.replaceChildren(
    ...state.stackSkills.map((name) => {
      const remove = el('button', { type: 'button', title: 'Remove' }, '✕');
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
        : 'Paste a job posting and press "Extract skills with the agent" first.',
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
      ? await api(`/api/learners/${state.learner.id}`, { method: 'PATCH', body })
      : await api('/api/learners', { method: 'POST', body });
    await showLearner(learner);
    await loadLearnerList(learner.id);
    $('#plan').scrollIntoView({ behavior: 'smooth' });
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
  $('#save-profile').textContent = 'Update profile and replan';
}

// ---------- 2-4. Gaps, path, progress ----------

async function showLearner(learner, change) {
  // Another learner, or a replanned path, makes cached study answers stale.
  if (state.learner?.id !== learner.id || change || learner.change) {
    state.studyCache.clear();
    state.studyGeneration += 1;
    if (state.learner?.id !== learner.id) state.openStudy = null;
  }
  state.learner = learner;
  if (state.openStudy && !learner.path.steps.some((s) => s.id === state.openStudy)) state.openStudy = null;
  $('#plan').classList.remove('hidden');
  fillProfileForm(learner);
  const gaps = await api(`/api/learners/${learner.id}/gaps`);
  renderGaps(gaps);
  renderPath(learner);
  renderProgress(learner, change ?? learner.change);
  renderDebateOptions(learner);
}

function renderGaps(analysis) {
  $('#gaps').replaceChildren(
    ...analysis.gaps.map((gap) => {
      const remove = el('button', { class: 'ghost', title: 'Remove from my goal' }, '✕');
      remove.addEventListener('click', () => changeOverrides({ remove: gap.skill.name }));
      const badges = el('span', {});
      badges.append(el('span', { class: `badge ${gap.reason}` }, gap.reason));
      if (gap.transfer) badges.append(' ', el('span', { class: 'badge transfer' }, `⇢ from ${gap.transfer.from.name} −${Math.round(gap.transfer.discount * 100)}%`));
      return el('li', {}, el('span', {}, el('strong', {}, gap.skill.name), ` ${gap.currentLevel} → ${gap.targetLevel} `, badges), remove);
    }),
  );
  $('#covered').textContent = analysis.alreadyCovered.length
    ? `Already covered: ${analysis.alreadyCovered.map((c) => `${c.skill.name} (${c.level})`).join(', ')}`
    : '';
}

async function changeOverrides({ add, remove }) {
  const current = state.learner.overrides;
  const added = new Set(current.added.map((s) => s.name));
  const removed = new Set(current.removed.map((s) => s.name));
  if (add) { added.add(add); removed.delete(add); }
  if (remove) { removed.add(remove); added.delete(remove); }
  try {
    const learner = await api(`/api/learners/${state.learner.id}`, {
      method: 'PATCH',
      body: { overrides: { added: [...added], removed: [...removed] } },
    });
    await showLearner(learner);
  } catch (error) {
    alertError(error);
  }
}

function renderPath(learner) {
  const { path, progress } = learner;
  $('#path-summary').textContent = `${path.steps.length} steps · about ${path.totalHours} hours in total`;
  $('#steps').replaceChildren(
    ...path.steps.map((step) => {
      const meta = el('div', { class: 'meta' }, `level ${step.fromLevel} → ${step.toLevel}`, ` · ${step.estimatedHours}h`);
      if (step.reason === 'prerequisite') meta.append(el('span', { class: 'badge' }, 'prerequisite'));
      if (step.transferFrom) meta.append(el('span', { class: 'badge transfer' }, `you know ${step.transferFrom}`));
      const badges = { in_progress: '▶ in progress', done: '✓ done', skipped: 'skipped' };
      if (step.status !== 'todo') meta.append(el('span', { class: `badge status-${step.status}` }, badges[step.status]));
      const ticked = step.topicsDone?.length ?? 0;
      if (ticked > 0) meta.append(el('span', { class: 'badge' }, `📖 ${ticked} topic${ticked === 1 ? '' : 's'} studied`));
      const buttons = el('div', { class: 'buttons' });
      const studyOpen = state.openStudy === step.id;
      const studyButton = el('button', { class: 'study-toggle', 'aria-expanded': String(studyOpen) }, studyOpen ? '📖 Hide' : '📖 What to study');
      studyButton.addEventListener('click', () => toggleStudy(step.id));
      buttons.append(studyButton);
      const actions = step.status === 'done' || step.status === 'skipped'
        ? [['todo', '↺ Undo']]
        : [step.status === 'in_progress' ? ['todo', '⏸ Pause'] : ['in_progress', '▶ Start'], ['done', '✓ Done'], ['skipped', 'Skip']];
      for (const [status, label] of /** @type {[string,string][]} */ (actions)) {
        const b = el('button', {}, label);
        b.addEventListener('click', () => setStatus(step.id, status));
        buttons.append(b);
      }
      const isNext = progress.next && progress.next.id === step.id;
      const li = el('li', { class: `step ${step.status}${isNext ? ' next' : ''}` }, el('div', {}, el('div', { class: 'name' }, step.skillName), meta), buttons);
      if (studyOpen) li.append(el('div', { class: 'study', id: `study-${step.id}` }, 'Loading what to study…'));
      return li;
    }),
  );
  if (state.openStudy) void loadStudy(state.openStudy, false);
}

function renderProgress(learner, change) {
  const p = learner.progress;
  $('#progress-bar').style.width = `${p.percent}%`;
  $('#progress-text').textContent = `${p.completedSteps} of ${p.totalSteps} steps done (${p.percent}%) · ${p.hoursRemaining}h left · about ${p.etaDays} days at ${learner.minutesPerDay} min/day`;
  $('#next-step').replaceChildren(
    p.next
      ? el('span', {}, p.next.status === 'in_progress' ? '▶ Working on: ' : 'Next up: ', el('strong', {}, p.next.skillName), ` (${p.next.estimatedHours}h)`)
      : el('strong', {}, '🎉 Path complete!'),
  );
  const box = $('#replan');
  if (change && (change.added.length || change.removed.length)) {
    box.classList.remove('hidden');
    box.textContent = `Path updated. Added: ${change.added.join(', ') || 'none'}. Dropped: ${change.removed.join(', ') || 'none'}. Your finished steps were kept.`;
  } else {
    box.classList.add('hidden');
  }
}

// ---------- What to study (agent + curated guide) ----------

async function toggleStudy(stepId) {
  state.openStudy = state.openStudy === stepId ? null : stepId;
  renderPath(state.learner);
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
  } finally {
    state.studyLoading.delete(key);
  }
}

function renderStudy(stepId, { value, meta }) {
  const box = document.getElementById(`study-${stepId}`);
  if (!box) return;
  const step = state.learner.path.steps.find((s) => s.id === stepId);
  const done = new Set(step?.topicsDone ?? []);
  const { plan } = value;
  const list = el(
    'ul',
    { class: 'topics' },
    ...plan.topics.map((topic) => {
      const checkbox = /** @type {HTMLInputElement} */ (el('input', { type: 'checkbox', class: 'topic-check' }));
      checkbox.checked = done.has(topic.title);
      checkbox.addEventListener('change', () => tickTopic(stepId, topic.title, checkbox.checked));
      return el(
        'li',
        {},
        el('label', {}, checkbox, el('span', {}, topic.title), el('span', { class: 'badge' }, `level ${topic.level}`)),
        ...(topic.tip ? [el('div', { class: 'tip' }, `💡 ${topic.tip}`)] : []),
      );
    }),
  );
  const again = el('button', { class: 'ghost' }, '↻ Ask again');
  again.addEventListener('click', () => {
    box.textContent = 'Asking the agent…';
    void loadStudy(stepId, true);
  });
  box.replaceChildren(
    sourceBanner(meta),
    ...(value.intro ? [el('p', {}, value.intro)] : []),
    el('h4', {}, `Topics for level ${plan.fromLevel} → ${plan.toLevel}`),
    list,
    el('h4', {}, 'Prove it'),
    el('p', {}, `🛠️ ${plan.project}`),
    el(
      'div',
      { class: 'study-actions' },
      ...(plan.docsUrl ? [el('a', { href: plan.docsUrl, target: '_blank', rel: 'noopener noreferrer' }, '📚 Official docs ↗')] : []),
      again,
    ),
  );
}

/** Ticks run one at a time: checkboxes are disabled until the server has answered. */
async function tickTopic(stepId, topic, done) {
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
  try {
    const learner = await api(`/api/learners/${encodeURIComponent(state.learner.id)}/steps/${encodeURIComponent(stepId)}`, { method: 'PUT', body: { status } });
    await showLearner(learner);
  } catch (error) {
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
      el('ul', { class: 'small' }, ...value.skills.map((s) => el('li', {}, el('strong', {}, s.name), ` (level ${s.level}) — ${s.why}`))),
    );
  });
}

async function coach() {
  await busy(/** @type {HTMLButtonElement} */ ($('#coach')), async () => {
    const { value, meta } = await api(`/api/learners/${state.learner.id}/coach`, { method: 'POST', agent: true });
    const names = new Map(state.learner.path.steps.map((s) => [s.id, s.skillName]));
    $('#coach-result').replaceChildren(
      sourceBanner(meta),
      el('p', {}, value.overview),
      ...(value.orderConcerns.length ? [el('p', { class: 'muted small' }, `Order notes: ${value.orderConcerns.join(' ')}`)] : []),
      el(
        'div',
        { class: 'advice' },
        ...value.steps.map((a) =>
          el(
            'article',
            {},
            el('h4', {}, `${names.get(a.stepId) ?? a.stepId}${a.canSkip ? ' · you can probably skip this' : ''}`),
            el('p', {}, `Why: ${a.why}`),
            el('p', {}, `Use what you know: ${a.useWhatYouKnow}`),
            el('p', {}, `Practice: ${a.practiceTask}`),
          ),
        ),
      ),
    );
  });
}

function renderDebateOptions(learner) {
  const open = learner.path.steps.filter((s) => s.status !== 'done' && s.status !== 'skipped');
  const fill = (select, offset) => {
    const previous = select.value;
    select.replaceChildren(...open.map((s) => el('option', { value: s.id }, s.skillName)));
    const keep = open.some((s) => s.id === previous);
    if (keep) select.value = previous;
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
    const { value, meta } = await api(`/api/learners/${state.learner.id}/debate`, { method: 'POST', body, agent: true });
    $('#debate-result').replaceChildren(
      sourceBanner(meta),
      el(
        'div',
        { class: `reply ${value.verdict}` },
        el('strong', {}, value.verdict === 'agree' ? '👍 Agreed' : '✋ I disagree'),
        value.guardrail ? ' (the prerequisite rules overruled the LLM)' : '',
        el('p', {}, value.reply),
        value.applied ? el('p', { class: 'muted small' }, 'I reordered your path.') : '',
      ),
    );
    if (value.applied) await showLearner(await api(`/api/learners/${state.learner.id}`));
  });
}

// ---------- Startup ----------

async function loadLearnerList(selectedId = '') {
  const learners = await api('/api/learners');
  const select = /** @type {HTMLSelectElement} */ ($('#learner-select'));
  select.replaceChildren(el('option', { value: '' }, 'New learner…'), ...learners.map((l) => el('option', { value: l.id }, `${l.name} · ${l.goal.kind === 'role' ? l.goal.title : l.goal.kind}`)));
  select.value = selectedId;
}

async function init() {
  const [skills, roles, status] = await Promise.all([api('/api/skills'), api('/api/roles'), api('/api/agent/status')]);
  state.roles = roles;
  $('#skill-names').replaceChildren(...skills.map((s) => el('option', { value: s.name })));
  $('#role-select').replaceChildren(...roles.map((r) => el('option', { value: r.id }, r.title)));
  $('#agent-status').textContent = status.model === 'none' ? 'Agent: built-in planner (no API key)' : `Agent: ${status.model}`;
  if (!status.faultInjection) $('.fault').classList.add('hidden');

  addSkillRow();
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
  $('#debate').addEventListener('submit', debate);
  $('#learner-select').addEventListener('change', async (event) => {
    const id = /** @type {HTMLSelectElement} */ (event.target).value;
    if (!id) return location.reload();
    try {
      await showLearner(await api(`/api/learners/${encodeURIComponent(id)}`));
    } catch (error) {
      alertError(error);
    }
  });
  await loadLearnerList();
}

init().catch(alertError);
