"use strict";

const el = id => document.getElementById(id);
const level = el("level"), pace = el("pace"), start = el("start");
const preset = el("preset"), progression = el("progression");
const channels = {
  position: {label:"Poloha", key:"A", size:8},
  sound: {label:"Zvuk", key:"L", size:8},
  color: {label:"Barva", key:"F", size:4},
  shape: {label:"Tvar", key:"T", size:4}
};
const presets = {
  dual: ["position","sound"],
  triple: ["position","sound","color"],
  position: ["position"],
  sound: ["sound"]
};
const fallback = presets.dual;
const positions = [0,1,2,3,5,6,7,8];
const colors = ["#edb900","#315de4","#e44556","#159660"];
const shapes = ["●","▲","■","★"];
const letters = [..."CHKLQRST"];
// Keep using the player unlocked by the initial tap, including on later timed trials.
const voice = new Audio();
const key = "dualnback.v1";
let saved = {};
try { saved = JSON.parse(localStorage.getItem(key)) || {}; }
catch { el("warning").textContent = "Uložená data se nepodařilo načíst."; }

function validIds(ids) {
  return Array.isArray(ids) && ids.length > 0 && ids.every(id => Object.hasOwn(channels,id));
}
const historyRows = Array.isArray(saved.history) ? saved.history.filter(row =>
  row && Number.isFinite(row.time) && Number.isInteger(row.n) &&
  Array.isArray(row.points) && row.points.length === (validIds(row.active) ? row.active.length : 2) &&
  row.points.every(Number.isFinite)
) : [];
let active = validIds(saved.active) ? saved.active : [...fallback];
let manualN = Number.isInteger(saved.n) && saved.n >= 1 && saved.n <= 8 ? saved.n : 2;
let manualMs = [2000,3000,4000].includes(saved.ms) ? saved.ms : 3000;
let controls = [], session = null, nextTimer, flashTimer;
const modeKey = ids => ids.slice().sort().join("+");
function modeName(ids) {
  const names = {dual:"Dual", triple:"Triple", position:"Poloha", sound:"Zvuk"};
  const match = Object.keys(presets).find(id => modeKey(presets[id]) === modeKey(ids));
  return names[match] || "Vlastní";
}
function save() {
  try {
    localStorage.setItem(key,JSON.stringify({n:manualN, ms:manualMs, active, preset:preset.value,
      progression:progression.value, history:historyRows}));
  } catch { el("warning").textContent = "Prohlížeč nepovolil uložení. Výsledky jsou dostupné v této kartě."; }
}

function adaptiveState(time) {
  const day = new Date(time).toDateString();
  const previous = historyRows.findLast(row => row.progression === "auto" &&
    new Date(row.time).toDateString() === day && modeKey(row.active) === modeKey(active));
  return previous ? {n:previous.nextN, strikes:previous.strikes} : {n:2, strikes:0};
}
function outcome(n,score,strikes) {
  if (score >= 80) return {nextN:Math.min(8,n+1), strikes:0};
  if (score < 50) strikes++;
  return strikes >= 3 ? {nextN:Math.max(1,n-1), strikes:0} : {nextN:n,strikes};
}
function newGrid(board) {
  return Array.from({length:9},(_,i) => {
    const cell = document.createElement("span");
    cell.className = i === 4 ? "tile center" : "tile";
    board.append(cell);
    return cell;
  });
}
function clearCue(cell) {
  cell.classList.remove("block","colored","shaped","lit");
  cell.textContent = "";
  cell.style.removeProperty("--cue");
}
function drawCue(cell,color,shape) {
  cell.classList.add("lit", shape === undefined ? "block" : "shaped");
  if (color !== undefined) cell.classList.add("colored");
  cell.style.setProperty("--cue",colors[color] ?? "#315de4");
  cell.textContent = shapes[shape] ?? "";
}
const tiles = newGrid(el("grid"));
const preview = newGrid(el("preview"));
function keyLabel(container,id) {
  const keycap = document.createElement("kbd");
  keycap.textContent = channels[id].key;
  container.append(keycap,channels[id].label);
}
function settings() {
  const adaptive = progression.value === "auto";
  level.disabled = pace.disabled = adaptive;
  level.value = adaptive ? adaptiveState(Date.now()).n : manualN;
  pace.value = adaptive ? 3000 : manualMs;
  const n = Number(level.value);
  const title = modeName(active) + " " + n + "-back";
  el("mode").textContent = el("preview-title").textContent = title;
  el("custom").hidden = preset.value !== "custom";
  for (const input of el("choices").querySelectorAll("input")) input.checked = active.includes(input.value);
  el("count").textContent = (20+n) + " kroků · " + (20+n)*pace.value/1000 + " sekund";
  preview.forEach(clearCue);
  if (active.some(id => id !== "sound")) drawCue(preview[active.includes("position") ? 2 : 4],
    active.includes("color") ? 1 : undefined, active.includes("shape") ? 0 : undefined);
  el("preview-keys").replaceChildren(...active.map(id => {
    const label = document.createElement("span");
    label.className = "key";
    keyLabel(label,id);
    return label;
  }));
  controls = active.map((id,index) => {
    const button = document.createElement("button");
    keyLabel(button,id);
    button.disabled = true;
    button.setAttribute("aria-pressed","false");
    function respond() {
      if (!session || session.paused || button.disabled) return;
      session.answers[index] = true;
      button.setAttribute("aria-pressed","true");
      button.classList.add("marked");
    }
    // A second finger can land before the first finger has lifted.
    let handledOnContact = false;
    button.onpointerdown = event => {
      handledOnContact = event.pointerType === "touch";
      if (handledOnContact) respond();
    };
    button.onclick = event => {
      if (!handledOnContact || event.detail === 0) respond();
      handledOnContact = false;
    };
    return button;
  });
  el("actions").replaceChildren(...controls);
  const today = historyRows.filter(row => new Date(row.time).toDateString() === new Date().toDateString());
  el("today").textContent = "Dnes dokončeno: " + today.length + " sérií";
}

