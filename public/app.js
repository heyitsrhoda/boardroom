// Boardroom front end. Talks only to this site's /api, never to OpenRouter directly.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const AIS = ['ChatGPT', 'Claude', 'Gemini', 'Grok', 'Kimi'];
const ICONS = {
  mk: '<path d="M3 11v2a1 1 0 0 0 1 1h2l6 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M16 9a3 3 0 0 1 0 6"/><path d="M19 6a7 7 0 0 1 0 12"/>',
  fi: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5"/><path d="M12 6.5v11"/>',
  cv: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  ch: '<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z"/><path d="M12 8v4"/><path d="M12 15.5v.5"/>',
  re: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
};
const ADV = [
  { role: 'Marketing Advisor', short: 'Marketing', k: 'mk', def: 'ChatGPT', line: 'Turns your idea into a message people notice.' },
  { role: 'Finance Advisor', short: 'Finance', k: 'fi', def: 'Claude', line: 'Works through costs, margins and the math, step by step.' },
  { role: 'Customer Voice', short: 'Customer', k: 'cv', def: 'Gemini', line: 'Speaks as your customer would.' },
  { role: 'Challenger', short: 'Challenger', k: 'ch', def: 'Grok', line: 'Says the hard thing nobody else will.' },
  { role: 'Researcher', short: 'Researcher', k: 're', def: 'Kimi', line: 'Checks the live web for what similar businesses have done.' },
];
const A = r => ADV.find(a => a.role === r);
const VERDICT = { 'Yes': ['Yes', 'var(--go)'], 'No': ['No', 'var(--no)'], 'Yes with changes': ['Yes, with changes', 'var(--chg)'] };
const av = a => `<div class="av" style="background:var(--${a.k})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[a.k]}</svg></div>`;
const BOARD = '<div class="av board">Bd</div>';
const tm = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const when = t => { const d = new Date(t), n = new Date(); if (d.toDateString() === n.toDateString()) return tm(t); const y = new Date(n); y.setDate(n.getDate() - 1); return d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
const dayLabel = t => { const w = when(t); return w.includes(':') ? 'Today' : w; };
const SENS = /(?:\d[ -]?){12,19}|\b\d{3}-\d{2}-\d{4}\b/;

// ---------- storage ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let chats = load('br-chats', []);
let profile = load('br-profile', { biz: '', type: '' });
let aiMap = { ...Object.fromEntries(ADV.map(a => [a.role, a.def])), ...load('br-ai', {}) };
for (const a of ADV) if (!AIS.includes(aiMap[a.role])) aiMap[a.role] = a.def;
const saveChats = () => store('br-chats', chats.map(c => ({ ...c, messages: c.messages.filter(m => m.k !== 'typing' && m.k !== 'err') })));

let cur = null, busy = false, qtext = '', openDD = null, picked = new Set(ADV.map(a => a.role)), live = false, config = { models: {}, contact: '' };
const openSet = new Set(), seen = new Set();
const chat = () => chats.find(c => c.id === cur);
const rise = (m, k) => { const key = cur + m.at + k; const r = live && !seen.has(key); seen.add(key); return r ? ' rise' : ''; };

// Preview mode: with no server (or no API key) the board gives sample answers, clearly labelled.
let demo = false;
fetch('/api/config').then(r => r.json()).then(c => {
  config = c; demo = !c.ready;
  if (c.contact) { const a = $('#contact'); a.href = 'mailto:' + c.contact; a.hidden = false; }
  render();
}).catch(() => { demo = true; render(); });

const SAMPLE = {
  'Marketing Advisor': ['Frame it as a better product, not a higher price.', 'Pair the change with something people can see, like a new name or a sign about your ingredients. Customers accept about a 10–20% rise when they understand why.'],
  'Finance Advisor': ['The math works if you keep at least 80% of sales.', 'Say you sell 120 a day: a $1 rise is about $120 more a day before any drop-off. Even if 15% of buyers stop, you still come out ahead each month.'],
  'Customer Voice': ['I’d grumble, but I’d still come back.', 'If it still tastes this good I’ll pay a bit more. Just don’t surprise me at the register: tell me first.'],
  'Challenger': ['What if your regulars quietly go elsewhere?', 'Nobody complains, they just stop coming. Watch your morning regulars for two weeks before you call this a win.'],
  'Researcher': ['Similar shops charge about $4.50 to $5.50.', 'Comparable independent shops in big cities usually price their signature item about 10–25% above chains, and most raise prices in small steps.'],
};
async function fake(path, b) {
  await wait(path === 'advisor' ? 700 + Math.random() * 900 : 700);
  if (path === 'clarify') return { questions: ['Roughly how many do you sell on a typical day?', 'What do the closest competitors charge?'] };
  if (path === 'advisor') { const [headline, answer] = SAMPLE[b.role]; return { headline, answer, sources: [] }; }
  if (path === 'rebuttal') { const t = b.answers.find(a => a.role === 'Finance Advisor')?.role || b.answers[0].role; return { target: t, rebuttal: 'That number assumes nobody walks away. If your best regulars leave, you lose more than the price rise brings in.' }; }
  if (path === 'response') return { text: 'Fair. So start smaller, track sales daily for two weeks, and only go further if they hold.' };
  if (path === 'verdict') return { verdict: 'Yes with changes', confidence: 72, summary: 'Go ahead, but in a smaller step and with a clear reason customers can see.', pros: ['Covers rising costs', 'Customers value quality'], cons: ['Regulars may drift away', 'Competitors are cheaper'], plan: ['Raise the price by half the amount first', 'Tell customers why with a small sign', 'Review daily sales after two weeks'], note: 'You care about doing this right, and that shows.' };
}

async function api(path, body) {
  if (demo) return fake(path, body);
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}

// ---------- sidebar ----------
function renderSide() {
  const q = qtext.toLowerCase();
  const list = chats.filter(c => !q || (c.title + ' ' + (c.biz || '')).toLowerCase().includes(q));
  $('#hist').innerHTML = list.length
    ? list.map(c => `<button class="hi${c.id === cur ? ' on' : ''}" data-c="${esc(c.id)}" title="${esc(c.title)}"><b>${esc(c.title)}</b><time>${when(c.at)}</time></button>`).join('')
    : `<p class="empty">${q ? 'No matches.' : 'Your decisions will appear here.'}</p>`;
  $('#board').innerHTML = ADV.map(a => {
    const ai = aiMap[a.role], op = openDD === a.role;
    return `<div class="br${op ? ' open' : ''}"><button type="button" class="brb" data-dd="${esc(a.role)}" aria-expanded="${op}">${av(a)}<b>${a.role}</b><span class="ai">${ai}</span><svg class="chev" width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>${op ? `<label class="pw">Powered by<select data-for="${esc(a.role)}"${busy ? ' disabled title="You can change this when the meeting finishes"' : ''}>${AIS.map(n => `<option value="${n}"${n === ai ? ' selected' : ''}>${n}${n === a.def ? ' · Recommended' : ''}</option>`).join('')}</select></label>` : ''}</div>`;
  }).join('');
  $('#aireset').disabled = busy;
  const b = chat()?.biz || profile.biz;
  const ini = (b || 'You').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  $('#me').innerHTML = `<div class="av board">${esc(ini)}</div><div><b>${esc(b || 'Your business')}</b><small>Owner</small></div>`;
}

// ---------- home ----------
const SEATS = [['mk', 170, 125], ['fi', 290, 125], ['cv', 170, 355], ['re', 290, 355], ['ch', 400, 240]];
function home() {
  return `<div class="wrap">
  <section class="hero"><div><h2>Big decisions?<br>Ask your board.</h2>
    <p>Five AI advisors weigh in on your business decision. You make the call.</p>
    <button class="btn" type="button" data-go="ask">Ask the Board</button></div>
    <div class="htab"><svg viewBox="95 50 370 380" role="img" aria-label="Your board: five advisors around one table">
      <rect x="120" y="200" width="220" height="80" rx="40" fill="#E9B062"/>
      ${SEATS.map(([k, x, y]) => `<circle class="seat" cx="${x}" cy="${y}" r="36" style="fill:var(--${k})"><title>${ADV.find(a => a.k === k).role}</title></circle>`).join('')}
    </svg></div></section>

  <section class="card" id="ask">
    <h3>Tell the board about it</h3>
    <label for="dec">What decision do you need help with?<textarea class="t" id="dec" maxlength="1000" placeholder="e.g. I run a bakery in Brooklyn. Should I raise my croissant price from $4 to $5?"></textarea></label>
    <div class="f2"><label for="biz"><span>Business name <span class="opt">(optional)</span></span><input class="t" id="biz" maxlength="80" value="${esc(profile.biz)}" autocomplete="organization"></label>
    <label for="typ"><span>Type of business <span class="opt">(optional)</span></span><input class="t" id="typ" maxlength="120" value="${esc(profile.type)}" placeholder="e.g. Coffee shop in Austin"></label></div>
    <div class="row"><h3 style="font-size:22px">Who's in the meeting?</h3><span class="count" id="count">${picked.size} of 5 advisors</span></div>
    <div class="pick">${ADV.map(a => { const on = picked.has(a.role); return `<button type="button" class="pk${on ? '' : ' off'}" data-pk="${esc(a.role)}" aria-pressed="${on}">${av(a)}<span>${a.role}<small>${aiMap[a.role]}</small></span></button>`; }).join('')}</div>
    <p class="err" id="werr" hidden></p>
    <div class="row"><button class="link" type="button" id="ex">Try an example</button></div>
    <button class="btn" type="button" id="askb" style="width:100%">Ask the board</button>
  </section>

  <section class="sec" id="how"><h3>How it works</h3><div class="steps">
    <div><b>1</b>Tell the board your decision. Add your business if you like.</div>
    <div><b>2</b>The board asks a few quick questions, then five advisors, each a different AI, debate it.</div>
    <div><b>3</b>Get a clear verdict, the reasons on both sides and a 3-step plan.</div></div></section>

  <section class="sec"><h3>Meet your board</h3><div class="meet">${ADV.map(a => `<div class="mc">${av(a)}<h4>${a.role}</h4><span class="pill">${aiMap[a.role]}</span><p>${a.line}</p></div>`).join('')}</div></section>

  <section class="tag"><h3>Five leading AIs on one board, for one subscription.</h3><p>You choose which AI powers each advisor.</p></section>
  <footer class="site">Boardroom — every small business deserves a board. Your board. Your call.${config.contact ? ` <a href="mailto:${esc(config.contact)}">${esc(config.contact)}</a>` : ''}<br>© ${new Date().getFullYear()} Boardroom</footer>
  </div>`;
}

// ---------- thread ----------
function renderMsg(m, i) {
  if (m.k === 'user') return `<div class="you"><p${m.skip ? ' class="sk"' : ''}>${esc(m.text)}</p><small>${tm(m.at)}</small></div>`;
  if (m.k === 'ask') return `<div class="msg${rise(m, 'ask')}">${BOARD}<div><div class="who">Boardroom<time>${tm(m.at)}</time></div><div class="bub"><div>Before the board meets, a few quick questions:</div><ol class="qs">${m.qs.map(q => `<li>${esc(q)}</li>`).join('')}</ol><div class="hint">Answer them in one reply, or tap “Skip, just decide”.</div></div></div></div>`;
  if (m.k === 'adv') {
    const a = A(m.role); const op = openSet.has(cur + ':' + i);
    const body = m.bad ? `<div class="bub bad">This advisor couldn't answer this time.</div>`
      : m.head ? `<div class="bub"><div class="hd">${esc(m.head)}</div><div class="more"${op ? '' : ' hidden'}>${esc(m.text)}</div>${m.sources?.length ? `<div class="src"${op ? '' : ' hidden'}>Searched the web:<ul>${m.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a></li>`).join('')}</ul></div>` : ''}<button class="rm" type="button" data-rm="${i}" aria-expanded="${op}">${op ? 'Show less' : 'Read more'}</button></div>`
      : `<div class="bub${m.label ? ' deb' : ''}">${esc(m.text)}</div>`;
    return `<div class="msg${rise(m, m.role + (m.label || ''))}">${av(a)}<div><div class="who">${a.role}${m.label ? `<span class="lbl">${esc(m.label)}</span>` : ''}<span class="pb">Powered by ${esc(m.ai)}</span><time>${tm(m.at)}</time></div>${body}</div></div>`;
  }
  if (m.k === 'verdict') {
    const [word, col] = VERDICT[m.verdict] || VERDICT['Yes with changes'];
    return `<div class="msg${rise(m, 'v')}">${BOARD}<div><div class="who">Board verdict<time>${tm(m.at)}</time></div><div class="ver">
      <div class="w" style="color:${col}">${word}</div>
      <div><div class="meter"><i style="width:${m.confidence}%"></i></div><small style="font-weight:600">${m.confidence}% confident</small></div>
      <div>${esc(m.summary)}</div>
      ${m.pros.length || m.cons.length ? `<div class="pc"><div><b>Reasons to do it</b><ul>${m.pros.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div><div><b>Reasons to be careful</b><ul>${m.cons.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div></div>` : ''}
      <div style="font-weight:600">Your 3-step action plan</div>
      <ol>${m.plan.map(s => `<li><span>${esc(s)}</span></li>`).join('')}</ol>
      ${m.note ? `<p class="enc">${esc(m.note)}</p>` : ''}
      <div class="by">Decided by your board of ${m.n} AI${m.n === 1 ? '' : 's'}.</div></div></div></div>`;
  }
  if (m.k === 'typing') { const a = A(m.role); return `<div class="msg">${a ? av(a) : BOARD}<div><div class="who">${a ? a.role : 'Boardroom'}</div><div class="bub dots"><span></span><span></span><span></span><em>${m.text || 'typing…'}</em></div></div></div>`; }
  if (m.k === 'err') return `<div class="msg">${BOARD}<div><div class="who">Boardroom</div><div class="bub" style="color:var(--no)">${esc(m.text)}</div></div></div>`;
  return '';
}

function render() {
  renderSide();
  const c = chat();
  const view = $('#view');
  if (!c) {
    view.innerHTML = home();
    $('#htitle').textContent = 'My Board';
    $('#hsub').textContent = ADV.map(a => a.short).join(' · ');
    $('#foot').hidden = true;
    $('#topask').hidden = false;
    return;
  }
  let h = `<div class="thread">${demo ? '<p class="demo">Preview: these are sample answers. The real AIs answer when Boardroom runs with an OpenRouter key.</p>' : ''}`, last = '';
  c.messages.forEach((m, i) => { const d = dayLabel(m.at || Date.now()); if (d !== last) { h += `<div class="day">${d}</div>`; last = d; } h += renderMsg(m, i); });
  view.innerHTML = h + '</div>';
  view.scrollTop = view.scrollHeight;
  $('#htitle').textContent = c.title.length > 70 ? c.title.slice(0, 70) + '…' : c.title;
  $('#hsub').textContent = [c.biz, c.type].filter(Boolean).join(' · ') || 'Your board';
  $('#topask').hidden = true;
  const ask = c.stage === 'clarify';
  $('#foot').hidden = busy || !(ask || c.stage === 'done');
  $('#skipb').hidden = !ask;
  $('#msg').placeholder = ask ? 'Type your answers here…' : 'Ask the board a follow-up question…';
  $('#sendb').disabled = busy;
}

// ---------- the meeting ----------
const transcript = c => c.messages.filter(m => !['typing', 'err'].includes(m.k) && !m.bad).slice(-16).map(m =>
  m.k === 'ask' ? `Board's follow-up questions: ${m.qs.map((q, i) => `${i + 1}) ${q}`).join(' ')}`
  : m.k === 'user' ? (m.skip ? 'Owner: (skipped the questions: decide with what you have)' : `Owner: ${m.text}`)
  : m.k === 'adv' ? `${m.role}${m.label ? ' (' + m.label + ')' : ''}: ${m.text}`
  : m.k === 'verdict' ? `Board verdict: ${m.verdict} (${m.confidence}%). ${m.summary}` : '').filter(Boolean).join('\n');
const ctx = c => ({ biz: c.biz, type: c.type, transcript: transcript(c) });
const typing = (c, role, text) => { c.messages = c.messages.filter(m => m.k !== 'typing'); if (role !== undefined) c.messages.push({ k: 'typing', role, text }); };

async function send(skip) {
  if (busy) return;
  let c = chat();
  const dec = $('#dec');
  const text = skip === true ? '' : (c ? $('#msg').value : dec?.value || '').trim();
  if (skip !== true && !text) { if (!c) { const w = $('#werr'); w.hidden = false; w.textContent = 'Tell the board your decision first.'; dec?.focus(); } return; }
  if (SENS.test(text)) { const msg = 'That looks like a card, account or ID number. Leave it out: the board never needs those.'; if (!c) { const w = $('#werr'); w.hidden = false; w.textContent = msg; } else { c.messages.push({ k: 'err', text: msg, at: Date.now() }); render(); } return; }
  if (!c) {
    const biz = $('#biz').value.trim(), type = $('#typ').value.trim();
    if (biz || type) { profile = { biz: biz || profile.biz, type: type || profile.type }; store('br-profile', profile); }
    c = { id: Date.now().toString(36), at: Date.now(), title: text, biz, type, members: ADV.map(a => a.role).filter(r => picked.has(r)), messages: [], stage: '' };
    chats.unshift(c); cur = c.id; history.replaceState(null, '', '#c-' + c.id);
  }
  $('#msg').value = ''; grow();
  c.messages = c.messages.filter(m => m.k !== 'err');
  c.messages.push(skip === true ? { k: 'user', skip: true, text: 'Skip, just decide', at: Date.now() } : { k: 'user', text, at: Date.now() });
  c.at = Date.now();
  if (!c.stage) return clarify(c);
  c.stage = 'meeting';
  return meet(c);
}

async function clarify(c) {
  busy = true; live = true; typing(c, null, 'Getting the board ready…'); render();
  try {
    const { questions } = await api('clarify', { decision: c.title, biz: c.biz, type: c.type });
    typing(c);
    if (questions.length) { c.messages.push({ k: 'ask', qs: questions, at: Date.now() }); c.stage = 'clarify'; }
    else { c.stage = 'meeting'; busy = false; return meet(c); }
  } catch (e) { typing(c); c.stage = 'clarify'; c.messages.push({ k: 'err', text: e.message, at: Date.now() }); }
  saveChats(); busy = false; render(); live = false;
  if (c.stage === 'clarify') $('#msg').focus();
}

async function meet(c) {
  busy = true; live = true;
  const members = c.members?.length ? c.members : ADV.map(a => a.role);
  const base = ctx(c);
  typing(c, null, `${members.length} advisor${members.length > 1 ? 's are' : ' is'} thinking…`); render();
  try {
    // 1. every advisor answers at the same time, each on its own AI
    const results = await Promise.all(members.map(role => {
      const ai = aiMap[role];
      return api('advisor', { role, ai, ...base })
        .then(r => ({ k: 'adv', role, ai, head: r.headline, text: r.answer, sources: r.sources || [] }))
        .catch(() => ({ k: 'adv', role, ai, bad: true }));
    }));
    typing(c);
    for (const m of results) { m.at = Date.now(); c.messages.push(m); render(); await wait(350); }
    const ok = results.filter(m => !m.bad);
    if (!ok.length) throw new Error('The board couldn’t answer right now. Check your OpenRouter key and credits, then try again.');

    // 2. the Challenger pushes back, and the advisor it challenged responds
    const ch = ok.find(m => m.role === 'Challenger');
    if (ch && ok.length > 1) {
      typing(c, 'Challenger', 'pushing back…'); render();
      try {
        const answers = ok.map(m => ({ role: m.role, answer: m.text }));
        const r = await api('rebuttal', { ai: aiMap.Challenger, ...ctx(c), answers });
        typing(c);
        if (r.rebuttal && r.target) {
          c.messages.push({ k: 'adv', role: 'Challenger', ai: aiMap.Challenger, label: 'Rebuttal', text: r.rebuttal, at: Date.now() });
          typing(c, r.target, 'responding…'); render();
          const resp = await api('response', { role: r.target, ai: aiMap[r.target], rebuttal: r.rebuttal, ...ctx(c) }).catch(() => null);
          typing(c);
          if (resp?.text) c.messages.push({ k: 'adv', role: r.target, ai: aiMap[r.target], label: 'Response', text: resp.text, at: Date.now() });
        }
      } catch { typing(c); }
    }

    // 3. the verdict
    typing(c, null, 'The board is deciding…'); render();
    const v = await api('verdict', ctx(c));
    typing(c);
    c.messages.push({ k: 'verdict', ...v, n: new Set(ok.map(m => m.ai)).size, at: Date.now() });
    c.stage = 'done';
  } catch (e) {
    typing(c); c.stage = 'done'; c.messages.push({ k: 'err', text: e.message, at: Date.now() });
  }
  saveChats(); busy = false; render(); live = false;
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- events ----------
const grow = () => { const t = $('#msg'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 180) + 'px'; };
const closeSide = () => { $('#side').classList.remove('open'); $('#shade').classList.remove('open'); };
function open(id, scrollTo) {
  if (busy) return;
  if (!id) picked = new Set(ADV.map(a => a.role));
  cur = id; history.replaceState(null, '', id ? '#c-' + id : location.pathname);
  closeSide(); render();
  if (scrollTo) requestAnimationFrame(() => document.getElementById(scrollTo)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}
function toast(t) { const el = $('#toast'); el.textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => (el.textContent = ''), 2600); }

$('#newb').onclick = () => open(null, 'ask');
$('#howb').onclick = () => open(null, 'how');
$('#topask').onclick = () => { $('#ask')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#dec')?.focus({ preventScroll: true }); };
$('#q').oninput = e => { qtext = e.target.value; renderSide(); };
$('#hist').onclick = e => { const b = e.target.closest('[data-c]'); if (b) open(b.dataset.c); };
$('#board').onclick = e => { const d = e.target.closest('[data-dd]'); if (d) { openDD = openDD === d.dataset.dd ? null : d.dataset.dd; renderSide(); } };
$('#board').onchange = e => {
  const s = e.target.closest('select[data-for]'); if (!s || busy) return;
  aiMap[s.dataset.for] = s.value; store('br-ai', aiMap);
  toast(`${s.dataset.for} now uses ${s.value}`);
  if (!chat()) render(); else renderSide();
};
$('#aireset').onclick = () => { if (busy) return; aiMap = Object.fromEntries(ADV.map(a => [a.role, a.def])); store('br-ai', aiMap); openDD = null; toast('Board reset to recommended'); render(); };
$('#menu').onclick = () => { $('#side').classList.add('open'); $('#shade').classList.add('open'); };
$('#shade').onclick = closeSide;
$('#comp').onsubmit = e => { e.preventDefault(); send(); };
$('#skipb').onclick = () => send(true);
$('#msg').addEventListener('input', grow);
$('#msg').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$('#view').addEventListener('click', e => {
  if (e.target.closest('[data-go="ask"]')) return $('#topask').click();
  if (e.target.id === 'askb') return send();
  if (e.target.id === 'ex') { $('#dec').value = 'I run a bakery in Brooklyn. Should I raise my croissant price from $4 to $5?'; $('#biz').value = 'Sunrise Bakery'; $('#typ').value = 'Bakery in Brooklyn'; $('#werr').hidden = true; return; }
  const pk = e.target.closest('[data-pk]');
  if (pk) {
    const r = pk.dataset.pk, w = $('#werr');
    if (picked.has(r)) { if (picked.size === 1) { w.hidden = false; w.textContent = 'Keep at least one advisor in the meeting.'; return; } picked.delete(r); } else picked.add(r);
    w.hidden = true; pk.classList.toggle('off', !picked.has(r)); pk.setAttribute('aria-pressed', picked.has(r)); $('#count').textContent = `${picked.size} of 5 advisors`;
    return;
  }
  const rm = e.target.closest('[data-rm]');
  if (rm) {
    const k = cur + ':' + rm.dataset.rm, op = !openSet.has(k);
    op ? openSet.add(k) : openSet.delete(k);
    rm.parentElement.querySelectorAll('.more,.src').forEach(x => (x.hidden = !op));
    rm.textContent = op ? 'Show less' : 'Read more'; rm.setAttribute('aria-expanded', op);
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSide(); if (openDD) { openDD = null; renderSide(); } } });

const h = location.hash.match(/^#c-(.+)$/);
if (h && chats.some(c => c.id === h[1])) cur = h[1];
render();
