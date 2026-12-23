'use strict';
// 활쏘기 기록. 자료는 이 기기의 localStorage에만 저장된다.
// 화살 한 발 = [관중 1|0, x, y, 빗나간 방향] (x, y는 과녁 그림 좌표, 없으면 null)
const KEY = 'hwal-v1';
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
const SKY = ['맑음', '구름 조금', '흐림', '안개', '비', '눈', '천둥번개'];
const MISS = ['뒤나고 넘음', '통으로 넘음', '앞나고 넘음', '뒤남', '앞남', '뒤나고 짧음', '통으로 짧음', '앞나고 짧음'];
const oldMiss = m => m === '넘음' || m === '짧음' ? `통으로 ${m}` : m; // 예전 이름으로 저장된 기록
const has = v => v !== null && v !== undefined && v !== '';
const dirIx = d => Math.round(d / 45) % 8;
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const nice = s => { const [y, m, d] = s.split('-').map(Number); return `${y}년 ${m}월 ${d}일`; };

const blank = () => ({ v: 1, venues: [{ n: '석호정', lat: 37.5544, lon: 126.9997 }, { n: '난지국궁장', lat: 37.5746, lon: 126.864 }], sess: [], cur: null, draft: null, hand: 'R', bows: [], arrows: [], bow: '', arrow: '' }); // bow, arrow는 주력
let db = blank(), broken = false;
try { const raw = localStorage.getItem(KEY); if (raw) db = { ...blank(), ...JSON.parse(raw) }; }
catch { broken = true; }
function save() {
  if (broken) return toast('저장된 기록을 읽지 못해 덮어쓰지 않았습니다. 설정에서 백업을 불러오세요.');
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { toast('저장 공간이 없습니다. 설정에서 백업하세요.'); }
}

let tab = 'rec', open = null, editing = false, info = false, filter = '';
const cur = () => db.sess.find(s => s.id === db.cur);
const venue = n => db.venues.find(v => v.n === n);
const hits = a => a.reduce((t, s) => t + s[0], 0);
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const roundsOf = s => Array.from({ length: Math.ceil(s.s.length / 5) }, (_, i) => s.s.slice(i * 5, i * 5 + 5));
// 승단 연습: 9순(45시)에 필요한 관중 수
const DAN = { 1: 24, 2: 26, 3: 28, 4: 30 }, DAN_ROUNDS = 9;
// 세 순을 마칠 때마다 그 세 순의 관중 수와 승단까지 남은 관중 수를 알린다. end는 거기까지 쏜 화살 수
function danReport(s, end) {
  const total = hits(s.s.slice(0, end)), left = DAN[s.dan] - total, rest = s.rounds * 5 - end, r = end / 5;
  return { three: `${r - 2}~${r}순 ${hits(s.s.slice(end - 15, end))}중/3순`,
    left: left <= 0 ? `모두 ${total}중, ${s.dan}단 기준 달성` : rest ? `${s.dan}단까지 ${left}중 남음 (남은 화살 ${rest}시)` : `모두 ${total}중, ${s.dan}단에 ${left}중 모자람` };
}
const gearOf = s => [s.bow, s.arrow].filter(Boolean).join(', ') || s.gear || ''; // gear는 목록이 생기기 전의 기록
const sym = hit => `<svg class="sym ${hit ? 'h' : 'm'}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.7"/><path d="${hit ? 'M6 6.2L10 14.2L14 6.2' : 'M16 4L4 16'}"/></svg>`;
const molgi = s => roundsOf(s).filter(r => r.length === 5 && hits(r) === 5).length;

let timer;
function toast(t, big) {
  $('toast').textContent = t; $('toast').className = big ? 'show molgi' : 'show';
  clearTimeout(timer); timer = setTimeout(() => $('toast').className = big ? 'molgi' : '', big ? 1300 : 2600);
}
function ask(text, yes, fn) {
  $('askText').textContent = text; $('askYes').textContent = yes;
  $('askNo').onclick = () => $('ask').close();
  $('askYes').onclick = () => { $('ask').close(); fn(); };
  $('ask').showModal();
}

/* ---------- 날씨 ---------- */
const skyOf = c => c <= 1 ? '맑음' : c === 2 ? '구름 조금' : c === 3 ? '흐림' : c <= 48 ? '안개' : c >= 95 ? '천둥번개' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? '눈' : '비';
function position() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(Error('이 기기에서는 위치를 쓸 수 없습니다.'));
    navigator.geolocation.getCurrentPosition(p => ok({ lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) }), e => no(Error(e.code === 1 ? '위치 권한이 꺼져 있습니다. 아이폰 설정에서 Safari 위치를 허용하세요.' : '위치를 찾지 못했습니다. 하늘이 보이는 곳에서 다시 누르세요.')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}
async function locate(v) { Object.assign(v, await position()); save(); }

