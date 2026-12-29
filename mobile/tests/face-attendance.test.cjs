const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(env = {}) {
  const calls = [];
  const api = Object.fromEntries(['get', 'post', 'put', 'delete'].map(method => [method, async (...args) => { calls.push({ method, args }); return { data: {} }; }]));
  const ctx = { exports: {}, URL, process: { env: { EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true', EXPO_PUBLIC_API_BASE_URL: 'http://10.78.156.75:8001', ...env } },
    require: name => { if (name === '../utils/faceEnvironment') { const c={exports:{}, URL, process:ctx.process}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/utils/faceEnvironment.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,c);return c.exports; } assert.equal(name, './api'); return { api }; },
    FormData: class { fields = []; append(k, v) { this.fields.push([k, v]); } } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/services/faceAttendance.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, ctx);
  return { ...ctx.exports, calls };
}

test('captura envia perfil escolhido e GPS em conjunto, sem registar ponto', async () => {
  const app = load();
  const fix = { latitude: 39.7, longitude: -8.8, accuracy_m: 5, timestamp: '2026-01-01T10:00:00Z', mocked: false };
  await app.faceAttendanceApi.capture('session', 7, 'file:///capture.jpg', fix);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].args[0], '/face-attendance/sessions/session/captures');
  const fields = app.calls[0].args[1].fields;
  assert.equal(fields[0][1], '7');
  assert.deepEqual(JSON.parse(fields[1][1]), fix);
  assert.equal(fields[2][1].uri, 'file:///capture.jpg');
});

test('confirmacao transmite apenas referencias, sem aceitar hora do cliente', async () => {
  const app = load();
  await app.faceAttendanceApi.complete({ id: 'session', captures: [{ id: 'a', captured_at: 'fake' }, { id: 'b' }] });
  assert.equal(app.calls[0].args[0], '/face-attendance/sessions/session/complete');
  assert.deepEqual(JSON.parse(JSON.stringify(app.calls[0].args[1])), { capture_ids: ['a', 'b'] });
});

for (const env of [{ EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'false' }, { EXPO_PUBLIC_API_BASE_URL: '' }, { EXPO_PUBLIC_API_BASE_URL: 'https://api.unidal.pt' }]) {
  test('API desativada ou producao bloqueia o fluxo: ' + JSON.stringify(env), async () => {
    const app = load(env);
    await assert.rejects(app.faceAttendanceApi.capture('s', 7, 'file:///capture.jpg', {}));
    await assert.rejects(app.faceAttendanceApi.complete({ id: 's', captures: [] }));
    assert.equal(app.calls.length, 0);
  });
}

test('falha de rede pede recuperacao em vez de afirmar que nenhum ponto foi gravado', () => {
  const app = load();
  assert.match(app.attendanceError({ isAxiosError: true, code: 'ERR_NETWORK' }), /Atualize a sessão/);
  assert.equal(app.attendanceError({ response: { data: { detail: 'Rosto não corresponde' } } }), 'Rosto não corresponde');
});

function loadLocation(options = {}) {
  const location = {
    Accuracy: { High: 4 },
    requestForegroundPermissionsAsync: async () => ({ granted: options.granted ?? true }),
    hasServicesEnabledAsync: async () => options.enabled ?? true,
    getCurrentPositionAsync: async () => ({ timestamp: Date.now(), mocked: false, coords: { latitude: 39.7, longitude: -8.8, accuracy: 5 }, ...options.position }),
  };
  const ctx = { exports: {}, Date, Math, setTimeout, clearTimeout, require: name => { assert.equal(name, 'expo-location'); return location; } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/utils/attendanceLocation.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, ctx);
  return ctx.exports;
}

test('localizacao exige permissao, GPS ligado e leitura recente nao simulada', async () => {
  await assert.rejects(loadLocation({ granted: false }).freshLocation(), /Permita/);
  await assert.rejects(loadLocation({ enabled: false }).freshLocation(), /Ative/);
  await assert.rejects(loadLocation({ position: { mocked: true } }).freshLocation(), /simulada/);
  await assert.rejects(loadLocation({ position: { timestamp: Date.now() - 60000 } }).freshLocation(), /recente/);
  assert.equal((await loadLocation().freshLocation()).latitude, 39.7);
});

test('sessao de diaria nao envia entrada, saida, horas ou data escolhida pelo cliente', async () => {
  const app = load();
  await app.faceAttendanceApi.start('session', 7);
  assert.deepEqual(JSON.parse(JSON.stringify(app.calls[0].args[1])), { id: 'session', obra_id: 7 });
  assert.equal(app.dailyDateLabel('2026-12-28'), '28/12/2026');
});
