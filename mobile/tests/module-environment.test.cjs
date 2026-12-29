const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const compile = file => ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.React } }).outputText;
function policy(env = {}) {
  const ctx = { exports: {}, URL, process: { env } };
  vm.runInNewContext(compile('utils/moduleEnvironment.ts'), ctx);
  return ctx.exports;
}

test('menus de testes usam cadastros nativos e nao abrem outros modulos web', () => {
  const p = policy({ EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true', EXPO_PUBLIC_API_BASE_URL: 'http://10.78.156.75:8001' });
  assert.equal(p.moduleTarget('/clientes').screen, 'TestCatalog');
  assert.equal(p.moduleTarget('/obras').params.kind, 'obras');
  assert.equal(p.moduleTarget('/registro-horas'), null);
  assert.equal(p.canUseProductionWeb(), false);
});

test('modulos web de producao continuam disponiveis apenas para API de producao HTTPS', () => {
  assert.equal(policy().moduleTarget('/clientes').screen, 'WebModule');
  assert.equal(policy({ EXPO_PUBLIC_API_BASE_URL: 'http://localhost:8001' }).canUseProductionWeb(), false);
  assert.equal(policy({ EXPO_PUBLIC_API_BASE_URL: 'http://api.unidal.pt' }).canUseProductionWeb(), false);
  assert.equal(policy({ EXPO_PUBLIC_API_BASE_URL: 'https://api.unidal.pt:8443' }).canUseProductionWeb(), false);
  assert.equal(policy({ EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true', EXPO_PUBLIC_API_BASE_URL: 'https://api.unidal.pt' }).canUseProductionWeb(), false);
});

test('abrir WebModule num APK de teste nao le tokens nem cria WebView de producao', () => {
  let reads = 0;
  const env = policy({ EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true' });
  const react = { createElement: (type, props, ...children) => ({ type, props, children }),
    useEffect: fn => fn(), useMemo: fn => fn(), useState: initial => [initial, () => {}] };
  const ctx = { exports: {}, require(name) {
    if (name === 'react') return react;
    if (name === 'react-native') return { StyleSheet: { create: s => s }, SafeAreaView: 'SafeAreaView', Text: 'Text', View: 'View', ActivityIndicator: 'Spinner' };
    if (name === '../components/AppTypography') return { AppText: 'Text' };
    if (name === 'expo-secure-store') return { getItemAsync: () => { reads++; return Promise.resolve('must-not-read'); } };
    if (name === 'react-native-webview') return { WebView: 'ProductionWebView' };
    if (name === '../contexts/AuthContext') return { useAuth: () => ({ user: { id: 1 }, signOut: () => {} }) };
    if (name === '../utils/moduleEnvironment') return env;
    throw new Error(name);
  } };
  vm.runInNewContext(compile('screens/WebModuleScreen.tsx'), ctx);
  const rendered = ctx.exports.default({ route: { params: { path: '/clientes' } } });
  assert.equal(reads, 0);
  assert.equal(rendered.type, 'SafeAreaView');
  assert.doesNotMatch(JSON.stringify(rendered), /ProductionWebView|must-not-read/);
});

test('servico de catalogos recusa producao antes de enviar dados', async () => {
  let calls = 0;
  const ctx = { exports: {}, URL, process: { env: { EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true', EXPO_PUBLIC_API_BASE_URL: 'https://api.unidal.pt' } }, require(name) {
    if (name === './api') return { api: { get: () => { calls++; }, post: () => { calls++; } } };
    if (name === '../utils/moduleEnvironment') return policy({ EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true' });
    throw new Error(name);
  } };
  vm.runInNewContext(compile('services/testCatalog.ts'), ctx);
  await assert.rejects(ctx.exports.testCatalog.clients(), /produção/);
  await assert.rejects(ctx.exports.testCatalog.createWork('Obra', 1, ''), /produção/);
  assert.equal(calls, 0);
});

test('APK piloto usa modulos reais e nao o catalogo do laboratorio', () => {
  const p=policy({EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED:'true',EXPO_PUBLIC_FACE_PILOT_ENABLED:'true',EXPO_PUBLIC_API_BASE_URL:'https://api.unidal.pt'});
  assert.equal(p.isFaceTestApp(),false);
  assert.equal(p.moduleTarget('/clientes').screen,'WebModule');
  assert.equal(p.canUseProductionWeb(),true);
});
