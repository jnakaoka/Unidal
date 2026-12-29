const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const Renderer = require('react-test-renderer');
const { act } = Renderer;
global.IS_REACT_ACT_ENVIRONMENT = true;
const compile = file => ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.React } }).outputText;
function execute(file, requireFn) {
  const ctx = { exports: {}, AbortController, setTimeout, clearTimeout, process: { env: { EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true' } }, require: requireFn };
  vm.runInNewContext(compile(file), ctx);
  return ctx.exports;
}
const button = (app, label) => app.root.findAllByType('Button').find(n => n.findAllByType('Text').some(t => t.props.children === label));
const tick = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

test('nome selecionado recebe a fotografia e trocar funcionario invalida a captura anterior', async () => {
  const saved = [], alerts = [];
  let shots = 0;
  const people = [{ id: 8, name: 'Ana Teste', empresa: 'UNIDAL', is_enrolled: false }, { id: 11, name: 'Bruno Teste', empresa: 'HPR', is_enrolled: false }];
  const native = { ActivityIndicator: 'Spinner', Image: 'Image', Alert: { alert: (...args) => alerts.push(args) }, ScrollView: 'ScrollView', StyleSheet: { create: s => s }, TouchableOpacity: 'Button', View: 'View', Text: 'Text', TextInput: 'TextInput' };
  const common = name => { if (name === 'react') return React; if (name === 'react-native') return native; throw new Error(name); };
  const typography = execute('components/AppTypography.tsx', common);
  const selector = execute('components/FaceEmployeeSelect.tsx', name => {
    if (name === './AppTypography') return typography;
    if (name === '../services/facePeople') return { searchFacePeople: async () => people };
    if (name === '../services/faceAttendance') return { attendanceError: e => e.message };
    return common(name);
  }).default;
  const Camera = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ takePictureAsync: async () => ({ uri: 'file:///capture-' + (++shots) + '.jpg' }) }), []);
    React.useEffect(() => { props.onCameraReady(); }, []);
    return React.createElement('Camera');
  });
  const Screen = execute('screens/FaceEnrollmentScreen.tsx', name => {
    if (name === '../components/AppTypography') return typography;
    if (name === '../components/FaceEmployeeSelect') return { default: selector, __esModule: true };
    if (name === 'expo-camera') return { CameraView: Camera, useCameraPermissions: () => [{ granted: true }, () => {}] };
    if (name === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView' };
    if (name === '../utils/faceCapture') return { faceCaptureError: () => ({ title: 'Erro', message: 'Erro' }) };
    if (name === '../services/api') return { biometricsApi: { checkCapture: async () => {}, enroll: async (id, uri) => saved.push({ id, uri }) } };
    return common(name);
  }).default;
  let app;
  await act(async () => { app = Renderer.create(React.createElement(Screen)); });
  await tick();
  assert.equal(app.root.findAllByType('TextInput').some(n => /ID/i.test(n.props.placeholder || '')), false);
  assert.equal(button(app, 'Capturar').props.disabled, true);
  await act(async () => { button(app, 'Ana Teste').props.onPress(); });
  await act(async () => { await button(app, 'Capturar').props.onPress(); });
  assert.equal(app.root.findAllByType('Image').length, 1);
  assert.equal(saved.length, 0);
  await act(async () => { button(app, 'Alterar funcionário').props.onPress(); });
  await tick();
  await act(async () => { button(app, 'Bruno Teste').props.onPress(); });
  assert.equal(app.root.findAllByType('Image').length, 0);
  assert.equal(button(app, 'Associar fotografia ao funcionário'), undefined);
  await act(async () => { await button(app, 'Capturar').props.onPress(); });
  await act(async () => { await button(app, 'Associar fotografia ao funcionário').props.onPress(); });
  assert.deepEqual(saved, [{ id: 11, uri: 'file:///capture-2.jpg' }]);
  assert.match(alerts.at(-1)[1], /Bruno Teste/);
  await act(async () => { app.unmount(); });
});

test('pesquisa envia nome ao endpoint protegido e recusa API de producao', async () => {
  const calls = [];
  const env = { EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED: 'true', EXPO_PUBLIC_API_BASE_URL: 'http://10.78.156.75:8001' };
  const ctx = { exports: {}, URL, process: { env }, require(name) {
    if (name === './api') return { api: { get: async (...args) => { calls.push(args); return { data: [] }; } } };
    if (name === '../utils/faceEnvironment') { const c={exports:{}, URL, process:{env}}; vm.runInNewContext(compile('utils/faceEnvironment.ts'),c);return c.exports; }
    throw new Error(name);
  } };
  vm.runInNewContext(compile('services/facePeople.ts'), ctx);
  await ctx.exports.searchFacePeople(' João ', false);
  assert.equal(calls[0][0], '/biometrics/enrollment/users');
  assert.equal(calls[0][1].params.q, 'João');
  assert.equal(calls[0][1].params.enrolled_only, false);
  env.EXPO_PUBLIC_API_BASE_URL = 'https://api.unidal.pt';
  await assert.rejects(ctx.exports.searchFacePeople('João'), /produção/);
  assert.equal(calls.length, 1);
});
