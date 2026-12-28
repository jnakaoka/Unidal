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
const native = { ActivityIndicator: 'Spinner', Alert: { alert() {} }, ScrollView: 'ScrollView', StyleSheet: { create: s => s }, TouchableOpacity: 'Button', View: 'View', Text: 'Text', TextInput: 'TextInput' };
function execute(file, requireFn) {
  const ctx = { exports: {}, require: requireFn };
  vm.runInNewContext(compile(file), ctx);
  return ctx.exports;
}
function typography() { return execute('components/AppTypography.tsx', name => { if (name === 'react') return React; if (name === 'react-native') return native; throw new Error(name); }); }
function harness(catalog, kind = 'obras') {
  let focused = true;
  const type = typography();
  const Screen = execute('screens/TestCatalogScreen.tsx', name => {
    if (name === 'react') return React;
    if (name === 'react-native') return native;
    if (name === '../components/AppTypography') return type;
    if (name === '@react-navigation/native') return { useFocusEffect: callback => React.useEffect(() => focused ? callback() : undefined, [focused, callback]) };
    if (name === 'react-native-safe-area-context') return { SafeAreaView: 'SafeAreaView' };
    if (name === '../contexts/AuthContext') return { useAuth: () => ({ user: { perfil: { nome: 'admin' } } }) };
    if (name === '../services/faceAttendance') return { attendanceError: e => e.message };
    if (name === '../services/testCatalog') return { testCatalog: catalog };
    if (name === '../utils/moduleEnvironment') return { isFaceTestApp: () => true };
    throw new Error(name);
  }).default;
  let rendered;
  const element = () => React.createElement(Screen, { route: { params: { kind } }, navigation: { push() {} } });
  return {
    async mount() { await act(async () => { rendered = Renderer.create(element()); }); },
    async focus(value) { focused = value; await act(async () => { rendered.update(element()); }); },
    get root() { return rendered.root; },
    async unmount() { await act(async () => { rendered.unmount(); }); },
    text() { return JSON.stringify(rendered.toJSON()); },
  };
}
const button = (app, label) => app.root.findAllByType('Button').find(n => n.findAllByType('Text').some(t => t.props.children === label));
const radio = (app, name) => app.root.findAllByType('Button').find(n => n.props.accessibilityRole === 'radio' && JSON.stringify(n.children[0].props.children).includes(name));
const input = (app, placeholder) => app.root.findAllByType('TextInput').find(n => n.props.placeholder === placeholder);
const flat = style => Object.assign({}, ...(Array.isArray(style) ? style.flat(Infinity).filter(Boolean) : [style]));
const baseCatalog = { clients: async () => [], works: async () => [], createClient: async () => {}, createWork: async () => {} };

test('regressar de criar cliente atualiza a obra e permite selecionar o cliente por nome', async () => {
  const rows = [];
  let saved;
  const app = harness({ ...baseCatalog, clients: async () => [...rows], createWork: async (...args) => { saved = args; return { id: 8, nome: args[0], cliente_id: args[1] }; } });
  await app.mount();
  assert.match(app.text(), /Não há clientes ativos/);
  await app.focus(false);
  rows.push({ id: 37, nome: 'Cliente João', is_active: true });
  await app.focus(true);
  assert.ok(radio(app, 'Cliente João'));
  await act(async () => { input(app, 'Pesquisar cliente pelo nome').props.onChangeText('joao'); });
  assert.ok(radio(app, 'Cliente João'));
  await act(async () => { radio(app, 'Cliente João').props.onPress(); input(app, 'Nome da obra').props.onChangeText('Obra A'); });
  assert.equal(button(app, 'Criar obra').props.disabled, false);
  await act(async () => { button(app, 'Criar obra').props.onPress(); });
  assert.equal(saved[0], 'Obra A'); assert.equal(saved[1], 37);
  await app.unmount();
});

test('falha ao listar obras nao elimina nem esconde clientes carregados', async () => {
  const app = harness({ ...baseCatalog, clients: async () => [{ id: 1, nome: 'Cliente disponível', is_active: true }], works: async () => { throw new Error('Ligação interrompida'); } });
  await app.mount();
  assert.ok(radio(app, 'Cliente disponível'));
  assert.match(app.text(), /Não foi possível atualizar as obras/);
  assert.doesNotMatch(app.text(), /Não há clientes ativos/);
  await app.unmount();
});

test('cliente confirmado pelo POST continua visivel se o refresh falhar', async () => {
  let fail = false;
  const app = harness({ ...baseCatalog, clients: async () => { if (fail) throw new Error('Sem rede'); return []; }, createClient: async nome => { fail = true; return { id: 12, nome, is_active: true }; } }, 'clientes');
  await app.mount();
  await act(async () => { input(app, 'Nome do cliente').props.onChangeText('Cliente novo'); });
  await act(async () => { button(app, 'Criar cliente').props.onPress(); });
  assert.match(app.text(), /Cliente criado/);
  assert.ok(app.root.findAllByType('Text').some(n => n.props.children === 'Cliente novo'));
  assert.match(app.text(), /Não foi possível atualizar os clientes/);
  await app.unmount();
});

test('resposta antiga nao apaga a lista obtida depois de regressar ao ecra', async () => {
  let first = true, resolveFirst;
  const waiting = new Promise(resolve => { resolveFirst = resolve; });
  const app = harness({ ...baseCatalog, clients: async () => { if (first) { first = false; return waiting; } return [{ id: 5, nome: 'Cliente recente', is_active: true }]; } });
  await app.mount(); await app.focus(false); await app.focus(true);
  assert.ok(radio(app, 'Cliente recente'));
  await act(async () => { resolveFirst([]); });
  assert.ok(radio(app, 'Cliente recente'));
  await app.unmount();
});

test('texto e campos mantem contraste explicito e botoes conservam texto branco', async () => {
  const { AppText, AppTextInput } = typography();
  let rendered;
  await act(async () => { rendered = Renderer.create(React.createElement(React.Fragment, null,
    React.createElement(AppText, null, 'Texto'), React.createElement(AppText, { style: { color: '#fff' } }, 'Botão'),
    React.createElement(AppTextInput, { value: 'Nome', placeholder: 'Escrever' })) ); });
  const texts = rendered.root.findAllByType('Text');
  assert.equal(flat(texts[0].props.style).color, '#111827');
  assert.equal(flat(texts[1].props.style).color, '#fff');
  const field = rendered.root.findByType('TextInput');
  assert.equal(flat(field.props.style).color, '#111827');
  assert.equal(flat(field.props.style).backgroundColor, '#ffffff');
  assert.equal(field.props.placeholderTextColor, '#64748b');
  await act(async () => { rendered.unmount(); });
});