/* ---------- 위치로 활터 찾기 ---------- */
const NEAR = 1000; // 이 거리(m) 안에 있으면 그 활터로 본다
let here = null; // 등록되지 않은 활터에서 이름을 적을 때 함께 저장할 위치
const dist = (a, b) => Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 111000 * Math.cos(a.lat * Math.PI / 180));
const nearest = (list, p) => list.filter(v => has(v.lat)).map(v => [dist(p, v), v]).filter(x => x[0] <= NEAR).sort((a, b) => a[0] - b[0])[0]?.[1];
async function findPlace(o, byHand) {
  o.auto = true; save();
  let p;
  try { p = await position(); } catch (x) { return toast(x.message); }
  // 찾는 사이에 습사를 시작했거나 장소를 직접 고쳤으면 그대로 둔다
  if (db.draft !== o || (o.picked && !byHand) || tab !== 'rec' || cur()) return;
  let v = nearest(db.venues, p);
  if (!v) {
    const r = nearest(RANGES.map(([lat, lon, n]) => ({ lat, lon, n })), p);
    if (r) {
      v = venue(r.n) || db.venues.find(x => !has(x.lat) && r.n.includes(x.n));
      if (v && has(v.lat)) v = null; // 이름만 같은 다른 활터
      if (v) Object.assign(v, { lat: r.lat, lon: r.lon });
      else {
        let n = r.n, i = 2;
        while (venue(n)) n = `${r.n} ${i++}`;
        v = { ...r, n }; db.venues.push(v);
      }
    }
  }
  if (!v) {
    here = p; $('addV').hidden = false;
    return toast('가까운 활터를 찾지 못했습니다. 이름을 적으면 지금 위치로 저장됩니다.');
  }
  here = null;
  if (o.venue !== v.n) o.w = null;
  o.venue = v.n; save(); render(); toast(`지금 위치: ${v.n}`);
}
async function getWeather(o) {
  const v = venue(o.venue);
  if (!v) throw Error('활터를 먼저 고르세요.');
  if (!has(v.lat)) await locate(v);
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  let j;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${v.lat}&longitude=${v.lon}&current=temperature_2m,relative_humidity_2m,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms&timezone=auto`, { signal: c.signal });
    if (!r.ok) throw 0;
    j = (await r.json()).current;
    if (!j) throw 0;
  } catch { throw Error('날씨를 받지 못했습니다. 직접 적거나 잠시 뒤 다시 누르세요.'); }
  finally { clearTimeout(t); }
  o.w = { t: j.time.slice(11, 16), sky: skyOf(j.weather_code), temp: j.temperature_2m, rh: j.relative_humidity_2m, p: Math.round(j.pressure_msl), ws: +j.wind_speed_10m.toFixed(1), wg: +j.wind_gusts_10m.toFixed(1), wd: j.wind_direction_10m };
  save();
}
// 바람은 '불어오는' 방향. 과녁 방향을 알면 사대에서 본 바람으로 바꾼다.
function relWind(w, v) {
  if (!w || !has(w.wd) || !v || !has(v.b)) return '';
  return ['앞바람', '오른쪽 앞바람', '오른쪽 바람', '오른쪽 뒷바람', '뒷바람', '왼쪽 뒷바람', '왼쪽 바람', '왼쪽 앞바람'][dirIx((w.wd - v.b + 360) % 360)];
}
function windText(w, v) {
  if (!w) return '';
  const a = [];
  if (has(w.wd)) a.push(`${DIRS[dirIx(w.wd)]}풍`);
  if (has(w.ws)) a.push(`${w.ws}m/s`);
  const r = relWind(w, v); if (r) a.push(`(${r})`);
  return a.join(' ');
}
function weatherText(w) {
  if (!w) return '';
  return [w.sky, has(w.temp) && `${w.temp}°C`, has(w.p) && `${w.p}hPa`].filter(Boolean).join(', ');
}

/* ---------- 그림 ---------- */
const B = { x: 85, y: 14, w: 150, h: 200 }; // 과녁 2m × 2.67m 비율
const VIEW = '-35 -80 390 420'; // 과녁 둘레에 빗나간 살을 찍을 여백을 둔다
const inBoard = p => p.x >= B.x && p.x <= B.x + B.w && p.y >= B.y && p.y <= B.y + B.h;
// 앞은 가슴이 향한 쪽이다. 우궁은 오른쪽, 좌궁은 왼쪽
const zone = p => {
  if (inBoard(p)) return '관중';
  const right = p.x > B.x + B.w, side = right || p.x < B.x ? (right === (db.hand !== 'L') ? '앞' : '뒤') : '';
  const far = p.y < B.y ? '넘음' : p.y > B.y + B.h ? '짧음' : '';
  return side ? far ? `${side}나고 ${far}` : `${side}남` : `통으로 ${far}`;
};
const missOf = x => x[0] ? '' : has(x[1]) ? zone({ x: +x[1], y: +x[2] }) : oldMiss(x[3]) || '';
const name = x => x[0] ? '관중' : missOf(x) || '빗나감';
const guide = () => {
  const [l, rt] = db.hand === 'L' ? ['앞', '뒤'] : ['뒤', '앞'], t = (x, y, a) => `<text x="${x}" y="${y}">${a}</text>`;
  return `<g class="guide"><path d="M${B.x} -400V${B.y}M${B.x} ${B.y + B.h}V700M${B.x + B.w} -400V${B.y}M${B.x + B.w} ${B.y + B.h}V700M-600 ${B.y}H${B.x}M${B.x + B.w} ${B.y}H900M-600 ${B.y + B.h}H${B.x}M${B.x + B.w} ${B.y + B.h}H900"/>
${t(25, -60, `${l}나고 넘음`)}${t(160, -60, '통으로 넘음')}${t(295, -60, `${rt}나고 넘음`)}${t(25, 118, `${l}남`)}${t(295, 118, `${rt}남`)}${t(25, 328, `${l}나고 짧음`)}${t(160, 328, '통으로 짧음')}${t(295, 328, `${rt}나고 짧음`)}</g>`;
};
const board = `<rect x="-600" y="-500" width="1520" height="706" fill="#dbe6f3"/><rect x="-600" y="206" width="1520" height="600" fill="#a9bfa0"/>
<rect x="${B.x}" y="${B.y}" width="${B.w}" height="${B.h}" fill="#fff" stroke="#14233b" stroke-width="2"/>
<rect x="101" y="32" width="118" height="17" fill="#14233b"/><rect x="101" y="74" width="118" height="118" fill="#14233b"/><circle cx="160" cy="133" r="42" fill="#c92a25"/>`;
const dots = a => a.filter(s => has(s[1])).map(s => `<circle cx="${+s[1]}" cy="${+s[2]}" r="4.5" fill="${s[0] ? '#ffd34d' : '#fff'}" stroke="${s[0] ? '#14233b' : '#53627a'}" stroke-width="${s[0] ? 1.5 : 2}"/>`).join('');

/* ---------- 정보 입력 ---------- */
function newDraft() {
  const p = db.sess[0] || {}, usual = db.sess.find(x => !x.dan);
  return { venue: p.venue || db.venues[0]?.n || '', dan: 0, rounds: usual?.rounds || 20, bow: db.bow, arrow: db.arrow, gear: '', mark: p.mark || '', change: '', note: '', date: today(), w: null };
}
const opt = (v, t, sel) => `<option value="${esc(v)}"${String(sel ?? '') === String(v) ? ' selected' : ''}>${esc(t)}</option>`;
const dirOpts = d => opt('', '모름', has(d) ? 'x' : '') + DIRS.map((n, i) => opt(i * 45, n, has(d) ? dirIx(d) * 45 : 'x')).join('');
function wxBox(o) {
  const v = venue(o.venue), w = o.w || {}, now = o.date === today();
  return `<div class="row" style="justify-content:space-between"><h2>날씨와 바람</h2><span class="sub">${w.t ? `${esc(w.t)} 기준` : ''}</span></div>
  ${v && !has(v.lat) ? '<p class="sub">활터에 도착해서 누르면 지금 위치가 이 활터 위치로 저장됩니다.</p>' : ''}
  <div class="row">${now ? `<button type="button" class="main" data-a="wx">날씨 가져오기</button>` : ''}
  ${v && has(v.lat) ? `<a class="link" target="_blank" rel="noopener" href="https://www.windy.com/?${+v.lat},${+v.lon},13">Windy에서 보기</a>` : ''}</div>
  <div class="two">
  <label>하늘<select data-w="sky">${opt('', '모름', w.sky)}${SKY.map(s => opt(s, s, w.sky)).join('')}</select></label>
  <label>기온 °C<input data-w="temp" type="number" step="0.1" value="${esc(w.temp)}"></label>
  <label>기압 hPa<input data-w="p" type="number" step="1" inputmode="numeric" value="${esc(w.p)}"></label>
  <label>바람이 불어오는 쪽<select data-w="wd">${dirOpts(w.wd)}</select></label>
  <label>풍속 m/s<input data-w="ws" type="number" min="0" step="0.1" inputmode="decimal" value="${esc(w.ws)}"></label>
  <label>돌풍 m/s<input data-w="wg" type="number" min="0" step="0.1" inputmode="decimal" value="${esc(w.wg)}"></label></div>
  <p class="sub">날씨 자료: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>. 활터에서 느낀 바람과 다르면 고쳐 적으세요.</p>`;
}
function form(o, start) {
  const v = venue(o.venue);
  return `<form class="pad" id="form">
  <label>습사 장소<select data-f="venue">${db.venues.map(x => opt(x.n, x.n, o.venue)).join('')}${o.venue && !v ? opt(o.venue, o.venue, o.venue) : ''}${opt('+', '새 활터 추가', '')}</select></label>
  ${start ? '<button type="button" class="soft" data-a="find">내 위치로 활터 찾기</button>' : ''}
  <div id="addV" class="row" hidden><input id="newV" placeholder="활터 이름" aria-label="새 활터 이름"><button type="button" class="soft" data-a="addV" style="flex:none">추가</button></div>
  ${v ? `<label>사대에서 과녁이 있는 쪽<select data-a="bear">${dirOpts(v.b)}</select></label>` : ''}
  <div class="two"><label>날짜<input type="date" data-f="date" value="${esc(o.date)}"></label>
  <label>순 수<input type="number" inputmode="numeric" min="1" max="50" data-f="rounds" value="${esc(o.rounds)}"${o.dan ? ' disabled' : ''}></label></div>
  <section class="wx" id="wx">${wxBox(o)}</section>
  ${[['bow', '활', db.bows], ['arrow', '화살', db.arrows]].map(([k, t, a]) => `<label>${t}<select data-f="${k}">${opt('', a.length ? '고르지 않음' : '설정에서 먼저 등록하세요', o[k])}${[...new Set([...a, o[k]].filter(Boolean))].map(n => opt(n, n === db[k] ? `${n} (주력)` : n, o[k])).join('')}</select></label>`).join('')}
  <label>표 위치<input data-f="mark" value="${esc(o.mark)}"></label>
  <label>오늘 바꾼 것 한 가지<input data-f="change" value="${esc(o.change)}"></label>
  <label>메모<textarea data-f="note">${esc(o.note)}</textarea></label>
  <button class="main wide">${start ? '습사 시작' : '저장'}</button></form>`;
}
function bindForm(o, start) {
  const f = $('form');
  f.oninput = f.onchange = e => {
    const el = e.target, k = el.dataset.f, w = el.dataset.w;
    if (w) {
      o.w = o.w || {};
      o.w[w] = el.value === '' ? null : w === 'sky' ? el.value : +el.value;
    } else if (k === 'venue') {
      if (e.type !== 'change') return;
      if (el.value === '+') { $('addV').hidden = false; $('newV').focus(); return; }
      o.venue = el.value; if (start) { o.w = null; o.picked = true; } save(); return render();
    } else if (k === 'rounds') {
      const min = Math.max(1, Math.ceil((o.s || []).length / 5));
      o.rounds = Math.min(50, Math.max(min, parseInt(el.value) || min));
      if (e.type === 'change') el.value = o.rounds;
    } else if (k === 'date') {
      if (!el.value) return;
      o.date = el.value; if (e.type === 'change') $('wx').innerHTML = wxBox(o);
    } else if (k) o[k] = el.value;
    else if (el.dataset.a === 'bear') venue(o.venue).b = el.value === '' ? null : +el.value;
    else return;
    save();
  };
  f.onclick = async e => {
    const a = e.target.dataset.a;
    if (a === 'addV') {
      const n = $('newV').value.trim();
      if (!n || n === '+') return toast('활터 이름을 적으세요.');
      if (!venue(n)) db.venues.push({ n });
      if (here && !has(venue(n).lat)) Object.assign(venue(n), here);
      here = null;
      o.venue = n; if (start) { o.w = null; o.picked = true; } save(); render();
    }
    if (a === 'find') {
      e.target.disabled = true; e.target.textContent = '찾는 중';
      await findPlace(o, true);
      if (e.target.isConnected) { e.target.disabled = false; e.target.textContent = '내 위치로 활터 찾기'; }
    }
    if (a === 'wx') {
      e.target.disabled = true; e.target.textContent = '가져오는 중';
      try { await getWeather(o); toast('날씨를 기록했습니다.'); } catch (x) { toast(x.message); }
      if (f.isConnected) $('wx').innerHTML = wxBox(o);
    }
  };
  f.onsubmit = e => {
    e.preventDefault();
    if (start) {
      const { auto, picked, day, ...rest } = o, s = { id: Date.now(), ...rest, s: [] };
      db.sess.unshift(s); db.cur = s.id; db.draft = null; vr = fix = null;
      navigator.storage?.persist?.();
    }
    db.sess.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    info = false; save(); render();
  };
}

/* ---------- 기록 ---------- */
let vr = null, fix = null; // 보고 있는 순(null이면 지금 쏘는 순), 다시 찍을 화살 번호
function shoot(s) {
  const n = s.s.length, total = s.rounds * 5;
  // 승단 기준을 채우면 새 화살을 받지 않는다. 찍은 자리를 고쳐 기준 아래로 내려가면 다시 받는다
  const done = !!s.dan && hits(s.s) >= DAN[s.dan], auto = Math.min(Math.floor((done ? n - 1 : n) / 5), s.rounds - 1);
  if (vr !== null && vr > auto) vr = null;
  if (fix !== null && !s.s[fix]) fix = null;
  const ri = vr ?? auto, base = ri * 5, now = s.s.slice(base, base + 5), full = now.length === 5, lastRound = ri === s.rounds - 1 || (done && ri === auto), closed = full || done;
  const v = venue(s.venue), w = s.w;
  $('head').innerHTML = `<div class="top"><span>${esc(s.venue)}${s.dan ? `, 승단 ${s.dan}단 ${DAN[s.dan]}중` : ''}</span><span>${hits(s.s)}중 / ${n}시</span></div><h1>${ri + 1}순 <small>/ ${s.rounds}순</small></h1>${gearOf(s) ? `<p class="gear">${esc(gearOf(s))}</p>` : ''}`;
  const slots = [0, 1, 2, 3, 4].map(i => {
    const x = now[i], gone = fix === base + i, c = gone || (!x && i === now.length && fix === null && !done) ? 'now' : x ? x[0] ? 'hit' : 'miss' : '';
    return `<button class="${c}" data-n="${i}" aria-label="${i + 1}시 ${gone ? '다시 찍기' : x ? name(x) : '아직'}">${x && !gone ? sym(x[0]) : '<i></i>'}${i + 1}</button>`;
  }).join('');
  const last = now[now.length - 1];
  const line = fix !== null ? `${fix % 5 + 1}시를 다시 찍으세요` : full ? `${ri + 1}순 ${hits(now)}중` : `${last ? `${now.length}시 ${name(last)}. ` : ''}${now.length + 1}시 차례`;
  let rep = s.dan && full && ri % 3 === 2 && fix === null ? danReport(s, base + 5) : null;
  if (done && ri === auto && fix === null) rep = { three: `${s.dan}단 기준 ${DAN[s.dan]}중 달성`,
    left: `${rep ? `${rep.three}, ` : ''}모두 ${hits(s.s)}중 / ${n}시${n < total ? '. 입력 끝' : ''}` };
  const rot = w && has(w.wd) ? (w.wd + 180 - (v && has(v.b) ? v.b : 0)) % 360 : null;
  const marks = now.map((x, i) => has(x[1]) && fix !== base + i ? `<g transform="translate(${+x[1]} ${+x[2]})" stroke="#14233b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle r="10" fill="${x[0] ? '#ffd34d' : '#fff'}" stroke-width="2"/><path d="${x[0] ? 'M-4.5 -4L0 5L4.5 -4' : 'M6 -6L-6 6'}" fill="none"/><text class="no" x="15" y="-6">${i + 1}</text></g>` : '').join('');
  $('main').innerHTML = `<div class="shoot">
  <button class="wind" data-a="info">${rot === null ? '' : `<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M13 2l6 9h-4v13h-4V11H7z" fill="#1d3f72" transform="rotate(${rot} 13 13)"/></svg>`}
  <span>${w && (weatherText(w) || windText(w, v)) ? `${esc(windText(w, v))}<br>${esc(weatherText(w))}` : '날씨와 메모 적기'}</span></button>
  <svg class="field" id="field" viewBox="${VIEW}" role="img" aria-label="과녁과 둘레. 살이 떨어진 자리를 누르면 기록, 찍은 자리를 다시 누르면 지움">${board}${guide()}<g id="marks">${marks}</g><g id="ghost"></g></svg>
  <div class="ctl"><div class="five">${slots}</div><div class="info${rep ? ' rep' : ''}" id="line" aria-live="polite">${rep ? `<b>${rep.three}</b><span>${rep.left}</span>` : line}</div>
  <div class="row foot"><button class="soft" data-a="prev"${ri ? '' : ' disabled'}>이전 순</button>
  ${lastRound ? '' : `<button class="${full ? 'main' : 'soft'}" data-a="next"${full ? '' : ' disabled'}>다음 순</button>`}
  <button class="${(done || n >= total) && lastRound ? 'main' : 'soft'}" data-a="end">습사 마치기</button></div></div></div>`;

  const put = (i, p) => { s.s[i] = [inBoard(p) ? 1 : 0, p.x, p.y, null]; };
  const cheer = () => { const r = s.s.slice(base, base + 5); if (r.length === 5 && hits(r) === 5) toast('몰기', true); };
  const lift = i => { // 찍은 자리를 지운다. 가운데 화살은 순서를 지키려고 새 자리를 찍을 때까지 비워 둔다
    if (fix === i) fix = null;
    else if (fix === null && i === s.s.length - 1) { s.s.pop(); vr = i % 5 ? vr : null; }
    else fix = i;
    save(); render();
  };
  const place = p => {
    if (fix !== null) { put(fix, p); fix = null; }
    else if (done) return toast(`${s.dan}단 기준을 채웠습니다. 고치려면 찍은 자리를 누르세요.`);
    else if (full) return toast(lastRound ? '모두 찍었습니다. 고치려면 찍은 자리를 누르세요.' : '다음 순을 누르거나, 고칠 자리를 누르세요.');
    else { put(n, p); vr = now.length === 4 ? ri : vr; }
    save(); render(); cheer();
  };

  const f = $('field');
  let drag = null;
  const at = e => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(f.getScreenCTM().inverse());
    return { x: Math.round(Math.max(-28, Math.min(348, p.x))), y: Math.round(Math.max(-72, Math.min(332, p.y))) };
  };
  const ghost = p => {
    $('ghost').innerHTML = `<path d="M${p.x} -400V700M-600 ${p.y}H900" stroke="#14233b" stroke-width="1" stroke-dasharray="3 4"/><circle cx="${p.x}" cy="${p.y}" r="10" fill="#ffd34d" fill-opacity=".85" stroke="#14233b" stroke-width="2"/>`;
    $('line').textContent = zone(p);
  };
  f.onpointerdown = e => {
    if (!e.isPrimary || e.button) return;
    e.preventDefault();
    try { f.setPointerCapture(e.pointerId); } catch {}
    const p = at(e);
    const near = now.map((x, i) => [has(x[1]) && fix !== base + i ? Math.hypot(x[1] - p.x, x[2] - p.y) : 99, i]).sort((a, b) => a[0] - b[0])[0];
    drag = { i: near && near[0] <= 13 ? near[1] : null, p, moved: false };
    if (drag.i === null && (!closed || fix !== null)) ghost(p);
  };
  f.onpointermove = e => {
    if (!drag) return;
    const p = at(e);
    if (!drag.moved && Math.hypot(p.x - drag.p.x, p.y - drag.p.y) < 8) return;
    drag.moved = true;
    if (drag.i !== null) $('marks').children[now.slice(0, drag.i).filter((x, i) => has(x[1]) && fix !== base + i).length].style.opacity = .25;
    if (drag.i !== null || !closed || fix !== null) ghost(p);
  };
  f.onpointerup = e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.i === null) return place(d.moved ? at(e) : d.p);
    if (!d.moved) return lift(base + d.i);
    put(base + d.i, at(e)); save(); render(); cheer();
  };
  f.onpointercancel = () => { drag = null; render(); };

  $('main').firstChild.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.a;
    if (b.dataset.n && now[+b.dataset.n]) lift(base + +b.dataset.n);
    if (a === 'prev') { vr = ri - 1; fix = null; render(); }
    if (a === 'next') { vr = ri + 1 >= auto ? null : ri + 1; fix = null; render(); }
    if (a === 'info') { info = true; render(); }
    if (a === 'end') {
      if (!n) return ask('쏜 화살이 없습니다. 이 습사를 지울까요?', '지우기', () => { db.sess = db.sess.filter(x => x !== s); db.cur = null; save(); render(); });
      const end = () => { db.cur = vr = fix = null; open = s.id; tab = 'sheet'; editing = false; save(); render(); };
      done || n >= total ? end() : ask(`${total}시 가운데 ${n}시를 쏘았습니다. 여기서 마칠까요?`, '마치기', end);
    }
  };
}

/* ---------- 방향 표와 메모 보내기 ---------- */
const COLS = ['앞남', '통', '뒤남'], ROWS = ['넘음', '관중', '짧음'], ALL = '전체';
const cellKey = (row, col) => row === '관중' ? (col === '통' ? '관중' : col) : col === '통' ? `통으로 ${row}` : `${col[0]}나고 ${row}`;
// 방향을 아는 살 전체에서 차지하는 비율. 아홉 칸을 더하면 100%(반올림 오차 제외)
function spread(list) {
  const k = list.map(name).filter(x => x !== '빗나감');
  // 전체 줄과 칸은 반올림한 %를 더하지 않고 화살 수로 다시 계산한다
  const count = (row, col) => {
    const keys = (row === ALL ? ROWS : [row]).flatMap(w => (col === ALL ? COLS : [col]).map(c => cellKey(w, c)));
    return k.filter(x => keys.includes(x)).length;
  };
  return { n: k.length, p: (row, col) => pct(count(row, col), k.length) };
}
function spreadHtml(list) {
  const t = spread(list); if (!t.n) return '';
  return `<section><h2>방향과 거리</h2><table class="spread"><thead><tr><td></td>${[...COLS, ALL].map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${[...ROWS, ALL].map(w => `<tr><th scope="row">${w}</th>${[...COLS, ALL].map(c => `<td${w === ALL || c === ALL ? ' class="t"' : w === '관중' && c === '통' ? ' class="c"' : ''}>${t.p(w, c)}%</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p class="sub" style="margin-top:8px">관중 줄의 앞남과 뒤남은 높이는 맞고 옆으로 빗나간 살입니다. 실제 관중률은 관중 줄의 통입니다.${t.n < list.length ? ` 방향을 모르는 ${list.length - t.n}시는 뺐습니다.` : ''}</p></section>`;
}
const spreadText = list => { const t = spread(list); return t.n ? `방향과 거리\n${[...ROWS, ALL].map(w => `${w}: ${[...COLS, ALL].map(c => `${c} ${t.p(w, c)}%`).join(', ')}`).join('\n')}\n` : ''; };
const memoSheet = s => `활쏘기 시지 ${nice(s.date)} ${s.venue}
${hits(s.s)}중 / ${s.s.length}시 (${pct(hits(s.s), s.s.length)}%)

${roundsOf(s).map((r, i) => `${i + 1}순 ${r.map(x => x[0] ? 'Ⓥ' : '⊘').join(' ')} ${hits(r)}중`).join('\n')}

${spreadText(s.s)}
${facts(s).filter(f => f[0] !== '장소').map(([k, v]) => `${k}: ${v}`).join('\n')}`;
// 웹앱은 메모 앱에 바로 쓸 수 없어서 아이폰 공유 창을 연다
async function sendMemo(text) {
  if (navigator.share) {
    try { return await navigator.share({ text }); }
    catch (x) { if (x.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); toast('복사했습니다. 메모 앱에 붙여 넣으세요.'); }
  catch { toast('보내지 못했습니다.'); }
}

/* ---------- 시지 ---------- */
function sheetHtml(s, edit) {
  const half = Math.ceil(s.rounds / 2);
  return `<div class="sheet" style="grid-template-rows:repeat(${half},auto)">${Array.from({ length: s.rounds }, (_, r) => {
    const a = s.s.slice(r * 5, r * 5 + 5);
    return `<div class="r"><span>${r + 1}</span>${[0, 1, 2, 3, 4].map(i => { const x = a[i], c = x ? x[0] ? 'h' : '' : 'e', l = `${r + 1}순 ${i + 1}시 ${x ? x[0] ? '관중' : '빗나감' : '없음'}`; return edit && x ? `<button class="${c}" data-i="${r * 5 + i}" aria-label="${l}">${sym(x[0])}</button>` : `<i class="${c}" role="img" aria-label="${l}">${x ? sym(x[0]) : ''}</i>`; }).join('')}<b>${a.length ? hits(a) : ''}</b></div>`;
  }).join('')}</div>`;
}
function facts(s) {
  const n = s.s.length, v = venue(s.venue), half = Math.floor(s.rounds / 2) * 5, a = [];
  a.push(['순 평균', n ? `${(hits(s.s) / n * 5).toFixed(1)}중` : '']);
  a.push(['몰기', `${molgi(s)}회`]);
  if (s.dan) {
    a.push(['승단 연습', `${s.dan}단 기준 ${DAN[s.dan]}중, ${hits(s.s) >= DAN[s.dan] ? '달성' : `${DAN[s.dan] - hits(s.s)}중 모자람`}`]);
    a.push(['3순마다', [0, 15, 30].filter(i => n > i).map(i => `${hits(s.s.slice(i, i + 15))}중`).join(', ')]);
  }
  if (n > 45) a.push(['9순까지', `${hits(s.s.slice(0, 45))}중 / 45시`]);
  if (n > half && half) a.push(['전반, 후반', `${pct(hits(s.s.slice(0, half)), half)}%, ${pct(hits(s.s.slice(half)), n - half)}%`]);
  const m = MISS.map(k => [k, s.s.filter(x => missOf(x) === k).length]).filter(x => x[1]).sort((x, y) => y[1] - x[1]);
  a.push(['빗나간 쪽', m.map(x => `${x[0]} ${x[1]}`).join(', ')]);
  a.push(['장소', s.venue], ['날씨', weatherText(s.w)], ['바람', windText(s.w, v) + (has(s.w?.wg) ? `, 돌풍 ${s.w.wg}m/s` : '')]);
  a.push(...(s.bow || s.arrow ? [['활', s.bow], ['화살', s.arrow]] : [['활과 화살', s.gear]]), ['표 위치', s.mark], ['오늘 바꾼 것', s.change], ['메모', s.note]);
  return a.filter(x => x[1]);
}
function markdown(s) {
  return `## ${s.date} ${s.venue} ${hits(s.s)}중/${s.s.length}시\n\n${facts(s).map(([k, v]) => `- ${k}: ${String(v).replace(/\n/g, ' ')}`).join('\n')}\n\n| 순 | 1 | 2 | 3 | 4 | 5 | 계 |\n|---|---|---|---|---|---|---|\n${roundsOf(s).map((r, i) => `| ${i + 1} | ${[0, 1, 2, 3, 4].map(j => r[j] ? r[j][0] ? 'Ⓥ' : '⊘' : '').join(' | ')} | ${hits(r)} |`).join('\n')}\n`;
}
function sheets() {
  const s = db.sess.find(x => x.id === open);
  if (!s) {
    $('head').innerHTML = `<div class="top"><span>시지</span></div><h1>${db.sess.length}<small>회 습사</small></h1>`;
    $('main').innerHTML = db.sess.length ? `<div class="pad"><div class="list">${db.sess.map(x => `<button data-o="${+x.id}"><span>${esc(nice(x.date))}<br><span class="sub">${esc(x.venue)}${x.dan ? `, 승단 ${+x.dan}단` : ''}${x.id === db.cur ? ', 쏘는 중' : ''} ${esc(windText(x.w))}</span></span><b>${hits(x.s)}<small class="sub"> / ${x.s.length}</small></b></button>`).join('')}</div></div>` : '<div class="pad"><p>아직 시지가 없습니다. 기록에서 습사를 시작하세요.</p></div>';
    $('main').firstChild.onclick = e => { const b = e.target.closest('[data-o]'); if (b) { open = +b.dataset.o; render(); } };
    return;
  }
  $('head').innerHTML = `<div class="top"><span>${esc(nice(s.date))}</span><span>${esc(s.venue)}</span></div><h1>${hits(s.s)}중 <small>/ ${s.s.length}시</small></h1>`;
  if (info) { $('main').innerHTML = form(s); return bindForm(s); }
  const spots = s.s.some(x => has(x[1]));
  $('main').innerHTML = `<div class="pad"><div class="row" style="justify-content:space-between"><button class="text" style="flex:none" data-a="back">목록</button><button class="text" style="flex:none" data-a="edit">${editing ? '고치기 끝' : '시지 고치기'}</button></div>
  ${editing ? '<p class="sub">고칠 화살을 누르면 그 순의 과녁이 열립니다.</p>' : ''}${sheetHtml(s, editing)}
  ${spreadHtml(s.s)}
  <dl>${facts(s).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
  ${spots ? `<svg class="map" viewBox="${VIEW}" role="img" aria-label="살이 떨어진 자리 모음">${board}${guide()}${dots(s.s)}</svg>` : ''}
  <button class="main wide" data-a="memo">아이폰 메모로 보내기</button>
  <div class="row"><button class="soft" data-a="info">날씨와 메모 고치기</button><button class="soft" data-a="copy">옵시디언용 복사</button></div>
  <button class="text" data-a="del">이 습사 지우기</button></div>`;
  $('main').firstChild.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.a;
    if (b.dataset.i) {
      if (db.cur && db.cur !== s.id) return toast('쏘는 중인 습사를 먼저 마치세요.');
      db.cur = s.id; vr = Math.floor(+b.dataset.i / 5); fix = +b.dataset.i; tab = 'rec'; open = null; editing = false; save(); return render();
    }
    if (a === 'back') { open = null; editing = false; render(); }
    if (a === 'edit') { editing = !editing; render(); }
    if (a === 'info') { info = true; render(); }
    if (a === 'memo') sendMemo(memoSheet(s));
    if (a === 'copy') { try { await navigator.clipboard.writeText(markdown(s)); toast('복사했습니다. 옵시디언 노트에 붙여 넣으세요.'); } catch { toast('복사하지 못했습니다.'); } }
    if (a === 'del') ask(`${nice(s.date)} 습사를 지울까요? 되돌릴 수 없습니다.`, '지우기', () => { db.sess = db.sess.filter(x => x !== s); if (db.cur === s.id) db.cur = null; open = null; save(); render(); });
  };
}

/* ---------- 통계 ---------- */
function hbars(rows) {
  const r = rows.filter(x => x[2]); if (!r.length) return '';
  const p = r.map(x => pct(x[1], x[2])), low = Math.min(...p), mark = r.length > 1 && low < Math.max(...p);
  return `<div class="hb">${r.map((x, i) => `<div class="${mark && p[i] === low ? 'low' : ''}"><span>${esc(x[0])}</span><u><i style="width:${p[i]}%"></i></u><em>${p[i]}%</em></div>`).join('')}</div>`;
}
function group(list, fn) {
  const m = new Map();
  for (const s of list) { const k = fn(s); if (!k) continue; const a = m.get(k) || [k, 0, 0]; a[1] += hits(s.s); a[2] += s.s.length; m.set(k, a); }
  return [...m.values()];
}
function stats() {
  const names = [...new Set(db.sess.map(s => s.venue))];
  if (filter && !names.includes(filter)) filter = '';
  const list = db.sess.filter(s => s.s.length && s.id !== db.cur && (!filter || s.venue === filter)), all = list.flatMap(s => s.s);
  $('head').innerHTML = `<div class="top"><span>순 평균</span><span>${list.length}회 습사</span></div><h1>${all.length ? (hits(all) / all.length * 5).toFixed(2) : '0'}중 <small>관중률 ${pct(hits(all), all.length)}%</small></h1>`;
  if (!list.length && !filter) { $('main').innerHTML = '<div class="pad"><p>습사를 한 번 마치면 통계가 나옵니다.</p></div>'; return; }
  const recent = list.slice(0, 10).reverse();
  const order = [0, 1, 2, 3, 4].map(i => { const a = all.length ? list.flatMap(s => s.s.filter((_, j) => j % 5 === i)) : []; return [`${i + 1}시`, hits(a), a.length]; });
  const block = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(b => { const a = list.flatMap(s => s.s.slice(b * 25, b * 25 + 25)); return [`${b * 5 + 1}~${b * 5 + 5}순`, hits(a), a.length]; });
  const wk = ['2m/s 미만', '2~4m/s', '4m/s 이상'];
  const wind = group(list, s => has(s.w?.ws) ? wk[s.w.ws < 2 ? 0 : s.w.ws < 4 ? 1 : 2] : '').sort((a, b) => wk.indexOf(a[0]) - wk.indexOf(b[0]));
  const rel = group(list, s => relWind(s.w, venue(s.venue)));
  const missed = all.map(missOf).filter(Boolean), cnt = k => missed.filter(m => m === k).length;
  const known = hits(all) + missed.length; // 방향을 아는 살
  const sum = (t, re) => [t, missed.filter(m => re.test(m)).length, known];
  const axis = [sum('넘음 모두', /넘음/), sum('짧음 모두', /짧음/), sum('앞남 모두', /^앞/), sum('뒤남 모두', /^뒤/)];
  // 통으로 간 살: 앞이나 뒤로 나지 않은 살. 관중, 통으로 넘음, 통으로 짧음. 방향을 모르는 빗나감은 뺀다
  const straight = list => { const h = hits(list), m = list.filter(x => missOf(x).startsWith('통')).length; return [h, h + m]; };
  const [sh, st] = straight(all);
  const tong = st ? `<p><b style="font-size:30px">${pct(sh, st)}%</b></p><p class="sub" style="margin-bottom:12px">통으로 간 ${st}시 가운데 ${sh}시 관중. 전체 ${known}시 가운데 ${pct(st, known)}%가 통으로 갔습니다.</p>${hbars([['관중', sh, st], ['통으로 넘음', cnt('통으로 넘음'), st], ['통으로 짧음', cnt('통으로 짧음'), st]]).replace(/class="low"/g, '')}` : '';
  const worst = MISS.map(k => [k, cnt(k)]).sort((a, b) => b[1] - a[1])[0];
  const rowsOf = db.hand === 'L' ? k => k.replace(/^[앞뒤]/, c => c === '앞' ? '뒤' : '앞') : k => k; // 그림과 좌우를 맞춘다
  const cells = [...MISS.slice(0, 4), '', ...MISS.slice(4)].map(k => {
    if (!k) return `<div class="c">관중<b>${pct(hits(all), known)}%</b>${hits(all)}시</div>`;
    const z = rowsOf(k), c = cnt(z), a = worst[1] ? c / worst[1] : 0;
    return `<div style="background:rgba(201,42,37,${(a * .85).toFixed(2)});color:${a > .6 ? '#fff' : 'var(--ink)'}">${z}<b>${pct(c, known)}%</b>${c}시</div>`;
  }).join('');
  const missHtml = known ? `<p style="margin-bottom:10px">${!missed.length ? '빗나간 살이 없습니다.' : `가장 많이 빗나간 쪽은 ${worst[0]}, 빗나간 ${missed.length}시 가운데 ${worst[1]}시입니다. 표의 %는 쏜 살 ${known}시를 기준으로 합니다.`}</p><div class="nine">${cells}</div><div style="height:14px"></div>${hbars(axis).replace(/class="low"/g, '')}<p class="sub" style="margin-top:8px">‘앞나고 짧음’은 앞남 모두와 짧음 모두에 함께 셉니다.</p>` : '';
  const bows = group(list, s => s.bow || s.gear), arrows = group(list, s => s.arrow), place = group(list, s => s.venue);
  const sec = (t, h) => h ? `<section><h2>${t}</h2>${h}</section>` : '';
  $('main').innerHTML = `<div class="pad"><label>습사 장소<select id="flt">${opt('', '모든 활터', filter)}${names.map(n => opt(n, n, filter)).join('')}</select></label>
  ${sec('최근 습사 관중률(%)', `<div class="bars">${recent.map((s, i) => { const p = pct(hits(s.s), s.s.length); return `<div class="${i === recent.length - 1 ? 'last' : ''}">${p}<i style="height:${p}px"></i>${+s.date.slice(5, 7)}/${+s.date.slice(8)}</div>`; }).join('')}</div>`)}
  ${sec('몇 시에 잘 맞나', hbars(order))}
  ${sec('뒤로 갈수록 어떤가', hbars(block))}
  ${sec('바람 세기별', hbars(wind))}
  ${sec('바람 방향별', hbars(rel))}
  ${sec('통으로 갔을 때 관중률', tong)}
  ${sec('어디로 빗나가나', missHtml)}
  ${all.some(x => has(x[1])) ? sec('살이 떨어진 자리', `<svg class="map" viewBox="${VIEW}" role="img" aria-label="살이 떨어진 자리 모음">${board}${guide()}${dots(all.slice(0, 1500))}</svg>`) : ''}
  ${bows.length > 1 ? sec('활별', hbars(bows)) : ''}${arrows.length > 1 ? sec('화살별', hbars(arrows)) : ''}${place.length > 1 ? sec('활터별', hbars(place)) : ''}
  <button class="main wide" id="memo">아이폰 메모로 보내기</button>
  <p class="sub">몰기 ${list.reduce((t, s) => t + molgi(s), 0)}회, 모두 ${all.length}시. 붉은 막대는 가장 낮은 항목입니다. 쏘는 중인 습사는 빠집니다.</p></div>`;
  $('memo').onclick = () => sendMemo(`활쏘기 통계 ${nice(today())} ${filter || '모든 활터'}
습사 ${list.length}회, ${all.length}시
관중률 ${pct(hits(all), all.length)}% (순 평균 ${all.length ? (hits(all) / all.length * 5).toFixed(2) : 0}중)
몰기 ${list.reduce((t, s) => t + molgi(s), 0)}회
${st ? `통으로 갔을 때 관중률 ${pct(sh, st)}% (${st}시 가운데 ${sh}시)\n` : ''}
${spreadText(all)}
${[['몇 시에 잘 맞나', order], ['뒤로 갈수록 어떤가', block], ['바람 세기별', wind], ['바람 방향별', rel], ['활별', bows], ['화살별', arrows], ['활터별', place]].map(([t, a]) => [t, a.filter(x => x[2])]).filter(x => x[1].length).map(([t, a]) => `${t}: ${a.map(x => `${x[0]} ${pct(x[1], x[2])}%`).join(', ')}`).join('\n')}`);
  $('flt').onchange = e => { filter = e.target.value; render(); };
}

/* ---------- 설정 ---------- */
function clean(j) { // 불러온 파일에서 아는 항목만 옮긴다
  if (!j || !Array.isArray(j.sess) || !Array.isArray(j.venues)) throw 0;
  const num = v => has(v) && Number.isFinite(+v) ? +v : null, str = v => String(v ?? '').slice(0, 2000);
  return {
    hand: j.hand === 'L' ? 'L' : 'R', bow: str(j.bow), arrow: str(j.arrow),
    bows: (Array.isArray(j.bows) ? j.bows : []).map(str).filter(Boolean), arrows: (Array.isArray(j.arrows) ? j.arrows : []).map(str).filter(Boolean),
    venues: j.venues.filter(v => v && v.n).map(v => ({ n: str(v.n), lat: num(v.lat), lon: num(v.lon), b: num(v.b) })),
    sess: j.sess.filter(s => s && num(s.id) && /^\d{4}-\d\d-\d\d$/.test(s.date) && Array.isArray(s.s)).map(s => {
      const shots = s.s.slice(0, 250).filter(Array.isArray).map(x => [x[0] ? 1 : 0, num(x[1]), num(x[2]), MISS.includes(oldMiss(x[3])) ? oldMiss(x[3]) : null]);
      return { id: +s.id, dan: DAN[s.dan] ? +s.dan : 0, date: s.date, venue: str(s.venue), rounds: Math.min(50, Math.max(1, Math.ceil(shots.length / 5), num(s.rounds) || 20)), bow: str(s.bow), arrow: str(s.arrow), gear: str(s.gear), mark: str(s.mark), change: str(s.change), note: str(s.note),
        w: s.w ? { t: str(s.w.t), sky: SKY.includes(s.w.sky) ? s.w.sky : null, temp: num(s.w.temp), rh: num(s.w.rh), p: num(s.w.p), ws: num(s.w.ws), wg: num(s.w.wg), wd: num(s.w.wd) } : null, s: shots };
    })
  };
}
function setMain(k, n) { db[k] = n; if (db.draft) db.draft[k] = n; }
const gearHtml = (k, l, t, ex) => `<section><h2>내 ${t}</h2>${db[l].map((n, i) => `<div class="own"><label><input type="radio" name="${k}" data-k="${k}" value="${i}"${db[k] === n ? ' checked' : ''}><span>${esc(n)}</span>${db[k] === n ? '<b>주력</b>' : ''}</label><button class="text" data-x="${k}" data-i="${i}" aria-label="${esc(n)} 빼기">빼기</button></div>`).join('')}
  <form class="row" data-g="${k}" style="margin-top:8px"><input id="new-${k}" placeholder="예: ${ex}" aria-label="새 ${t}"><button class="soft" style="flex:none">추가</button></form></section>`;
const LISTS = { bow: 'bows', arrow: 'arrows' };
function settings() {
  $('head').innerHTML = '<div class="top"><span>설정</span></div><h1>활과 활터</h1>';
  $('main').innerHTML = `<div class="pad">${gearHtml('bow', 'bows', '활', '개량궁 45파운드')}${gearHtml('arrow', 'arrows', '화살', '카본살 6돈')}
  <p class="sub">동그라미를 누르면 주력이 됩니다. 새 습사에는 주력이 먼저 들어갑니다.</p>
  <label>활 쏘는 손<select id="hand">${opt('R', '우궁 (앞이 오른쪽)', db.hand)}${opt('L', '좌궁 (앞이 왼쪽)', db.hand)}</select></label><section><h2>활터</h2><div style="display:grid;gap:14px">${db.venues.map((v, i) => `<div class="ven"><b>${esc(v.n)}</b>
  <span class="sub">${has(v.lat) ? `위치 ${+v.lat}, ${+v.lon}` : '위치가 아직 없습니다'}</span>
  <label>사대에서 과녁이 있는 쪽<select data-b="${i}">${dirOpts(v.b)}</select></label>
  <div class="row"><button class="soft" data-l="${i}">지금 위치로 저장</button><button class="soft" data-d="${i}">목록에서 빼기</button></div></div>`).join('')}</div></section>
  <p class="sub">전국 활터 ${RANGES.length}곳의 위치 자료: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 기여자</a></p>
  <section><h2>백업</h2><p class="sub" style="margin-bottom:12px">기록은 이 아이폰에만 있습니다. 한 달에 한 번은 파일로 내보내 두세요.</p>
  <div class="row"><button class="main" data-a="out">백업 내보내기</button><button class="soft" data-a="in">백업 불러오기</button></div>
  <input type="file" id="file" accept=".json,application/json" hidden></section></div>`;
  const root = $('main').firstChild;
  root.onchange = async e => {
    if (e.target.dataset.k) { const k = e.target.dataset.k; setMain(k, db[LISTS[k]][+e.target.value]); save(); render(); }
    if (e.target.id === 'hand') { db.hand = e.target.value; save(); }
    if (e.target.dataset.b) { db.venues[+e.target.dataset.b].b = e.target.value === '' ? null : +e.target.value; save(); }
    if (e.target.id === 'file' && e.target.files[0]) {
      try {
        const j = clean(JSON.parse(await e.target.files[0].text())), ids = new Set(db.sess.map(s => s.id)), add = j.sess.filter(s => !ids.has(s.id));
        broken = false;
        if (!db.sess.length) db.hand = j.hand;
        for (const [k, l] of [['bow', 'bows'], ['arrow', 'arrows']]) { db[l] = [...new Set([...db[l], ...j[l]])]; if (!db[k] && db[l].includes(j[k])) setMain(k, j[k]); }
        db.sess = [...db.sess, ...add].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
        for (const v of j.venues) { const o = venue(v.n); if (!o) db.venues.push(v); else for (const k of ['lat', 'lon', 'b']) if (!has(o[k])) o[k] = v[k]; }
        save(); render(); toast(`습사 ${add.length}회를 불러왔습니다.`);
      } catch { toast('이 앱의 백업 파일이 아닙니다.'); }
    }
  };
  root.onsubmit = e => {
    e.preventDefault();
    const k = e.target.dataset.g, l = LISTS[k], n = $(`new-${k}`).value.trim();
    if (!n) return toast('이름을 적으세요.');
    if (db[l].includes(n)) return toast('이미 있는 이름입니다.');
    db[l].push(n); if (!db[k]) setMain(k, n);
    save(); const y = $('main').scrollTop; render(); $('main').scrollTop = y;
  };
  root.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.x) {
      const k = b.dataset.x, l = LISTS[k], n = db[l][+b.dataset.i];
      ask(`${n}을(를) 목록에서 뺄까요? 지난 시지에는 그대로 남습니다.`, '빼기', () => {
        db[l] = db[l].filter(x => x !== n);
        if (db[k] === n) setMain(k, db[l][0] || ''); else if (db.draft?.[k] === n) db.draft[k] = db[k];
        save(); render();
      });
    }
    if (b.dataset.a === 'in') $('file').click();
    if (b.dataset.l) { b.disabled = true; b.textContent = '찾는 중'; try { await locate(db.venues[+b.dataset.l]); toast('활터 위치를 저장했습니다.'); } catch (x) { toast(x.message); } if (tab === 'set') render(); }
    if (b.dataset.d) { const v = db.venues[+b.dataset.d]; ask(`${v.n}을(를) 목록에서 뺄까요? 지난 시지는 남습니다.`, '빼기', () => { db.venues = db.venues.filter(x => x !== v); if (db.draft?.venue === v.n) db.draft = null; save(); render(); }); }
    if (b.dataset.a === 'out') {
      const file = new File([JSON.stringify({ v: 1, hand: db.hand, bows: db.bows, arrows: db.arrows, bow: db.bow, arrow: db.arrow, venues: db.venues, sess: db.sess })], `활쏘기기록-${today()}.json`, { type: 'application/json' });
      try {
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
      } catch (x) { if (x.name !== 'AbortError') toast('내보내지 못했습니다.'); }
    }
  };
}

