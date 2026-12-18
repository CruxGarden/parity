async function request(action, body) {
  const res = await fetch(action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || 'Restart the dashboard from Parity.');
  return result;
}

$('add').onclick = () => {
  show('Add feature');
  const form = element('form');
  $('details').append(form);
  function field(title, tag = 'input') {
    const label = element('label', '', title);
    const input = element(tag);
    input.required = true;
    if (tag === 'textarea') input.rows = 3;
    if (tag !== 'select') input.maxLength = 2000;
    label.append(input);
    form.append(label);
    return input;
  }
  const title = field('Feature name');
  title.placeholder = 'Resume a conversation';
  const key = field('Feature ID');
  key.maxLength = 80;
  key.pattern = '[a-z][a-z0-9\\-]*';
  key.placeholder = 'resume-conversation';
  let manual = false;
  key.oninput = () => (manual = !!key.value);
  title.oninput = () => {
    if (!manual)
      key.value = title.value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^[^a-z]+|-+$/g, '')
        .slice(0, 80);
  };
  const goal = field('Goal', 'textarea');
  goal.placeholder = 'Continue where you left off on another device.';
  const outcomes = field('Acceptance criteria · one per line', 'textarea');
  outcomes.placeholder = 'The latest message is visible when the conversation opens.';
  const level = field('Test level', 'select');
  for (const [id, text] of Object.entries(levels))
    if (id !== 'pair' || data.targets.length > 1) level.add(new Option(text, id));
  const platforms = element('fieldset');
  platforms.append(element('legend', '', 'Required platforms'));
  for (const target of data.targets) {
    const box = element('input');
    box.type = 'checkbox';
    box.value = target;
    const label = element('label', '', platform(target));
    label.prepend(box);
    platforms.append(label);
  }
  const error = element('div');
  error.setAttribute('role', 'alert');
  const submit = element('button', 'primary', data.controls ? 'Save feature' : 'Download feature');
  form.append(
    platforms,
    element(
      'p',
      '',
      'Leave all unchecked to plan this feature. Required checks block the gate until they pass.',
    ),
    error,
    submit,
  );
  if (!data.controls)
    form.append(
      element('p', '', 'Save the JSON file in parity/features/ and regenerate the dashboard to see it here.'),
    );
  form.onsubmit = async (e) => {
    e.preventDefault();
    const input = {
      key: key.value.trim(),
      title: title.value.trim(),
      goal: goal.value.trim(),
      level: level.value,
      outcomes: outcomes.value
        .split('\n')
        .map((o) => o.trim())
        .filter(Boolean),
      required: [...platforms.querySelectorAll(':checked')].map((el) => el.value),
    };
    error.textContent = '';
    if (!input.title || !input.goal || !input.outcomes.length) {
      error.textContent = 'Provide a name, goal and at least one outcome.';
      return;
    }
    if (data.features.some((f) => f.key === input.key)) {
      error.textContent = 'This feature ID is taken.';
      return;
    }
    if (input.level === 'pair' && input.required.length === 1) {
      error.textContent = 'Choose at least two platforms for a required pair.';
      return;
    }
    if (!data.controls) {
      const link = element('a');
      link.download = input.key + '.json';
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(featureSpec(input), null, 2) + '\n'], { type: 'application/json' }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      return;
    }
    submit.disabled = true;
    try {
      await request('add', input);
      sessionStorage.setItem('added', input.key);
      location.reload();
    } catch (e) {
      error.textContent = e.message;
      submit.disabled = false;
    }
  };
  title.focus();
};
if (data.controls) {
  const added = sessionStorage.getItem('added');
  if (added && data.features.some((f) => f.key === added)) {
    sessionStorage.removeItem('added');
    $('feedback').textContent = 'Saved parity/features/' + added + '.json';
    opened.add(added);
    render();
  }
}
const gallery = $('gallery');
function countShots() {
  gallery.hidden = !data.shots.length;
  gallery.textContent = 'Screenshots · ' + data.shots.length;
}
countShots();
gallery.onclick = () => {
  show('Screenshots');
  document.querySelector('dialog').classList.add('wide');
  const grid = element('div', 'gallery');
  $('details').append(grid);
  for (const shot of data.shots) {
    const caption = (shot.target ? platform(shot.target) + ' · ' : '') + shot.name.replace(/\.png$/i, '');
    const img = element('img', 'preview');
    img.src = shot.src;
    img.alt = caption;
    const tile = button(caption, '', () => {
      show(caption);
      document.querySelector('dialog').classList.add('wide');
      const link = element('a', 'download', 'Download PNG');
      link.download = shot.name;
      link.href = shot.src;
      const back = element('button', '', 'All screenshots');
      back.onclick = gallery.onclick;
      const actions = element('div', 'actions');
      actions.append(back, link);
      $('details').append(img, actions);
    });
    tile.append(img, caption);
    grid.append(tile);
  }
};
if (data.controls?.length) {
  const picker = $('client'),
    start = $('launch'),
    capture = $('capture');
  const message = $('feedback');
  for (const { target } of data.controls) picker.add(new Option(platform(target), target));
  picker.hidden = data.controls.length === 1;
  const selected = () => data.controls[picker.selectedIndex];
  let running = false,
    timer;
  async function update() {
    clearTimeout(timer);
    const { target, start: enabled, capture: canCapture } = selected();
    start.hidden = !enabled;
    capture.hidden = !canCapture;
    start.disabled = true;
    try {
      const state = await request('status', { target });
      if (target !== selected().target) return;
      running = state.running;
      start.textContent = running ? 'Stop ' + platform(target) : 'Start ' + platform(target);
      start.disabled = false;
      if (running) timer = setTimeout(update, 1800);
    } catch (e) {
      message.textContent = e.message;
    }
  }
  start.onclick = async () => {
    start.disabled = true;
    message.textContent = '';
    try {
      await request(running ? 'stop' : 'start', { target: selected().target });
    } catch (e) {
      message.textContent = e.message;
    }
    await update();
  };
  capture.onclick = async () => {
    const { target } = selected();
    capture.disabled = picker.disabled = true;
    capture.textContent = 'Capturing…';
    message.textContent = '';
    try {
      const { shots } = await request('capture', { target });
      data.shots = [
        ...shots,
        ...data.shots.filter(
          (s) => s.target !== target && (s.target || !shots.some((c) => c.name === s.name)),
        ),
      ];
      countShots();
      if (!document.querySelector('dialog').open) gallery.click();
    } catch (e) {
      message.textContent = e.message;
    } finally {
      capture.disabled = picker.disabled = false;
      capture.textContent = 'Take screenshots';
    }
  };
  picker.onchange = update;
  update();
}
