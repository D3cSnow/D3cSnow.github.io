'use strict';

const $ = id => document.getElementById(id);
const units = [
  ['all', '混合跑臺'], ['upper', '上肢'], ['thorax', '胸腔'], ['abdomen', '腹腔'], ['pelvis', '骨盆腔'],
  ['neck', '後頸與枕下區'], ['pectoral', '胸肌區'], ['axilla', '腋區'],
  ['scapular', '肩胛區'], ['forearm', '前臂'], ['hand', '手'],
];
const storageKey = 'cadaver-practice-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}
const wrong = new Set(saved.wrong || []);
let records = saved.records || {};
let previous = saved.session;
let bank = [];
let unit = previous?.unit || 'all';
let round;
let screen;
let showingLabels = false;
let inspecting = false;
let clock;
let deadline = 0;

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({wrong: [...wrong], records, session: previous}));
  } catch {}
}

function normalize(value) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/\bmm?\./g, 'muscle ').replace(/\bnn?\./g, 'nerve ').replace(/\baa?\./g, 'artery ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function accepted(q) {
  const names = [q.answer, q.zh, q.latin, ...(q.aliases || [])].filter(Boolean);
  if (q.type === 'muscle') {
    const short = q.answer.replace(/ muscle$/i, '');
    names.push(short, short + ' muscle');
  }
  return [...new Set(names.map(normalize))];
}

function spellingDistance(a, b) {
  let row = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    }
    row = next;
  }
  return row[b.length];
}

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function matches(q, region) {
  const type = $('type').value;
  return (region === 'all' || q.photo.regions.includes(region)) &&
    (type === 'all' || q.type === type) && ($('mode').value !== 'wrong' || wrong.has(q.id));
}

function updateSetup() {
  for (const button of $('unitGrid').children) {
    const count = bank.filter(q => matches(q, button.dataset.unit)).length;
    button.lastElementChild.textContent = count + ' 題';
    button.setAttribute('aria-pressed', String(button.dataset.unit === unit));
  }
  const length = bank.filter(q => matches(q, unit)).length;
  const timed = $('mode').value === 'timed';
  $('timeOption').hidden = !timed;
  $('setupInfo').textContent = length === 0 ? '這個條件目前沒有題目。' :
    timed ? `本輪 ${Math.min(length, 10)} 站。時間到自動換站，整輪結束後公布答案。` :
      '每站答完立即檢查，最後可複習本輪錯題。';
  $('start').disabled = length === 0;
  $('start').textContent = timed ? '開始跑臺' : $('mode').value === 'wrong' ? '開始複習' : '開始練習';
  $('resume').hidden = !previous;
  if (previous) $('resume').textContent = `接續上次（第 ${previous.index + 1} 題）`;
}

function show(page) {
  screen = page;
  for (const id of ['setup', 'practice', 'results']) $(id).hidden = id !== page;
  $('units').hidden = page === 'setup';
}

function saveProgress() {
  if (!round || round.mode === 'timed' || round.mode === 'retry') return;
  previous = {
    ids: round.questions.map(q => q.id), unit: round.unit, mode: round.mode,
    index: round.index, responses: round.responses, draft: round.draft,
  };
  persist();
}

function startRound(questions, mode, given = {}) {
  round = {questions, mode, unit, index: 0, responses: [], draft: '', ...given};
  round.seconds = Number($('seconds').value);
  inspecting = false;
  show('practice');
  saveProgress();
  renderStation(true);
}

function current() {
  return round?.questions[round.index];
}

function drawOverlays() {
  const q = current();
  $('overlays').replaceChildren();
  if (showingLabels) return;
  for (const [x, y, w, h] of q.photo.masks) {
    const mask = element('span', '', 'mask');
    Object.assign(mask.style, {left: x + '%', top: y + '%', width: w + '%', height: h + '%'});
    $('overlays').append(mask);
  }
  const marker = element('span', q.pin ? '' : '?', q.pin ? 'target pin' : 'target');
  Object.assign(marker.style, {left: q.target[0] + '%', top: q.target[1] + '%'});
  $('overlays').append(marker);
}

