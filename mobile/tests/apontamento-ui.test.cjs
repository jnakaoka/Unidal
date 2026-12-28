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
function execute(file, requireFn) { const ctx = { exports: {}, require: requireFn }; vm.runInNewContext(compile(file), ctx); return ctx.exports; }
const data = { session_id: 'session', work_date: '2026-12-28', obra_name: 'Obra A', cliente_name: 'Cliente A', leader_name: 'Chefe', apontamento_id: null, conflicts: [], equipa: [{ user_id: 7, name: 'João', empresa: 'UNIDAL', intemperie: false, double_journey: false }], values: { metros_quadrados: '', preparacao: false, bruto: false, colagem: false, acabamento: false, serragem: false, coli: false, optipav: false, double_journey_lider: false, observacao: '' } };
const button = (app, label) => app.root.findAllByType('Button').find(n => n.findAllByType('Text').some(t => t.props.children === label));
function load(api) {
  const alerts = [];
  const native = { ActivityIndicator: 'Spinner', Alert: { alert: (...args) => alerts.push(args) }, ScrollView: 'ScrollView', StyleSheet: { create: s => s }, TouchableOpacity: 'Button', View: 'View', Text: 'Text', TextInput: 'TextInput' };
  const common = name => { if (name === 'react') return React; if (name === 'react-native') return native; throw new Error(name); };
  const typography = execute('components/AppTypography.tsx', common);
  const Screen = execute('screens/ApontamentoReviewScreen.tsx', name => {
    if (name === '../components/AppTypography') return typography;
    if (name === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView' };
    if (name === '../services/faceAttendance') return { faceAttendanceApi: api, attendanceError: e => e.message, dailyDateLabel: d => d.split('-').reverse().join('/') };
    return common(name);
  }).default;
  return { Screen, alerts };
}

test('revisao nao grava automaticamente e confirmacao envia so dados complementares', async () => {
  const calls = [];
  const { Screen, alerts } = load({ prepareApontamento: async () => data, createApontamento: async (id, body) => { calls.push({ id, body }); return { apontamento_id: 42, already_created: false }; } });
  let app;
  await act(async () => { app = Renderer.create(React.createElement(Screen, { route: { params: { sessionId: 'session' } } })); });
  assert.equal(calls.length, 0);
  assert.equal(app.root.findAllByType('TextInput').some(n => /horas/i.test(n.props.placeholder)), false);
  await act(async () => { app.root.findAllByType('TextInput').find(n => /Metros/.test(n.props.placeholder)).props.onChangeText('250'); });
  await act(async () => { button(app, 'Rever e criar apontamento').props.onPress(); });
  assert.equal(calls.length, 0);
  await act(async () => { alerts.at(-1)[2].find(b => b.text === 'Confirmar apontamento').onPress(); });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.metros_quadrados, '250');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body.equipa)), [{ user_id: 7, intemperie: false, double_journey: false }]);
  for (const key of ['data','horas','usuario_id','cliente_id','obra_id','projeto_id']) assert.equal(key in calls[0].body, false);
  assert.equal(button(app, 'Rever e criar apontamento'), undefined);
  assert.match(JSON.stringify(app.toJSON()), /Apontamento #/);
  await act(async () => { app.unmount(); });
});

test('perda de resposta recupera apontamento ja gravado sem repetir POST', async () => {
  let id = null, calls = 0;
  const { Screen, alerts } = load({ prepareApontamento: async () => ({ ...data, apontamento_id: id }), createApontamento: async () => { calls++; id = 80; throw new Error('Sem ligação'); } });
  let app;
  await act(async () => { app = Renderer.create(React.createElement(Screen, { route: { params: { sessionId: 'session' } } })); });
  await act(async () => { button(app, 'Rever e criar apontamento').props.onPress(); });
  await act(async () => { alerts.at(-1)[2].find(b => b.text === 'Confirmar apontamento').onPress(); });
  assert.equal(calls, 1);
  assert.equal(button(app, 'Rever e criar apontamento'), undefined);
  assert.match(JSON.stringify(app.toJSON()), /80/);
  await act(async () => { app.unmount(); });
});

test('intervencao permite selecionar maquinista por nome e envia opcoes normais', async () => {
  const calls=[];
  const {Screen,alerts}=load({prepareApontamento:async()=>data, createApontamento:async(id,body)=>{calls.push(body);return {apontamento_id:90};}});
  let app;
  await act(async()=>{app=Renderer.create(React.createElement(Screen,{route:{params:{sessionId:'session'}}}));});
  const tap=async label=>{await act(async()=>{
    const b=app.root.findAllByType('Button').find(n=>n.findAllByType('Text').some(t=>[].concat(t.props.children).join('')===label));
    assert.ok(b,label);b.props.onPress();
  });};
  await tap('☐ Intervenção de máquinas');
  await tap('☐ Laser com manobrador');
  await tap('☐ João · Laser com manobrador');
  await act(async()=>{app.root.findAllByType('TextInput').find(n=>n.props.placeholder==='m² · Laser com manobrador').props.onChangeText('600');});
  await act(async()=>{button(app,'Rever e criar apontamento').props.onPress();});
  await act(async()=>{alerts.at(-1)[2].find(b=>b.text==='Confirmar apontamento').onPress();});
  assert.equal(calls[0].intervencao_maquinas,true);
  assert.equal(calls[0].intervencao_maquinas_opcoes.laserComManobrador.m2,'600');
  assert.equal(calls[0].intervencao_maquinas_opcoes.manobradores[0].user_id,7);
  assert.equal(calls[0].intervencao_maquinas_opcoes.manobradores[0].m2,'600');
  await act(async()=>app.unmount());
});
