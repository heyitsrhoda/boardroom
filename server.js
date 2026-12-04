// Boardroom server: serves the app and talks to OpenRouter so the API key never reaches the browser.
// Needs Node 18+ and no packages. Run: node server.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');

// ---------- .env (optional) ----------
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const KEY = process.env.OPENROUTER_API_KEY || '';
const PORT = Number(process.env.PORT || 3000);
const API_BASE = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
const SITE_URL = process.env.SITE_URL || 'http://localhost:' + PORT;
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || '';

// ---------- the AIs ----------
// Each AI is picked automatically: the newest matching model on OpenRouter.
// Set MODEL_CHATGPT, MODEL_CLAUDE, ... in .env to pin a specific model instead.
const PROVIDERS = {
  ChatGPT: { env: 'MODEL_CHATGPT', fallback: 'openai/gpt-5.2', match: /^openai\/gpt-\d/, skip: /mini|nano|oss|audio|image|search|codex|realtime|pro|instruct|chat-latest|deep-research/ },
  Claude:  { env: 'MODEL_CLAUDE',  fallback: 'anthropic/claude-sonnet-5.5', match: /^anthropic\/claude-sonnet/, skip: /batch/ },
  Gemini:  { env: 'MODEL_GEMINI',  fallback: 'google/gemini-2.5-pro', match: /^google\/gemini-\d/, skip: /lite|image|embed|tts|live|audio/ },
  Grok:    { env: 'MODEL_GROK',    fallback: 'x-ai/grok-4.1-fast', match: /^x-ai\/grok-\d/, skip: /image|vision|mini|code/ },
  Kimi:    { env: 'MODEL_KIMI',    fallback: 'moonshotai/kimi-k2', match: /^moonshotai\/kimi-/, skip: /vl|dev|free/ },
};
const MODELS = Object.fromEntries(Object.entries(PROVIDERS).map(([n, p]) => [n, process.env[p.env] || p.fallback]));

