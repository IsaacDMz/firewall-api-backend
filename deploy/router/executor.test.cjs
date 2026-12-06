// Real Bash, jq and flock; simulated HTTP and iptables. No root, sockets or real rules.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const source = fs.readFileSync(path.join(__dirname, 'labguard-firewall'), 'utf8');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labguard-executor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['lock', 'config']) fs.mkdirSync(path.join(dir, name), { mode: 0o700 });
  const write = (name, text, mode = 0o600) => fs.writeFileSync(path.join(dir, name), text, { mode });
  write('config/api-url', 'https://api.internal:3443/api/internal/firewall\n');
  write('config/service-header', `Authorization: Bearer ${'s'.repeat(64)}\n`);
  write('config/ca.pem', 'test-only CA placeholder');
  write('database.json', JSON.stringify(Object.fromEntries([1, 2, 3, 4, 5].map(id => [id, { id, subnet: `10.${id}.0.0/24`, authorized: true }]))));
  write('state.json', JSON.stringify({ chain: false, jump: false, rules: [] }));
  write('events', '');
  const executable = (name, body) => write(name, `#!${process.execPath}\n${body}`, 0o700);
  executable('curl', `
const fs = require('node:fs'), p = require('node:path');
const dir = process.env.FIXTURE, args = process.argv.slice(2);
fs.appendFileSync(p.join(dir, 'events'), JSON.stringify({ tool: 'curl', args })+'\\n');
if (process.env.CURL_ERROR) process.exit(Number(process.env.CURL_ERROR));
if (process.env.CURL_DELAY) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,Number(process.env.CURL_DELAY));
const id = args.at(-1).split('/').at(-1), db = JSON.parse(fs.readFileSync(p.join(dir, 'database.json')));
if (!(id in db)) process.exit(22);
fs.writeFileSync(args[args.indexOf('--output')+1], process.env.RESPONSE ?? JSON.stringify(db[id]));
fs.appendFileSync(p.join(dir, 'events'), JSON.stringify({ tool: 'curl-finished' })+'\\n');
process.stdout.write(process.env.HTTP_STATUS ?? '200');
`);
  executable('iptables', `
const fs = require('node:fs'), p = require('node:path');
const dir = process.env.FIXTURE, args = process.argv.slice(2);
if (args[0] !== '-w' || args[1] !== '5') process.exit(70);
args.splice(0,2);
fs.appendFileSync(p.join(dir, 'events'), JSON.stringify({ tool: 'iptables', args })+'\\n');
const filename = p.join(dir, 'state.json'), s = JSON.parse(fs.readFileSync(filename));
const [op, chain, ...rule] = args;
if (op === '-nL') process.exit(s.chain ? 0 : 1);
if (op === '-N') s.chain = true;
if (op === '-C') process.exit(chain === 'FORWARD' ? (s.jump ? 0 : 1) : (s.rules.some(r=>JSON.stringify(r)===JSON.stringify(rule)) ? 0 : 1));
if (op === '-I') s.jump = true;
if (op === '-A') s.rules.push(rule);
if (op === '-D') { const i=s.rules.findIndex(r=>JSON.stringify(r)===JSON.stringify(rule)); if(i<0) process.exit(1); s.rules.splice(i,1); }
if (op === '-S') console.log(chain === 'FORWARD' ? '-P FORWARD ACCEPT' : '-N LAB_GUARD');
fs.writeFileSync(filename, JSON.stringify(s));
`);
  // Only relocate fixed system paths and ownership expectations in the TEST COPY.
  // The installed source has no environment overrides for privileged executables/config.
  const script = source.replaceAll('/usr/sbin/iptables', `${dir}/iptables`)
    .replaceAll('/usr/bin/curl', `${dir}/curl`).replaceAll('/run/labguard', `${dir}/lock`)
    .replaceAll('/etc/labguard', `${dir}/config`).replaceAll(') == 0 ]]', `) == ${process.getuid()} ]]`);
  write('firewall', script, 0o700);
  executable('sudo', `
const { spawnSync } = require('node:child_process');
if (process.argv[2] !== '-n' || process.argv[3] !== '/usr/local/sbin/labguard-firewall') process.exit(126);
const result = spawnSync('/bin/bash', [process.env.FIXTURE+'/firewall', ...process.argv.slice(4)], { env: process.env, stdio: 'inherit' });
process.exit(result.status ?? 1);
`);
  write('gateway', fs.readFileSync(path.join(__dirname, 'labguard-ssh-gateway'), 'utf8')
    .replaceAll('exec /usr/bin/sudo', `exec ${dir}/sudo`), 0o700);
  const env = extra => ({ ...process.env, FIXTURE: dir, ...extra });
  const run = (args, extra) => spawnSync('/bin/bash', [path.join(dir, 'firewall'), ...args], { env: env(extra), encoding: 'utf8' });
  const asyncRun = (args, extra) => new Promise((resolve, reject) => {
    const child = spawn('/bin/bash', [path.join(dir, 'firewall'), ...args], { env: env(extra) });
    let stderr = ''; child.stderr.on('data', data => { stderr += data });
    child.on('error', reject); child.on('close', status => resolve({ status, stderr }));
  });
  const gateway = command => spawnSync('/bin/bash', [path.join(dir, 'gateway')], { env: env({ SSH_ORIGINAL_COMMAND: command }), encoding: 'utf8' });
  const events = () => fs.readFileSync(path.join(dir, 'events'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const state = () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json')));
  return { dir, write, run, asyncRun, gateway, events, state };
}
const args = (id = 5, action = 'block') => [action, `10.${id}.0.0/24`, `${id}`, 'eth0'];
function ok(result) { assert.equal(result.status, 0, result.stderr) }

for (const id of [1, 2, 3, 4, 5]) test(`lab ${id}: block, idempotence and exact unblock`, t => {
  const f = fixture(t);
  ok(f.run(args(id))); ok(f.run(args(id)));
  assert.equal(f.state().rules.length, 1);
  ok(f.run(args(id, 'unblock')));
  assert.equal(f.state().rules.length, 0);
  const requests = f.events().filter(e => e.tool === 'curl');
  assert.equal(requests.length, 3);
  assert.ok(requests[0].args.includes('--cacert'));
  assert.ok(requests[0].args.includes('--connect-timeout'));
  assert.ok(requests[0].args.includes('--max-time'));
  assert.ok(!JSON.stringify(requests).includes('s'.repeat(64)));
});
for (const input of [
  ['delete', '10.5.0.0/24', '5', 'eth0'], ['block'], ['status', 'extra'],
  ['block', '999.5.0.0/24', '5', 'eth0'], ['block', '10.5.0.0/33', '5', 'eth0'],
  ['block', '010.5.0.0/24', '5', 'eth0'], ['block', '10.5.0.0/24', '0', 'eth0'],
  ['block', '10.5.0.0/24', '2147483648', 'eth0'], ['block', '10.5.0.0/24', '5', 'eth1'],
  ['block', '10.5.0.0/24;id', '5', 'eth0'], ['block', '10.5.0.0/24', '5;id', 'eth0'],
  ['block', '10.5.0.0/24', '5', 'eth0;id'], ['block', '$(id)', '5', 'eth0'],
]) test(`invalid arguments: ${JSON.stringify(input)}`, t => {
  const f = fixture(t);
  assert.equal(f.run(input).status, 2);
  assert.deepEqual(f.events(), []);
});
for (const [name, extra] of [
  ['mismatched subnet', { RESPONSE: '{"id":5,"subnet":"10.6.0.0/24","authorized":true}' }],
  ['mismatched ID', { RESPONSE: '{"id":6,"subnet":"10.5.0.0/24","authorized":true}' }],
  ['not authorized', { RESPONSE: '{"id":5,"subnet":"10.5.0.0/24","authorized":false}' }],
  ['malformed JSON', { RESPONSE: '<html>unavailable</html>' }],
  ['multiple JSON values', { RESPONSE: '{} {}' }], ['empty body', { RESPONSE: '' }],
  ['array', { RESPONSE: '[{"id":5,"subnet":"10.5.0.0/24","authorized":true}]' }],
  ['wrong field types', { RESPONSE: '{"id":"5","subnet":"10.5.0.0/24","authorized":"true"}' }],
  ['HTTP redirect', { HTTP_STATUS: '302' }], ['HTTP authentication failure', { CURL_ERROR: '22' }],
  ['timeout', { CURL_ERROR: '28' }], ['unavailable API', { CURL_ERROR: '7' }],
  ['untrusted TLS certificate', { CURL_ERROR: '60' }],
  ['response too large', { RESPONSE: ' '.repeat(4097) }],
  ['shell injection in JSON', { RESPONSE: '{"id":5,"subnet":"$(touch /tmp/labguard-injected)","authorized":true}' }],
]) for (const action of ['block', 'unblock']) test(`${action} fails closed on ${name}, preserving existing rules`, t => {
  const f = fixture(t); ok(f.run(args()));
  const before = f.state(), count = f.events().length;
  assert.notEqual(f.run(args(5, action), extra).status, 0);
  assert.deepEqual(f.state(), before);
  assert.ok(f.events().slice(count).every(e => e.tool !== 'iptables'));
});
test('nonexistent or deleted lab is denied without iptables calls', t => {
  const f = fixture(t); f.write('database.json', '{}');
  assert.notEqual(f.run(args()).status, 0);
  assert.ok(f.events().every(e => e.tool !== 'iptables'));
});
test('parallel block operations serialize and never duplicate a rule', async t => {
  const f = fixture(t);
  const results = await Promise.all(Array.from({ length: 6 }, () => f.asyncRun(args(), { CURL_DELAY: '40' })));
  results.forEach(ok);
  assert.equal(f.state().rules.length, 1);
  assert.equal(f.events().filter(e => e.tool === 'iptables' && e.args[0] === '-A').length, 1);
  let active = 0;
  for (const event of f.events()) {
    if (event.tool === 'curl') { assert.equal(active, 0, 'concurrent authorization escaped flock'); active++; }
    if (event.tool === 'curl-finished') { assert.equal(active, 1); active--; }
  }
  assert.equal(active, 0);
});
test('unblock removes only this association, including old duplicates', t => {
  const f = fixture(t); ok(f.run(args(4))); ok(f.run(args(5)));
  const state = f.state(); state.rules.push(state.rules[1]); f.write('state.json', JSON.stringify(state));
  ok(f.run(args(5, 'unblock')));
  assert.equal(f.state().rules.length, 1); assert.ok(f.state().rules[0].includes('labguard:4'));
});
test('status works offline without service configuration and never mutates rules', t => {
  const f = fixture(t); fs.rmSync(path.join(f.dir, 'config'), { recursive: true });
  const before = f.state(); ok(f.run(['status'], { CURL_ERROR: '7' }));
  assert.deepEqual(f.state(), before); assert.ok(f.events().every(e => e.tool === 'iptables' && ['-S', '-nL'].includes(e.args[0])));
});
for (const name of ['writable lock directory', 'symbolic lock file', 'readable service credential', 'HTTP URL']) test(`rejects ${name}`, t => {
  const f = fixture(t);
  if (name === 'writable lock directory') fs.chmodSync(path.join(f.dir, 'lock'), 0o777);
  if (name === 'symbolic lock file') fs.symlinkSync(path.join(f.dir, 'state.json'), path.join(f.dir, 'lock/firewall.lock'));
  if (name === 'readable service credential') fs.chmodSync(path.join(f.dir, 'config/service-header'), 0o644);
  if (name === 'HTTP URL') f.write('config/api-url', 'http://api.internal/api/internal/firewall');
  assert.equal(f.run(args()).status, 2); assert.deepEqual(f.events(), []);
});
test('SSH forced command accepts the fifth subnet through sudo -n and the executor', t => {
  const f = fixture(t);
  ok(f.gateway('/usr/bin/sudo -n /usr/local/sbin/labguard-firewall block 10.5.0.0/24 5 eth0'));
  assert.equal(f.state().rules.length, 1);
});
for (const command of [
  '/bin/bash', '/usr/bin/sudo -n /bin/bash',
  '/usr/bin/sudo -n /usr/local/sbin/labguard-firewall block 10.5.0.0/24 5 eth0; id',
  '/usr/bin/sudo -n /usr/local/sbin/labguard-firewall block $(id) 5 eth0',
  '/usr/bin/sudo -n /usr/local/sbin/labguard-firewall block 10.5.0.0/24 2147483648 eth0',
]) test(`SSH rejects arbitrary command ${JSON.stringify(command)}`, t => {
  const f = fixture(t); assert.equal(f.gateway(command).status, 126); assert.deepEqual(f.events(), []);
});