function fitPhoto() {
  const q = current(), img = $('specimen'), view = $('viewport');
  if (!q || !img.naturalWidth || !view.clientWidth) return;
  const [x, y, w, h] = q.crop || [0, 0, 100, 100];
  const ratio = img.naturalWidth * w / (img.naturalHeight * h);
  const zoomed = view.classList.contains('zoomed');
  const maxHeight = parseFloat(getComputedStyle(view).maxHeight);
  const available = Math.max(1, view.clientWidth - 10);
  const fitWidth = Math.min(available, Math.max(1, maxHeight - 10) * ratio);
  $('photo').style.width = (zoomed ? Math.max(available, fitWidth * 1.7) : fitWidth) + 'px';
  $('photo').style.aspectRatio = ratio;
  $('photo').style.overflow = 'hidden';
  Object.assign(img.style, {position: 'absolute', width: 10000 / w + '%', left: -x / w * 100 + '%', top: -y / h * 100 + '%'});
  Object.assign($('overlays').style, {width: 10000 / w + '%', height: 10000 / h + '%', left: -x / w * 100 + '%', top: -y / h * 100 + '%'});
}

function link(label, url) {
  const a = element('a', label);
  Object.assign(a, {href: url, target: '_blank', rel: 'noopener'});
  return a;
}

function showCredit(q) {
  $('credit').replaceChildren(
    link('原圖與來源說明', q.photo.source),
    element('p', q.photo.author),
    link(q.photo.license, q.photo.licenseUrl),
    element('p', '本站加上作答標記，部分照片加遮罩或裁切，沿用原授權。'),
  );
  if (q.photo.note) $('credit').append(element('p', q.photo.note));
  if (q.photo.originalSource) $('credit').append(link('館藏原圖', q.photo.originalSource));
}

function stopTimer() {
  clearInterval(clock);
  deadline = 0;
}

function tick() {
  if (!deadline || screen !== 'practice' || inspecting) return;
  const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const label = '⏱ ' + seconds + ' 秒';
  if ($('timer').textContent !== label) $('timer').textContent = label;
  $('timer').classList.toggle('urgent', seconds <= 5);
  if (seconds === 0) submitTimed();
}

function photoReady() {
  if (screen !== 'practice' || !current()) return;
  fitPhoto();
  $('photo').style.visibility = '';
  if ($('viewport').classList.contains('zoomed')) centerTarget();
  $('check').disabled = Boolean(round.responses[round.index]) || inspecting;
  if (round.mode !== 'timed' || inspecting || deadline) return;
  deadline = Date.now() + round.seconds * 1000;
  tick();
  clock = setInterval(tick, 200);
}

function renderStation(focus = false) {
  const q = current();
  const response = round.responses[round.index];
  const timed = round.mode === 'timed' && !inspecting;
  stopTimer();
  showingLabels = false;
  $('station').textContent = `第 ${round.index + 1} 站 / 共 ${round.questions.length} 站`;
  $('timer').hidden = !timed;
  $('timer').textContent = '⏱ —';
  $('timer').classList.remove('urgent');
  $('orientation').textContent = q.photo.title;
  $('prompt').textContent = q.prompt || (q.pin ? '辨識紅點中央的構造。' : '辨識「？」標記的構造。');
  $('answer').value = response?.value ?? round.draft;
  $('answer').disabled = Boolean(response) || inspecting;
  $('answer').required = !timed;
  $('check').disabled = true;
  $('check').textContent = timed ? '交站' : '檢查答案';
  $('check').hidden = Boolean(response) || inspecting;
  $('reveal').hidden = timed || (q.photo.masks.length === 0 && Boolean(response));
  $('reveal').textContent = response ? '查看原始標籤' : '顯示答案';
  $('next').hidden = timed;
  $('next').textContent = inspecting ? '返回結果' : response ? (round.index + 1 === round.questions.length ? '查看結果' : '下一站 →') : '跳過';
  $('next').classList.toggle('primary', Boolean(response));
  $('source').hidden = !response || timed;
  $('source').open = false;
  $('viewport').classList.remove('zoomed');
  $('viewport').scrollTo(0, 0);
  $('zoom').textContent = '放大照片';
  $('zoom').disabled = false;
  $('imageError').hidden = true;
  $('feedback').replaceChildren();
  if (response && !timed) {
    const feedback = element('div', '', 'result' + (response.status === 'correct' ? '' : ' incorrect'));
    const latin = q.latin || q.aliases?.find(name => /^(musculus|nervus|arteria) /i.test(name));
    feedback.append(
      element('p', {correct: '答對了', wrong: '答案有誤', revealed: '已查看答案', skipped: '未作答'}[response.status]),
      element('strong', [q.answer, q.zh].filter(Boolean).join(' · ')),
    );
    if (latin) feedback.append(element('p', latin, 'muted'));
    const entry = normalize(response.value);
    if (response.status === 'wrong' && /^[a-z ]{5,}$/.test(entry) &&
        accepted(q).some(answer => spellingDistance(entry, answer) <= 2)) {
      feedback.append(element('p', '拼字接近，請核對完整名稱。'));
    }
    if (q.note) feedback.append(element('p', q.note));
    $('feedback').append(feedback);
    showCredit(q);
  }
  drawOverlays();
  const img = $('specimen');
  if (img.getAttribute('src') !== q.photo.file) {
    $('photo').style.visibility = 'hidden';
    img.src = q.photo.file;
  }
  if (img.complete) {
    if (img.naturalWidth) photoReady();
    else imageFailed();
  }
  if (focus) {
    if (inspecting || matchMedia('(pointer: coarse)').matches) $('station').focus({preventScroll: true});
    else $('answer').focus({preventScroll: true});
  }
}