async function resolveModels() {
  try {
    const r = await fetch(API_BASE + '/models', { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('status ' + r.status);
    const list = (await r.json()).data || [];
    for (const [name, p] of Object.entries(PROVIDERS)) {
      if (process.env[p.env]) continue;
      const best = list
        .filter(m => m.id && !m.id.startsWith('~') && !m.id.includes(':') && p.match.test(m.id) && !p.skip.test(m.id))
        .sort((a, b) => (b.created || 0) - (a.created || 0))[0];
      if (best) MODELS[name] = best.id;
    }
  } catch (e) {
    console.warn('Could not load the OpenRouter model list, using fallback models:', e.message);
  }
  console.log('Board models:', MODELS);
}

// ---------- the advisors ----------
const ADVISORS = {
  'Marketing Advisor': 'Background: 15 years building brands for local cafés, shops and restaurants. Focus: positioning, messaging, how customers will notice and talk about it.',
  'Finance Advisor': 'Background: a former small business accountant who knows margins and cash flow. Focus: costs, revenue impact and rough math, step by step.',
  'Customer Voice': 'Background: a loyal, budget-conscious regular customer. Speak in the first person as that customer.',
  'Challenger': 'Background: a seasoned investor who has seen many small businesses fail. Focus: the strongest case against, the biggest risk and the hard questions.',
  'Researcher': 'Background: a market analyst who tracks industry trends, prices and competitors. Focus: benchmarks and what similar businesses have done. Use the web results you are given and say "about" for estimates.',
};
const SAFE = 'Never ask the owner for bank details, passwords or personal ID numbers.';

// ---------- OpenRouter ----------
async function chat({ ai, system, prompt, web = false, maxTokens = 900 }) {
  if (!KEY) throw httpError(503, 'The board needs an OpenRouter API key. Add OPENROUTER_API_KEY to your .env file.');
  const body = {
    model: MODELS[ai],
    messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
    max_tokens: maxTokens,
    temperature: 0.7,
  };
  if (web) body.plugins = [{ id: 'web', max_results: 3 }];
  const send = b => fetch(API_BASE + '/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'HTTP-Referer': SITE_URL, 'X-Title': 'Boardroom' },
    body: JSON.stringify(b),
    signal: AbortSignal.timeout(90000),
  });
  let r = await send(body);
  if (!r.ok && web) { delete body.plugins; r = await send(body); } // web search unavailable: answer without it
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    console.error(`OpenRouter ${r.status} for ${MODELS[ai]}: ${t.slice(0, 300)}`);
    throw httpError(502, `${ai} couldn't answer right now.`);
  }
  const j = await r.json();
  const msg = j.choices?.[0]?.message || {};
  const text = typeof msg.content === 'string' ? msg.content : (msg.content || []).map(p => p.text || '').join('');
  const sources = (msg.annotations || [])
    .filter(a => a.type === 'url_citation' && a.url_citation?.url)
    .map(a => ({ url: a.url_citation.url, title: a.url_citation.title || a.url_citation.url }))
    .filter((s, i, arr) => /^https?:\/\//.test(s.url) && arr.findIndex(x => x.url === s.url) === i)
    .slice(0, 3);
  return { text: text.trim(), sources, model: j.model || MODELS[ai] };
}

function parseJSON(text) {
  const t = String(text).replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

// ---------- request helpers ----------
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
const str = (v, max) => String(v ?? '').slice(0, max);
const isAI = v => Object.hasOwn(MODELS, v);
const isRole = v => Object.hasOwn(ADVISORS, v);
const context = b => `Business name: ${str(b.biz, 80) || 'not given'}\nType of business: ${str(b.type, 120) || 'not given'}\n\nConversation so far:\n${str(b.transcript, 8000)}`;

// ---------- endpoints ----------
const routes = {
  async clarify(b) {
    const { text } = await chat({
      ai: 'Claude',
      system: 'You help a small business owner prepare for their advisory board. ' + SAFE,
      prompt: `Business name: ${str(b.biz, 80) || 'not given'}\nType of business: ${str(b.type, 120) || 'not given'}\nTheir message: ${str(b.decision, 1000)}\n\nWrite 2 or 3 short, friendly follow-up questions (each under 15 words) whose answers would most change the board's advice. Don't ask for anything they already said.\nReply with only JSON: {"questions":["...","..."]}`,
      maxTokens: 400,
    });
    const qs = (parseJSON(text)?.questions || []).map(q => str(q, 200).trim()).filter(Boolean).slice(0, 3);
    return { questions: qs };
  },

  async advisor(b) {
    if (!isRole(b.role) || !isAI(b.ai)) throw httpError(400, 'Unknown advisor or AI.');
    const r = await chat({
      ai: b.ai,
      web: b.role === 'Researcher',
      system: `You are the ${b.role} on a small business owner's advisory board. ${ADVISORS[b.role]} Answer in character, specific and practical. ${SAFE}`,
      prompt: `${context(b)}\n\nGive your view on the owner's latest message.\nReply with only JSON: {"headline":"your main point in one sentence under 15 words","answer":"at most 3 sentences, with concrete numbers or examples where useful"}`,
    });
    const j = parseJSON(r.text);
    const answer = str(j?.answer || r.text, 1200).trim();
    const headline = str(j?.headline || answer.split(/(?<=[.!?])\s/)[0], 200).trim();
    return { headline, answer, sources: r.sources, model: r.model };
  },

  async rebuttal(b) {
    if (!isAI(b.ai)) throw httpError(400, 'Unknown AI.');
    const others = (Array.isArray(b.answers) ? b.answers : []).filter(a => isRole(a.role) && a.role !== 'Challenger').slice(0, 4);
    if (!others.length) return { target: null, rebuttal: '' };
    const r = await chat({
      ai: b.ai,
      system: `You are the Challenger on a small business owner's advisory board. ${ADVISORS.Challenger} ${SAFE}`,
      prompt: `${context(b)}\n\nThe other advisors said:\n${others.map(a => `- ${a.role}: ${str(a.answer, 600)}`).join('\n')}\n\nPick the weakest point among their answers and challenge it in 2 sentences.\nReply with only JSON: {"target":"the advisor you are challenging, exactly one of: ${others.map(a => a.role).join(', ')}","rebuttal":"..."}`,
      maxTokens: 500,
    });
    const j = parseJSON(r.text) || {};
    const target = others.some(a => a.role === j.target) ? j.target : others[0].role;
    return { target, rebuttal: str(j.rebuttal || r.text, 800).trim(), model: r.model };
  },

  async response(b) {
    if (!isRole(b.role) || !isAI(b.ai)) throw httpError(400, 'Unknown advisor or AI.');
    const r = await chat({
      ai: b.ai,
      system: `You are the ${b.role} on a small business owner's advisory board. ${ADVISORS[b.role]} ${SAFE}`,
      prompt: `${context(b)}\n\nThe Challenger just pushed back on you: "${str(b.rebuttal, 800)}"\nRespond in 1 or 2 sentences: concede what's fair and defend what still holds.\nReply with only JSON: {"text":"..."}`,
      maxTokens: 400,
    });
    return { text: str(parseJSON(r.text)?.text || r.text, 800).trim(), model: r.model };
  },

  async verdict(b) {
    const { text } = await chat({
      ai: 'Claude',
      system: 'You chair a small business advisory board and write its final decision. Base it only on the advisors\' views. ' + SAFE,
      prompt: `${context(b)}\n\nWrite the board's verdict on the owner's idea or decision, taking the whole discussion into account.\nReply with only JSON: {"verdict":"exactly one of: Yes, No, Yes with changes","confidence":0-100,"summary":"one sentence","pros":["2-3 short reasons to do it, each under 12 words"],"cons":["2-3 short reasons to be careful, each under 12 words"],"plan":["3 short, concrete steps"],"note":"one warm, encouraging sentence for the owner"}`,
      maxTokens: 900,
    });
    const j = parseJSON(text);
    if (!j) throw httpError(502, 'The board gave an unclear answer. Try again.');
    const v = ['Yes', 'No', 'Yes with changes'].find(x => x.toLowerCase() === String(j.verdict).toLowerCase().replace(',', '')) || 'Yes with changes';
    const arr = (x, n) => (Array.isArray(x) ? x : []).map(s => str(s, 200)).filter(Boolean).slice(0, n);
    return {
      verdict: v,
      confidence: Math.max(0, Math.min(100, Math.round(Number(j.confidence) || 0))),
      summary: str(j.summary, 400), pros: arr(j.pros, 3), cons: arr(j.cons, 3), plan: arr(j.plan, 3), note: str(j.note, 300),
    };
  },
};

// ---------- tiny rate limit (per IP, in memory) ----------
const hits = new Map();
function limited(ip) {
  const now = Date.now(), win = 10 * 60 * 1000, max = Number(process.env.RATE_LIMIT || 120);
  const arr = (hits.get(ip) || []).filter(t => now - t < win);
  arr.push(now); hits.set(ip, arr);
  return arr.length > max;
}

// ---------- server ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/config' && req.method === 'GET') {
      return json(res, 200, { models: MODELS, contact: CONTACT_EMAIL, ready: Boolean(KEY) });
    }
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5);
      if (req.method !== 'POST' || !Object.hasOwn(routes, name)) return json(res, 404, { error: 'Not found.' });
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return json(res, 429, { error: 'The board is busy. Wait a few minutes and try again.' });
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 64000) return json(res, 413, { error: 'That message is too long.' }); }
      let body;
      try { body = JSON.parse(raw || '{}'); } catch { return json(res, 400, { error: 'Bad request.' }); }
      return json(res, 200, await routes[name](body));
    }
    // static files
    let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (!p || p.endsWith('/')) p += 'index.html';
    const file = join(PUBLIC, p);
    if (!file.startsWith(PUBLIC)) return json(res, 403, { error: 'Forbidden.' });
    const data = await readFile(file).catch(() => null);
    if (!data) { const index = await readFile(join(PUBLIC, 'index.html')); res.writeHead(200, { 'Content-Type': TYPES['.html'] }); return res.end(index); }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (!e.status) console.error(e);
    json(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong. Try again.' });
  }
});

await resolveModels();
server.listen(PORT, () => console.log(`Boardroom running at http://localhost:${PORT}`));