for (const [id,channel] of Object.entries(channels)) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = id;
  input.onchange = () => {
    const selected = [...el("choices").querySelectorAll("input:checked")].map(item => item.value);
    if (!selected.length) {
      input.checked = true;
      el("warning").textContent = "Vyber alespoň jeden podnět.";
      return;
    }
    active = selected;
    el("warning").textContent = "";
    settings();
    save();
  };
  label.append(input," " + channel.label);
  el("choices").append(label);
}
for (let n=1; n<=8; n++) level.add(new Option(n+"-back",n));
preset.value = saved.preset === "custom" ? "custom" :
  Object.keys(presets).find(id => modeKey(presets[id]) === modeKey(active)) || "custom";
progression.value = saved.progression || (saved.n ? "manual" : "auto");
preset.onchange = () => {
  if (preset.value !== "custom") active = [...presets[preset.value]];
  settings();
  save();
};
progression.onchange = () => { settings(); save(); };
level.onchange = () => { manualN = Number(level.value); settings(); save(); };
pace.onchange = () => { manualMs = Number(pace.value); settings(); save(); };

for (const [index,cell,letter] of [[1,0,"K"],[2,7,"S"],[3,0,"K"]]) {
  const frame = document.createElement("figure");
  const caption = document.createElement("figcaption");
  caption.textContent = "Krok " + index;
  const board = document.createElement("div");
  board.className = "grid";
  board.setAttribute("role","img");
  board.setAttribute("aria-label", cell === 0 ? "Čtverec vlevo nahoře" : "Čtverec dole uprostřed");
  drawCue(newGrid(board)[cell]);
  const listen = document.createElement("button");
  listen.textContent = "Poslech " + letter;
  listen.onclick = () => playLetter(letters.indexOf(letter));
  frame.append(caption,board,listen);
  el("frames").append(frame);
}
function playLetter(index) {
  voice.pause();
  const src = "audio/" + letters[index] + ".wav";
  if (voice.getAttribute("src") !== src) voice.src = src;
  else voice.currentTime = 0;
  const current = session;
  voice.play().catch(error => {
    if (error.name === "AbortError" || session !== current) return;
    if (session) stop("Série přerušena");
    el("warning").textContent = "Přehrávání zvuku se nezdařilo.";
  });
}
function renderHistory() {
  el("results").replaceChildren();
  const last = historyRows.at(-1);
  el("charts").hidden = !last;
  el("empty").hidden = !!last;
  if (!last) return;
  const ids = validIds(last.active) ? last.active : fallback;
  el("last").textContent = new Date(last.time).toLocaleString("cs-CZ") + " · " + last.n + "-back";
  el("next").textContent = last.progression === "auto" ? "Následující úroveň v tomto režimu: " + last.nextN + "-back · slabší série " + last.strikes + "/3" : "";
  el("bars").replaceChildren(...ids.map((id,i) => chartBar(channels[id].label,last.points[i])));
  el("trend").replaceChildren(...historyRows.slice(-10).map((row,i,rows) => {
    const number = historyRows.length - rows.length + i + 1;
    const mean = Math.round(row.points.reduce((sum,value) => sum + value,0) / row.points.length);
    return chartBar("Série " + number, mean);
  }));
  const days = new Map();
  for (const row of historyRows) {
    if (row.progression !== "auto" || modeKey(row.active) !== modeKey(ids)) continue;
    const date = new Date(row.time).toLocaleDateString("cs-CZ");
    const day = days.get(date) || {sum:0,count:0};
    day.sum += row.n;
    day.count++;
    days.set(date,day);
  }
  el("daily-panel").hidden = !days.size;
  el("daily-caption").textContent = "Automatické série · " + ids.map(id => channels[id].label).join(" + ");
  el("daily").replaceChildren(...Array.from(days).slice(-10).map(([date,day]) =>
    chartBar(date,day.sum/day.count,8)));
  for (const row of historyRows.slice().reverse()) {
    const line = document.createElement("p");
    line.textContent = new Date(row.time).toLocaleString("cs-CZ") + " · " + row.n + "-back · " + (validIds(row.active) ? row.active : fallback).map((id,i) => channels[id].label + " " + row.points[i] + " %").join(" · ");
    el("results").append(line);
  }
}
function chartBar(label,score,max=100) {
  const row = document.createElement("div");
  row.className = "bar";
  const meter = document.createElement("meter");
  meter.max = max;
  meter.value = score;
  meter.setAttribute("aria-label",label);
  const number = document.createElement("b");
  number.textContent = max === 100 ? score + " %" : score.toLocaleString("cs-CZ",{maximumFractionDigits:2});
  row.append(label,meter,number);
  return row;
}
el("export").onclick = () => {
  const lines = [["Datum a čas","N","Interval (ms)",...Object.values(channels).map(ch => ch.label + " (%)")]];
  for (const row of historyRows) {
    const ids = validIds(row.active) ? row.active : fallback;
    lines.push([new Date(row.time).toISOString(),row.n,row.ms ?? "",
      ...Object.keys(channels).map(id => row.points[ids.indexOf(id)] ?? "")]);
  }
  const blob = new Blob(["\uFEFF",lines.map(fields => fields.join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "dual-n-back-historie.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
};

function pick(items) { return items[Math.floor(Math.random()*items.length)]; }
// Each channel has six targets among twenty scored trials.
function sequence(n,size) {
  const options = Array.from({length:size}, (_,i) => i);
  const targets = new Set();
  while (targets.size < 6) targets.add(n + Math.floor(Math.random()*20));
  const values = [];
  for (let i=0; i<n+20; i++) {
    const previous = values[i-n];
    values.push(targets.has(i) ? previous : pick(options.filter(value => value !== previous)));
  }
  return values;
}


function setQuiet(quiet) {
  document.body.classList.toggle("focus",quiet);
  el("minimal").setAttribute("aria-pressed",String(quiet));
  el("minimal").firstChild.textContent = quiet ? "Zobrazit popisky " : "Skrýt popisky ";
}
function stop(message) {
  clearTimeout(nextTimer);
  clearTimeout(flashTimer);
  session = null;
  voice.pause();
  tiles.forEach(clearCue);
  controls.forEach(button => {
    button.disabled = true;
    button.setAttribute("aria-pressed","false");
    button.classList.remove("marked");
  });
  setQuiet(false);
  el("paused").hidden = true;
  el("pause").disabled = true;
  el("pause").firstChild.textContent = "Pauza ";
  start.textContent = "Spustit sérii";
  el("status").textContent = message;
}
function showTrialStatus() {
  const remaining = session.n + 20 - session.index;
  el("status").textContent = "Zbývá kroků: " + remaining;
}
function scheduleTrial(delay,flash) {
  const now = performance.now();
  session.deadline = now + delay;
  session.flashEnd = now + flash;
  if (flash > 0) flashTimer = setTimeout(() => tiles.forEach(clearCue),flash);
  nextTimer = setTimeout(advance,delay);
}
function pauseResume() {
  const s = session;
  if (!s) return;
  if (!s.paused) {
    const now = performance.now();
    s.remaining = Math.max(0,s.deadline-now);
    s.flash = Math.max(0,s.flashEnd-now);
    clearTimeout(nextTimer);
    clearTimeout(flashTimer);
    s.audio = voice.paused ? null : voice;
    s.audio?.pause();
    s.paused = true;
    setQuiet(false);
    el("status").textContent = "Série pozastavena";
  } else {
    s.paused = false;
    if (s.audio) s.audio.play().catch(() => { if (session === s && !s.paused) stop("Přehrávání zvuku se nezdařilo."); });
    if (!s.flash) tiles.forEach(clearCue);
    scheduleTrial(s.remaining,s.flash);
    showTrialStatus();
  }
  controls.forEach(button => {button.disabled = s.paused || s.index < s.n;});
  el("paused").hidden = !s.paused;
  el("pause").firstChild.textContent = s.paused ? "Pokračovat " : "Pauza ";
}
function finish(s) {
  const points = s.hits.map((hits,ch) => Math.round(100*hits/(6+s.falseAlarms[ch])));
  const score = points.reduce((sum,value) => sum+value,0)/points.length;
  const time = Date.now();
  const row = {time,n:s.n,ms:s.ms,active:[...active],points,progression:progression.value};
  if (row.progression === "auto") Object.assign(row,outcome(s.n,score,s.strikes));
  historyRows.push(row);
  stop("Dokončeno · " + Math.round(score) + " %");
  save();
  settings();
  renderHistory();
  location.hash = "vysledky";
}
function advance() {
  const s = session;
  if (!s || s.paused) return;
  if (s.index >= s.n) s.channels.forEach((values,ch) => {
    const match = values[s.index] === values[s.index-s.n];
    if (match && s.answers[ch]) s.hits[ch]++;
    if (!match && s.answers[ch]) s.falseAlarms[ch]++;
  });
  s.index++;
  if (s.index === s.channels[0].length) return finish(s);
  s.answers = active.map(() => false);
  controls.forEach(button => {
    button.disabled = s.index < s.n;
    button.setAttribute("aria-pressed","false");
    button.classList.remove("marked");
  });
  showTrialStatus();
  const value = id => s.channels[active.indexOf(id)]?.[s.index];
  tiles.forEach(clearCue);
  if (active.some(id => id !== "sound")) drawCue(tiles[positions[value("position")] ?? 4],value("color"),value("shape"));
  if (active.includes("sound")) playLetter(value("sound"));
  scheduleTrial(s.ms,500);
}
function begin() {
  if (session) return;
  settings();
  const n = Number(level.value);
  session = {
    n, ms:Number(pace.value), strikes:adaptiveState(Date.now()).strikes, index:-1, paused:false,
    channels:active.map(id => sequence(n,channels[id].size)),
    hits:active.map(() => 0), falseAlarms:active.map(() => 0)
  };
  start.textContent = "Ukončit sérii";
  el("pause").disabled = false;
  advance();
}
el("launch").onclick = () => {
  location.hash = "hra";
  navigate();
  begin();
};
start.onclick = () => session ? stop("Série ukončena") : begin();
el("pause").onclick = pauseResume;
el("minimal").onclick = () => setQuiet(!document.body.classList.contains("focus"));

document.addEventListener("keydown",event => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (session) {
    if (event.code === "KeyP") pauseResume();
    else if (event.code === "Escape") stop("Série ukončena");
    else if (event.code === "F8") el("minimal").click();
    else {
      const key = event.code === "KeyB" ? "KeyF" : event.code;
      const index = active.findIndex(id => key === "Key" + channels[id].key);
      if (index < 0) return;
      controls[index].click();
    }
  } else {
    if (event.target.closest("input,select,textarea")) return;
    if (event.code === "Space" && !event.target.closest("button,a,summary")) {
      if (!el("nastaveni").hidden) el("launch").click();
      else if (!el("hra").hidden) begin();
      else return;
    } else if (event.code === "KeyG") location.hash = "vysledky";
    else if (event.code === "KeyM" && !el("nastaveni").hidden) {
      progression.value = progression.value === "auto" ? "manual" : "auto";
      progression.onchange();
    } else if (!el("nastaveni").hidden && progression.value === "manual" && ["F1","F2"].includes(event.code)) {
      level.value = Math.max(1,Math.min(8,Number(level.value)+(event.code === "F2" ? 1 : -1)));
      level.onchange();
    } else return;
  }
  event.preventDefault();
});
document.addEventListener("visibilitychange",() => {
  if (document.hidden && session && !session.paused) pauseResume();
});
function navigate() {
  const pages = ["hra","nastaveni","navod","vysledky"];
  const page = pages.includes(location.hash.slice(1)) ? location.hash.slice(1) : "nastaveni";
  document.body.classList.toggle("game-open",page === "hra");
  if (page !== "hra") {
    if (session) stop("Série přerušena");
    setQuiet(false);
  }
  if (page === "nastaveni") settings();
  for (const id of pages) el(id).hidden = id !== page;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === "#" + page) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  document.title = el(page).querySelector("h1").textContent + " · N-Back Workshop";
  window.scrollTo(0,0);
}
settings();
renderHistory();
window.addEventListener("hashchange",navigate);
navigate();