function render() {
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (tab === 'sheet') return sheets();
  if (tab === 'stat') return stats();
  if (tab === 'set') return settings();
  const s = cur();
  if (s && !info) return shoot(s);
  if (!s) { db.draft = db.draft || newDraft(); if (!db.draft.s && db.draft.day !== today()) { db.draft.day = db.draft.date = today(); db.draft.w = null; db.draft.bow = db.bow; db.draft.arrow = db.arrow; db.draft.auto = db.draft.picked = false; } }
  if (!s) for (const k of ['bow', 'arrow']) db.draft[k] ??= db[k];
  $('head').innerHTML = s ? `<div class="top"><span>${esc(s.venue)}</span></div><h1>습사 정보</h1>` : `<div class="top"><span>${esc(nice(today()))}</span></div><div class="title"><h1>오늘 습사</h1><select id="mode" aria-label="연습 모드">${opt(0, '습사용', db.draft.dan || 0)}${Object.keys(DAN).map(d => opt(d, `승단용 ${d}단`, db.draft.dan)).join('')}</select></div>${db.draft.dan ? `<p class="gear">${db.draft.dan}단 기준 ${DAN[db.draft.dan]}중 / ${DAN_ROUNDS}순</p>` : ''}<p class="gear">${gearOf(db) ? `주력 ${esc(gearOf(db))}` : '설정에서 주력 활과 화살을 등록하세요'}</p>`;
  if (!s) $('mode').onchange = e => {
    const o = db.draft, d = +e.target.value;
    if (d) o.rounds = DAN_ROUNDS; else if (o.dan) o.rounds = newDraft().rounds;
    o.dan = d; save(); render();
  };
  $('main').innerHTML = form(s || db.draft, !s); bindForm(s || db.draft, !s);
  if (!s && !db.draft.auto) findPlace(db.draft);
}
$('nav').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; open = vr = fix = null; info = editing = false; render(); $('main').scrollTop = 0; };
render();
if (broken) toast('저장된 기록을 읽지 못했습니다. 설정에서 백업을 불러오세요.');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