function centerTarget() {
  const marker = $('overlays').querySelector('.target');
  if (!marker) return;
  const view = $('viewport');
  const point = marker.getBoundingClientRect(), viewport = view.getBoundingClientRect();
  view.scrollBy(point.left + point.width / 2 - viewport.left - view.clientWidth / 2,
    point.top + point.height / 2 - viewport.top - view.clientHeight / 2);
}

function respond(status, value) {
  const q = current();
  round.responses[round.index] = {status, value};
  if (status === 'correct') wrong.delete(q.id);
  else wrong.add(q.id);
  records[q.id] = {correct: status === 'correct', answer: value, date: Date.now(), revealed: status === 'revealed'};
  round.draft = '';
  saveProgress();
  persist();
}

function grade(value) {
  const answer = normalize(value);
  if (!answer) return 'skipped';
  return accepted(current()).includes(answer) ? 'correct' : 'wrong';
}

function submitTimed() {
  if (!deadline || round.responses[round.index]) return;
  stopTimer();
  const value = $('answer').value.trim();
  respond(grade(value), value);
  advance();
}

function advance() {
  if (round.index + 1 === round.questions.length) {
    if (round.mode !== 'timed' && round.mode !== 'retry') previous = null;
    persist();
    showResults();
    return;
  }
  round.index++;
  saveProgress();
  renderStation(true);
}

function showResults() {
  stopTimer();
  inspecting = false;
  show('results');
  const responses = round.responses;
  const correct = responses.filter(r => r.status === 'correct').length;
  const missing = responses.filter(r => r.status === 'skipped').length;
  $('score').textContent = `答對 ${correct} / ${round.questions.length} 題 · 未作答 ${missing} 題`;
  $('retry').hidden = correct === round.questions.length;
  $('resultList').replaceChildren();
  round.questions.forEach((q, index) => {
    const response = responses[index];
    const status = {correct: '✓ 正確', wrong: '✕ 答錯', revealed: '已查看', skipped: '未作答'}[response.status];
    const button = element('button', status + ' · ' + q.answer);
    button.type = 'button';
    button.onclick = () => {
      round.index = index;
      inspecting = true;
      show('practice');
      renderStation(true);
    };
    const row = element('li');
    row.append(button);
    if (response.value && response.status === 'wrong') row.append(element('span', '　你的答案：' + response.value, 'muted'));
    $('resultList').append(row);
  });
  $('result-title').focus();
}

