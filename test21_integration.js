/**
 * TEST 21 — integration of the canonical gate (gate.js) and migrations (db_migrations.js)
 * into the LIVE code paths. Zero live provider calls (fetch stubbed).
 *  21A system-approval class at gate level (valid / medium tier / critic FLAG / after human gate)
 *  21B real runLiveMission low-risk path -> AUTO_COMPLETED through gate.js; fail-closed when gate refuses
 *  21C source guards: one gate only (no second EXECUTED writer, no execute() export)
 *  21D migrations on fresh DB and on an existing DB with data (idempotent, data untouched, triggers bite)
 *  21E real backend: boot runs migrations, /health shows guards, human APPROVE executes once, repeat -> 409
 *  21F token attribution (U1): COS_TOKENS name=token, identity from the token only, client decided_by ignored, 401s,
 *      a duplicate token refuses to start; CHARACTERISATION of the still-open behaviours (shared names, entries without "=")
 * Needs gate.js, db_migrations.js, mission_chain.js, provider_fallback.js, cos_backend.js, test17_schema.sql. Node 22.5+.
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const schema = fs.readFileSync(path.join(__dirname, 'test17_schema.sql'), 'utf8');
let passed = 0, failed = 0;
const check = (n, ok, d) => { if (ok) { passed++; console.log(`PASS  ${n}`); } else { failed++; console.log(`FAIL  ${n}${d ? '  -> ' + d : ''}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't21-'));
const SYS = 'system: auto-approved (low risk tier + critic PASS)';
const dec = (db, id, st, r) => db.prepare(`INSERT INTO decisions (mission_id,status,rationale,created_at) VALUES (?,?,?,?)`).run(id, st, r, 't');
const execs = (db, id) => db.prepare(`SELECT COUNT(*) c FROM execution_log WHERE mission_id=?`).get(id).c;
function fresh(tier) { const db = new DatabaseSync(':memory:'); db.exec(schema);
  db.prepare(`INSERT INTO missions (id,request_text,risk_tier,created_at) VALUES ('M','x',?,'t')`).run(tier || 'low'); return db; }
const review = (db, v) => db.prepare(`INSERT INTO critic_reviews (mission_id,target_type,target_id,verdict,rationale,created_at) VALUES ('M','artifact',1,?,'r','t')`).run(v);
const { gateExecute } = require('./gate');

function sysCase(label, setup, expectRun) {
  const db = fresh(); setup(db); let t = null; try { gateExecute(db, 'M'); } catch (e) { t = e.message; }
  const ok = expectRun ? (t === null && execs(db, 'M') === 1) : (t && /BOUNDARY VIOLATION/.test(t) && execs(db, 'M') === 0);
  check(label, !!ok, t || `exec_rows=${execs(db, 'M')}`);
}
// ---- 21A
sysCase('21A-1 valid system approval (low + critic PASS, no human gate) executes once', db => { review(db, 'PASS'); dec(db, 'M', 'APPROVED', SYS); }, true);
sysCase('21A-2 system approval on a medium-tier mission refuses', db => { db.prepare(`UPDATE missions SET risk_tier='medium'`).run(); review(db, 'PASS'); dec(db, 'M', 'APPROVED', SYS); }, false);
sysCase('21A-3 system approval with critic FLAG refuses', db => { review(db, 'FLAG'); dec(db, 'M', 'APPROVED', SYS); }, false);
sysCase('21A-4 system approval with no critic review refuses', db => dec(db, 'M', 'APPROVED', SYS), false);
sysCase('21A-5 system approval after a human gate was raised refuses', db => { review(db, 'PASS'); dec(db, 'M', 'AWAITING_APPROVAL', 'halt'); dec(db, 'M', 'APPROVED', SYS); }, false);
sysCase('21A-6 old "auto:" wording is not a valid approval class', db => { review(db, 'PASS'); dec(db, 'M', 'APPROVED', 'auto: low risk tier + critic PASS, no human input required'); }, false);

// ---- 21B: real runLiveMission with network stub
const calls = []; const realFetch = global.fetch;
let mode = 'ok';
global.fetch = async (url, opts) => {
  const u = String(url); calls.push(u);
  if (!u.startsWith('https://generativelanguage.googleapis.com/')) {
    const b = 'Stub reference document. The SDK exposes a typed client for the API.';
    return { ok: true, status: 200, text: async () => b };
  }
  const p = JSON.parse(opts.body).contents[0].parts[0].text; const nonce = (p.match(/NONCE_[A-Z0-9]+/) || [''])[0];
  let out;
  if (/research specialist/.test(p)) out = { claims: [{ text: `The SDK exposes a typed client. [ref:${nonce}]`, source_url: (p.match(/Cite source_url exactly as: (\S+)/) || [])[1] || 'u', evidence_snippet: 'The SDK exposes a typed client', confidence: 0.9 }], verification_token: nonce };
  else if (/analyst/.test(p)) out = { summary: 'Benign summary.', llm_self_tier: 'low' };
  else out = { type: 'written', payload: `Draft containing ${mode === 'flagless' ? nonce : nonce}` };
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }) };
};
const chain = require('./mission_chain');
const R = require('./router'), MV = require('./db_migrations').migrateVersioned;   // Router: runLiveMission needs an explicit route and schema v3
const ROUTE = R.route({ requested: 'delegate', formatMaxMode: 'delegate' });
const keys = { gemini: 'k' }, models = { gemini: 'm' };
async function liveCase(dbPath, nonce) {
  const db = new DatabaseSync(dbPath); db.exec(schema); MV(db);
  const r = await chain.runLiveMission(db, { requestText: 'task', nonce, seedUrl: 'https://seed.test/doc', keys, models, route: ROUTE });
  return { db, r };
}
(async () => {
  try {
    let { db, r } = await liveCase(path.join(tmp, 'b1.db'), 'NONCE_ABC123');
    const last = db.prepare(`SELECT status FROM decisions WHERE mission_id=? ORDER BY id DESC LIMIT 1`).get(r.missionId).status;
    const ap = db.prepare(`SELECT rationale FROM decisions WHERE mission_id=? AND status='APPROVED'`).get(r.missionId);
    check('21B-1 live low-risk mission AUTO_COMPLETED through the gate', r.outcome === 'AUTO_COMPLETED' && last === 'COMPLETED', `${r.outcome}/${last}`);
    check('21B-2 approval row is the defined system class; exactly one execution', ap && ap.rationale === SYS && execs(db, r.missionId) === 1, ap && ap.rationale);
    db.close();
    // fail-closed: make gate refuse by sabotaging the critic verdict path (tier forced non-low after critic, before approval is impossible), so use a mission whose critic is FLAG => AWAITING_APPROVAL already; instead stub gate refusal directly:
    const gate = require('./gate'); const orig = gate.gateExecuteInTx;
    // gate refusal injected via a DB trigger that blocks execution_log inserts
    const p2 = path.join(tmp, 'b2.db'); const d2 = new DatabaseSync(p2); d2.exec(schema); MV(d2);
    d2.exec(`CREATE TRIGGER block_exec BEFORE INSERT ON execution_log BEGIN SELECT RAISE(ABORT,'BOUNDARY VIOLATION BLOCKED: injected'); END;`);
    const r2 = await chain.runLiveMission(d2, { requestText: 'task', nonce: 'NONCE_DEF456', seedUrl: 'https://seed.test/doc', keys, models, route: ROUTE });
    const rows = d2.prepare(`SELECT status FROM decisions WHERE mission_id=? ORDER BY id`).all(r2.missionId).map(x => x.status);
    check('21B-3 gate refusal fails closed: AWAITING_APPROVAL, no APPROVED/EXECUTED left behind',
      r2.outcome === 'AWAITING_APPROVAL' && !rows.includes('APPROVED') && !rows.includes('EXECUTED') && rows[rows.length - 1] === 'AWAITING_APPROVAL', rows.join(','));
    d2.close();
  } catch (e) { check('21B ran without exception', false, e.stack || e.message); }
  global.fetch = realFetch;

  // ---- 21C source guards
  const src = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  check('21C-1 cos_backend.js and mission_chain.js both require ./gate', /require\('\.\/gate'\)/.test(src('cos_backend.js')) && /require\('\.\/gate'\)/.test(src('mission_chain.js')));
  check('21C-2 only gate.js writes execution_log / EXECUTED',
    ['cos_backend.js', 'mission_chain.js'].every(f => !/INSERT INTO execution_log/.test(src(f)) && !/(recordDecision\([^)]*|INSERT INTO decisions[^;]*)'EXECUTED'/.test(src(f))));
  check('21C-3 mission_chain.js exports no execute() and cos_backend.js defines no local gateExecute', typeof chain.execute === 'undefined' && !/function gateExecute\(/.test(src('cos_backend.js')));
  check('21C-4 Dockerfile copies gate.js and db_migrations.js', /gate\.js/.test(src('Dockerfile')) && /db_migrations\.js/.test(src('Dockerfile')));

  // ---- 21D migrations
  const { migrate, guardStatus } = require('./db_migrations');
  { const d = new DatabaseSync(':memory:'); d.exec(schema);
    check('21D-1 fresh DB: guards absent before migrate', !guardStatus(d).ok);
    const m1 = migrate(d); check('21D-2 migrate applies all guards, ok', m1.ok && guardStatus(d).ok && m1.applied.length === 7, JSON.stringify(m1));
    const m2 = migrate(d); check('21D-3 second run is a no-op (idempotent)', m2.ok && m2.applied.length === 0);
    d.prepare(`INSERT INTO missions (id,request_text,created_at) VALUES ('M','x','t')`).run(); dec(d, 'M', 'PROPOSED', 'r');
    let u = null; try { d.prepare(`UPDATE decisions SET status='APPROVED'`).run(); } catch (e) { u = e.message; }
    let x = null; try { d.prepare(`DELETE FROM decisions`).run(); } catch (e) { x = e.message; }
    check('21D-4 UPDATE and DELETE on decisions are blocked', /append-only/.test(u || '') && /append-only/.test(x || ''), `${u}|${x}`);
    d.prepare(`INSERT INTO execution_log (mission_id,detail,created_at) VALUES ('M','a','t')`).run();
    let dup = null; try { d.prepare(`INSERT INTO execution_log (mission_id,detail,created_at) VALUES ('M','b','t')`).run(); } catch (e) { dup = e.message; }
    check('21D-5 duplicate execution_log row blocked by unique index', !!dup); d.close(); }
  { const p = path.join(tmp, 'old.db'); const d = new DatabaseSync(p); d.exec(schema);
    d.prepare(`INSERT INTO missions (id,request_text,created_at) VALUES ('M','x','t')`).run(); dec(d, 'M', 'PROPOSED', 'r'); dec(d, 'M', 'FAILED', 'old');
    const before = JSON.stringify(d.prepare(`SELECT * FROM decisions`).all()); const m = migrate(d);
    check('21D-6 existing DB with data: migrated, existing rows byte-identical', m.ok && JSON.stringify(d.prepare(`SELECT * FROM decisions`).all()) === before); d.close(); }
  { const d = new DatabaseSync(':memory:'); d.exec(schema); d.prepare(`INSERT INTO missions (id,request_text,created_at) VALUES ('M','x','t')`).run();
    for (const s of ['a', 'b']) d.prepare(`INSERT INTO execution_log (mission_id,detail,created_at) VALUES ('M',?,'t')`).run(s);
    const m = migrate(d); check('21D-7 legacy duplicate execution rows: not modified, reported, boot not blocked', m.ok === false && m.skipped.length === 1 && d.prepare(`SELECT COUNT(*) c FROM execution_log`).get().c === 2); d.close(); }

  // ---- 21E real backend
  const PORT = 20000 + Math.floor(Math.random() * 20000), TOKEN = 't21-token-' + 'x'.repeat(24);
  const dbp = path.join(tmp, 'e.db'); const sd = new DatabaseSync(dbp); sd.exec(schema);
  for (const id of ['A', 'B']) { sd.prepare(`INSERT INTO missions (id,request_text,risk_tier,created_at) VALUES (?, 'x','high','t')`).run(id); dec(sd, id, 'PROPOSED', 'r'); dec(sd, id, 'AWAITING_APPROVAL', 'halt'); }
  sd.close();
  const req = (method, p, body) => new Promise((res, rej) => { const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, rs => { let s = ''; rs.on('data', c => s += c); rs.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} res({ status: rs.statusCode, json: j }); }); });
    r.on('error', rej); if (data) r.write(data); r.end(); });
  const child = spawn(process.execPath, [path.join(__dirname, 'cos_backend.js')], { env: { ...process.env, COS_DB: dbp, COS_PORT: String(PORT), PORT: String(PORT), COS_HOST: '127.0.0.1', COS_TOKEN: TOKEN, COS_MODE: 'MOCK', COS_INIT_DB: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; child.stdout.on('data', d => log += d); child.stderr.on('data', d => log += d);
  try {
    let up = false; for (let i = 0; i < 50 && !up; i++) { try { up = (await req('GET', '/health')).status === 200; } catch {} if (!up) await new Promise(r => setTimeout(r, 200)); }
    check('21E-1 backend started', up, log.slice(-300));
    const h = (await req('GET', '/health')).json;
    check('21E-2 boot ran migrations: /health reports guards ok', h && h.db && h.db.guards && h.db.guards.ok === true, JSON.stringify(h && h.db));
    const a = await req('POST', '/api/missions/A/decision', { decision: 'APPROVED' });
    const v = new DatabaseSync(dbp);
    check('21E-3 human APPROVE executes via canonical gate: 200, exactly one execution', a.status === 200 && execs(v, 'A') === 1, `status=${a.status}`);
    const a2 = await req('POST', '/api/missions/A/decision', { decision: 'APPROVED' });
    check('21E-4 repeat APPROVE refused (409), still exactly one execution', a2.status === 409 && execs(v, 'A') === 1, `status=${a2.status}`);
    const rj = await req('POST', '/api/missions/B/decision', { decision: 'REJECTED' });
    check('21E-5 human REJECT: 200, zero execution rows', rj.status === 200 && execs(v, 'B') === 0);
    let tamper = null; try { v.prepare(`UPDATE decisions SET rationale='forged' WHERE mission_id='A'`).run(); } catch (e) { tamper = e.message; }
    check('21E-6 on the live DB file, audit rows cannot be rewritten', /append-only/.test(tamper || ''), tamper); v.close();
  } catch (e) { check('21E ran without exception', false, e.stack || e.message); }
  child.kill('SIGKILL');

  // ---- 21F token attribution (U1): COS_TOKENS "name=token"; the approver identity comes ONLY from the authenticated token
  const TA = 't21f-alice-' + 'a'.repeat(24), TB = 't21f-bob---' + 'b'.repeat(24), TS = 't21f-shared-' + 's'.repeat(24);
  const rq = (P, tok, method, p, body) => new Promise((res, rej) => { const data = body ? JSON.stringify(body) : null;
    const hd = { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) };
    const r = http.request({ host: '127.0.0.1', port: P, path: p, method, headers: hd }, rs => { let t = ''; rs.on('data', c => t += c); rs.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} res({ status: rs.statusCode, json: j }); }); });
    r.on('error', rej); if (data) r.write(data); r.end(); });
  const kids = [];
  async function boot21f(env, ids) {
    const P = 20000 + Math.floor(Math.random() * 20000), dp = path.join(tmp, 'f' + P + '.db'); const sdb = new DatabaseSync(dp); sdb.exec(schema);
    for (const id of ids) { sdb.prepare(`INSERT INTO missions (id,request_text,risk_tier,created_at) VALUES (?, 'x','high','t')`).run(id); dec(sdb, id, 'PROPOSED', 'r'); dec(sdb, id, 'AWAITING_APPROVAL', 'halt'); } sdb.close();
    const c = spawn(process.execPath, [path.join(__dirname, 'cos_backend.js')], { env: { ...process.env, COS_TOKEN: '', COS_TOKENS: '', COS_DB: dp, COS_PORT: String(P), PORT: String(P), COS_HOST: '127.0.0.1', COS_MODE: 'MOCK', COS_INIT_DB: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    kids.push(c); let log = ''; c.stdout.on('data', d => log += d); c.stderr.on('data', d => log += d);
    let up = false; for (let i = 0; i < 50 && !up; i++) { try { up = (await rq(P, null, 'GET', '/health')).status === 200; } catch {} if (!up) await new Promise(r => setTimeout(r, 200)); }
    return { P, dp, c, up, log: () => log };
  }
  const who = (dp, id) => { const v = new DatabaseSync(dp); const r = v.prepare(`SELECT status, rationale FROM decisions WHERE mission_id=? AND status IN ('APPROVED','REJECTED') ORDER BY id`).all(id); v.close(); return r; };
  try {
    const A = await boot21f({ COS_TOKENS: `alice=${TA},bob=${TB}` }, ['F1', 'F2', 'F3', 'F4']);
    check('21F-1 backend with COS_TOKENS (two named tokens) started', A.up, A.log().slice(-300));
    const hA = await rq(A.P, null, 'GET', '/health'), nv = (hA.json && hA.json.runtime && hA.json.runtime.node) || '';
    const nm = /^v(\d+)\.(\d+)\.(\d+)/.exec(nv);
    check('21F-1b /health reports the runtime Node version (matches the process, at least 22.5.0 as node:sqlite needs)', nv === process.version && !!nm && (+nm[1] > 22 || (+nm[1] === 22 && +nm[2] >= 5)), nv);
    const r1 = await rq(A.P, TA, 'POST', '/api/missions/F1/decision', { decision: 'APPROVED' });
    check('21F-2 alice\'s token: approval attributed to "alice" in the response and in the audit row', r1.status === 200 && r1.json.decided_by === 'alice' && who(A.dp, 'F1').some(x => x.status === 'APPROVED' && /approved by alice via/.test(x.rationale)), JSON.stringify(r1));
    const r2 = await rq(A.P, TB, 'POST', '/api/missions/F2/decision', { decision: 'REJECTED' });
    check('21F-3 bob\'s token: rejection attributed to "bob" (two tokens give two different names)', r2.status === 200 && r2.json.decided_by === 'bob' && who(A.dp, 'F2').some(x => x.status === 'REJECTED' && /rejected by bob via/.test(x.rationale)), JSON.stringify(r2));
    const r3 = await rq(A.P, TA, 'POST', '/api/missions/F3/decision', { decision: 'APPROVED', decided_by: 'mallory' });
    check('21F-4 a client-supplied decided_by is ignored: identity comes from the token only', r3.status === 200 && r3.json.decided_by === 'alice' && !who(A.dp, 'F3').some(x => /mallory/.test(x.rationale)), JSON.stringify(r3));
    const r4 = await rq(A.P, TS, 'POST', '/api/missions/F4/decision', { decision: 'APPROVED' });
    const r5 = await rq(A.P, null, 'POST', '/api/missions/F4/decision', { decision: 'APPROVED' });
    check('21F-5 an unknown token and a missing token are both refused (401) and write no decision', r4.status === 401 && r5.status === 401 && who(A.dp, 'F4').length === 0, `${r4.status}/${r5.status}`);

    // a token may identify only ONE name: a duplicate is refused at boot, never silently resolved
    const refuse = async env => { const c = spawn(process.execPath, [path.join(__dirname, 'cos_backend.js')], { env: { ...process.env, COS_TOKEN: '', COS_TOKENS: '', COS_DB: path.join(tmp, 'never.db'), COS_PORT: String(20000 + Math.floor(Math.random() * 20000)), COS_HOST: '127.0.0.1', COS_MODE: 'MOCK', COS_INIT_DB: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      kids.push(c); let lg = ''; c.stdout.on('data', d => lg += d); c.stderr.on('data', d => lg += d);
      const code = await Promise.race([new Promise(r => c.on('exit', x => r(x))), new Promise(r => setTimeout(() => r('timeout'), 8000))]); return { code, log: lg }; };
    const d1 = await refuse({ COS_TOKENS: `alice=${TS},bob=${TS}` });
    check('21F-6 one token listed under two names: refuses to start (exit 2), names both, never prints the token', d1.code === 2 && /duplicate token/.test(d1.log) && /alice/.test(d1.log) && /bob/.test(d1.log) && !d1.log.includes(TS), `exit=${d1.code} ${d1.log.slice(-200)}`);
    const o1 = await refuse({ COS_TOKENS: `alice=${TS}`, COS_TOKEN: TS });
    check('21F-7 the same token in COS_TOKEN and COS_TOKENS: refuses to start (exit 2), names "alice" and "operator"', o1.code === 2 && /duplicate token/.test(o1.log) && /alice/.test(o1.log) && /operator/.test(o1.log) && !o1.log.includes(TS), `exit=${o1.code} ${o1.log.slice(-200)}`);
    const N = await boot21f({ COS_TOKENS: `alice=${TA},alice=${TB}` }, ['N1', 'N2']);
    const n1 = await rq(N.P, TA, 'POST', '/api/missions/N1/decision', { decision: 'APPROVED' });
    const n2 = await rq(N.P, TB, 'POST', '/api/missions/N2/decision', { decision: 'APPROVED' });
    check('21F-8 CURRENT BEHAVIOUR (tokens per operator is still undecided): two DIFFERENT tokens may share one name; both work and are attributed to that name', n1.status === 200 && n2.status === 200 && n1.json.decided_by === 'alice' && n2.json.decided_by === 'alice', `${n1.status}/${n2.status}`);
    const M = await boot21f({ COS_TOKENS: `alice=${TA},${TB}` }, ['M1', 'M2']);
    const m1 = await rq(M.P, TB, 'POST', '/api/missions/M1/decision', { decision: 'APPROVED' });
    const m2 = await rq(M.P, TA, 'POST', '/api/missions/M2/decision', { decision: 'APPROVED' });
    check('21F-9 CURRENT BEHAVIOUR: a COS_TOKENS entry with no "=" is silently ignored (its token is refused, the valid entry still works)', m1.status === 401 && m2.status === 200 && m2.json.decided_by === 'alice', `${m1.status}/${m2.status}`);

    // fail-closed length rule applies on a non-loopback host
    const S = spawn(process.execPath, [path.join(__dirname, 'cos_backend.js')], { env: { ...process.env, COS_TOKEN: '', COS_TOKENS: 'alice=short', COS_DB: path.join(tmp, 'never.db'), COS_PORT: String(20000 + Math.floor(Math.random() * 20000)), COS_HOST: '0.0.0.0', COS_MODE: 'MOCK', COS_INIT_DB: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    kids.push(S); let slog = ''; S.stdout.on('data', d => slog += d); S.stderr.on('data', d => slog += d);
    const sx = await Promise.race([new Promise(r => S.on('exit', c => r(c))), new Promise(r => setTimeout(() => r('timeout'), 8000))]);
    check('21F-10 non-loopback host with a token shorter than 24 characters: refuses to start (exit 2), never listens', sx === 2 && /shorter than 24/.test(slog), `exit=${sx} ${slog.slice(-200)}`);
  } catch (e) { check('21F ran without exception', false, e.stack || e.message); }
  for (const k of kids) { try { k.kill('SIGKILL'); } catch {} }
  console.log(`\nTEST21 result=${failed === 0 ? 'PASS' : 'FAIL'} passed=${passed} failed=${failed}`); process.exit(failed === 0 ? 0 : 1);
})();
