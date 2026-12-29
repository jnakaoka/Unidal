const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const React = require("react"),
  Renderer = require("react-test-renderer");
const { act } = Renderer;
global.IS_REACT_ACT_ENVIRONMENT = true;
function setup(user, api) {
  const cache = {},
    alerts = [];
  const native = {
    ActivityIndicator: "Spinner",
    Alert: { alert: (...a) => alerts.push(a) },
    Modal: ({ visible, children }) =>
      visible ? React.createElement("Modal", {}, children) : null,
    ScrollView: "ScrollView",
    View: "View",
    TouchableOpacity: "Button",
    StyleSheet: { create: (x) => x },
  };
  const load = (file) => {
    file = path.resolve(file);
    if (cache[file]) return cache[file];
    const c = {
      exports: {},
      process: { env: {} },
      URL,
      FormData: class {},
      require(name) {
        if (name === "react") return React;
        if (name === "react-native") return native;
        if (name === "react-native-safe-area-context")
          return { SafeAreaView: "SafeAreaView" };
        if (name === "@react-navigation/native")
          return { useFocusEffect: () => {} };
        if (name.endsWith("AuthContext")) return { useAuth: () => ({ user }) };
        if (name.endsWith("AppTypography"))
          return { AppText: "Text", AppTextInput: "Input" };
        if (name.endsWith("/services/api")) return { api };
        if (name.endsWith("native/files"))
          return {
            readable: (x) =>
              typeof x === "object" ? JSON.stringify(x) : String(x ?? ""),
            download: async () => {},
            exportRows: async () => {},
          };
        if (name.endsWith("faceAttendance"))
          return {
            faceAttendanceApi: {
              capabilities: async () => ({ enabled: false }),
            },
          };
        if (name === "expo-document-picker")
          return { getDocumentAsync: async () => ({ canceled: true }) };
        if (name.startsWith("."))
          return load(
            path.resolve(path.dirname(file), name) +
              (name.endsWith("Fields") || name.endsWith("Screen")
                ? ".tsx"
                : ".ts"),
          );
        throw Error(name);
      },
    };
    cache[file] = c.exports;
    vm.runInNewContext(
      ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
          esModuleInterop: true,
          jsx: ts.JsxEmit.React,
        },
      }).outputText,
      c,
    );
    return c.exports;
  };
  return {
    Screen: load(path.join(__dirname, "../src/screens/NativeModuleScreen.tsx"))
      .default,
    alerts,
  };
}
const button = (app, label) =>
  app.root
    .findAllByType("Button")
    .find((b) =>
      b.findAllByType("Text").some((t) => t.props.children === label),
    );
test("cliente nativo cria com confirmacao, evita duplo toque e atualiza listagem", async () => {
  let saved = [],
    rows = [],
    finish;
  const pending = new Promise((resolve) => (finish = resolve));
  const { Screen, alerts } = setup(
    { id: 1, perfil: { nome: "admin" } },
    {
      get: async () => ({ data: rows }),
      request: async (req) => {
        saved.push(req);
        await pending;
        rows = [{ id: 7, ...req.data }];
        return { data: rows[0] };
      },
    },
  );
  let app;
  await act(async () => {
    app = Renderer.create(
      React.createElement(Screen, {
        route: { params: { moduleKey: "clients" } },
        navigation: {},
      }),
    );
  });
  await act(async () => button(app, "Novo · Clientes").props.onPress());
  await act(async () =>
    app.root
      .findAllByType("Input")
      .find((n) => n.props.accessibilityLabel === "Nome")
      .props.onChangeText("Cliente de obra"),
  );
  await act(async () => button(app, "Guardar").props.onPress());
  assert.equal(saved.length, 0);
  await act(async () => {
    const confirm = alerts.at(-1)[2].find((x) => x.text === "Confirmar");
    confirm.onPress();
    confirm.onPress();
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].url, "/clientes/");
  assert.equal(saved[0].data.nome, "Cliente de obra");
  await act(async () => finish());
  assert.match(JSON.stringify(app.toJSON()), /Cliente de obra/);
  assert.equal(button(app, "Guardar"), undefined);
  await act(async () => app.unmount());
});
test("navegacao direta nao contorna permissao de utilizadores", async () => {
  let calls = 0;
  const { Screen } = setup(
    { id: 2, perfil: { nome: "operador" } },
    {
      get: async () => {
        calls++;
        return { data: [] };
      },
    },
  );
  let app;
  await act(async () => {
    app = Renderer.create(
      React.createElement(Screen, {
        route: { params: { moduleKey: "users" } },
        navigation: {},
      }),
    );
  });
  assert.equal(calls, 0);
  assert.match(JSON.stringify(app.toJSON()), /Sem permissão/);
  await act(async () => app.unmount());
});
test("falha ao gravar conserva formulario e explica erro do servidor", async () => {
  const { Screen, alerts } = setup(
    { id: 1, perfil: { nome: "admin" } },
    {
      get: async () => ({ data: [] }),
      request: async () => {
        throw { response: { data: { detail: "Cliente já existe." } } };
      },
    },
  );
  let app;
  await act(async () => {
    app = Renderer.create(
      React.createElement(Screen, {
        route: { params: { moduleKey: "clients" } },
        navigation: {},
      }),
    );
  });
  await act(async () => button(app, "Novo · Clientes").props.onPress());
  await act(async () =>
    app.root
      .findAllByType("Input")
      .find((n) => n.props.accessibilityLabel === "Nome")
      .props.onChangeText("Cliente existente"),
  );
  await act(async () => button(app, "Guardar").props.onPress());
  await act(async () =>
    alerts
      .at(-1)[2]
      .find((x) => x.text === "Confirmar")
      .onPress(),
  );
  assert.match(JSON.stringify(app.toJSON()), /Cliente já existe/);
  assert.equal(
    app.root
      .findAllByType("Input")
      .find((n) => n.props.accessibilityLabel === "Nome").props.value,
    "Cliente existente",
  );
  await act(async () => app.unmount());
});