$('start').onclick = () => {
  const mode = $('mode').value;
  const questions = shuffled(bank.filter(q => matches(q, unit)));
  if (mode === 'timed') {
    const focus = questions.filter(q => q.labFocus);
    const rest = questions.filter(q => !q.labFocus);
    const uniquePhotos = new Set();
    const firstPass = [], repeated = [];
    if (unit === 'all') {
      for (const region of ['upper', 'thorax', 'abdomen', 'pelvis']) {
        const q = [...focus, ...rest].find(item => item.photo.regions.includes(region) && !uniquePhotos.has(item.photo.id));
        if (!q) continue;
        firstPass.push(q);
        uniquePhotos.add(q.photo.id);
      }
    }
    for (const q of [...focus, ...rest]) {
      if (firstPass.includes(q)) continue;
      (uniquePhotos.has(q.photo.id) ? repeated : firstPass).push(q);
      uniquePhotos.add(q.photo.id);
    }
    startRound(shuffled([...firstPass, ...repeated].slice(0, 10)), mode);
  } else {
    startRound(questions, mode);
  }
};
$('resume').onclick = () => {
  const {ids, ...session} = previous;
  const byId = new Map(bank.map(q => [q.id, q]));
  const questions = ids.map(id => byId.get(id));
  if (questions.some(q => !q) || !questions[session.index]) {
    previous = null;
    persist();
    updateSetup();
    return;
  }
  unit = session.unit;
  startRound(questions, session.mode, session);
};
$('units').onclick = () => {
  if (screen === 'practice' && round.mode === 'timed' && !inspecting && !confirm('離開會結束這輪限時跑臺。要返回單元嗎？')) return;
  stopTimer();
  show('setup');
  updateSetup();
  $('unit-title').focus();
};
$('type').onchange = updateSetup;
$('mode').onchange = updateSetup;
$('answer').oninput = () => {
  round.draft = $('answer').value;
  saveProgress();
};
$('answerForm').onsubmit = event => {
  event.preventDefault();
  if ($('check').disabled || inspecting) return;
  if (round.mode === 'timed') {
    submitTimed();
    return;
  }
  const value = $('answer').value.trim();
  if (!normalize(value)) return;
  respond(grade(value), value);
  renderStation();
  $('next').focus({preventScroll: true});
};
$('reveal').onclick = () => {
  if (!round.responses[round.index]) {
    respond('revealed', $('answer').value.trim());
    renderStation();
    return;
  }
  showingLabels = !showingLabels;
  drawOverlays();
  $('reveal').textContent = showingLabels ? '重新遮住標籤' : '查看原始標籤';
};
$('next').onclick = () => {
  if (inspecting) {
    showResults();
    return;
  }
  if (!round.responses[round.index]) respond('skipped', '');
  advance();
};
$('retry').onclick = () => {
  startRound(round.questions.filter((q, i) => round.responses[i].status !== 'correct'), 'retry');
};
$('zoom').onclick = () => {
  const enabled = $('viewport').classList.toggle('zoomed');
  $('zoom').textContent = enabled ? '縮回照片' : '放大照片';
  fitPhoto();
  if (enabled) centerTarget();
};
$('specimen').onload = photoReady;
function imageFailed() {
  $('imageError').hidden = false;
  $('zoom').disabled = true;
  $('next').hidden = false;
}
$('specimen').onerror = imageFailed;
window.addEventListener('resize', fitPhoto);
$('clear').onclick = () => {
  if (screen === 'practice' || !confirm('清除這個瀏覽器的練習進度與錯題？')) return;
  wrong.clear();
  records = {};
  previous = null;
  persist();
  if (screen === 'setup') updateSetup();
};

fetch('photos.json')
  .then(response => {
    if (!response.ok) throw new Error('題庫載入失敗');
    return response.json();
  })
  .then(photos => {
    bank = photos.flatMap(photo => photo.questions.map(q => ({...q, id: photo.id + ':' + q.id, photo})));
    if (!units.some(([key]) => key === unit)) unit = 'all';
    for (const [key, name] of units) {
      const button = element('button', name);
      button.type = 'button';
      button.dataset.unit = key;
      button.append(element('span'));
      button.onclick = () => {
        unit = key;
        updateSetup();
      };
      $('unitGrid').append(button);
    }
    $('loading').hidden = true;
    show('setup');
    updateSetup();
  })
  .catch(() => { $('loading').textContent = '題庫載入失敗，請重新整理頁面。'; });
