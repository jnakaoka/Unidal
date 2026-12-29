const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const root = path.join(__dirname, "../src");
function loader(api = {}) {
  const cache = {};
  const load = (file) => {
    file = path.resolve(file);
    if (cache[file]) return cache[file];
    const c = {
      exports: {},
      URL,
      FormData: class {
        entries = [];
        append(k, v) {
          this.entries.push([k, v]);
        }
      },
      require(name) {
        if (name === "../services/api") return { api };
        if (name.startsWith("."))
          return load(path.resolve(path.dirname(file), name) + ".ts");
        throw Error(name);
      },
    };
    cache[file] = c.exports;
    vm.runInNewContext(
      ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
        },
      }).outputText,
      c,
    );
    return c.exports;
  };
  return {
    data: load(root + "/native/data.ts"),
    policy: load(root + "/native/policy.ts"),
    modules: load(root + "/native/modules.ts"),
    reports: load(root + "/native/reports.ts"),
  };
}
const users = {
  admin: { id: 1, perfil: { nome: "admin" } },
  operator: { id: 2, perfil: { nome: "operador" }, funcoes: [] },
  driver: { id: 3, perfil: { nome: "motorista" } },
  chief: {
    id: 4,
    perfil: { nome: "operador" },
    funcoes: [{ codigo: "CHEFE_EQUIPE", is_active: true }],
  },
  warehouse: {
    id: 5,
    perfil: { nome: "operador" },
    funcoes: [{ codigo: "RESPONSAVEL_ESTALEIRO", is_active: true }],
  },
};
test("menus e acoes respeitam perfil, funcoes ativas e autoria", () => {
  const { policy: p, modules: m, data: d } = loader();
  assert.equal(m.primaryModules.length, 18);
  for (const key of ["admin", "operator", "driver"])
    assert.equal(p.allowed(users[key], "all"), true);
  for (const permission of ["admin", "operational", "chief", "warehouse"]) {
    assert.equal(p.allowed(users.driver, permission), false);
    assert.equal(p.allowed(users.operator, permission), false);
  }
  assert.equal(p.allowed(users.chief, "operational"), true);
  assert.equal(p.allowed(users.chief, "warehouse"), false);
  assert.equal(p.allowed(users.warehouse, "chief"), false);
  assert.equal(
    p.allowed(
      {
        ...users.chief,
        funcoes: [{ codigo: "CHEFE_EQUIPE", is_active: false }],
      },
      "operational",
    ),
    false,
  );
  assert.equal(p.allowed({ ...users.admin, is_active: false }, "all"), false);
  const work = m.modules.find((m) => m.key === "work");
  assert.equal(d.canEdit(work, { usuario_id: 2 }, users.operator), true);
  assert.equal(d.canEdit(work, { usuario_id: 1 }, users.operator), false);
});
test("apontamento preserva equipa, maquinas, transporte, etapas e autoria sem horas da captura", async () => {
  const calls = [];
  const { data: d, modules: m } = loader({
    request: async (r) => {
      calls.push(r);
      return { data: { id: 7 } };
    },
    get: async (p) => ({
      data: p.startsWith("/veiculos")
        ? [{ id: 9, matricula: "AA-00-AA" }]
        : [{ id: 8, nome: "Laser" }],
    }),
  });
  const module = m.modules.find((m) => m.key === "work");
  await d.save(
    module,
    {
      data: "29/12/2026",
      cliente_id: 1,
      obra_id: 2,
      metros_quadrados: "1000",
      preparacao: true,
      acabamento: true,
      observacao: "Equipa",
      equipa: [{ user_id: 4, intemperie: true, double_journey: true }],
      intervencao_maquinas: true,
      intervencao_maquinas_opcoes: {
        laserComManobrador: { checked: true, m2: "600" },
        manobradores: [
          {
            user_id: 4,
            opcao: "laserComManobrador",
            m2: "600",
            double_journey: true,
          },
        ],
      },
      transporte_veiculo_id: 9,
      transporte_maquina_ids: [8],
      origem: "Leiria",
      destino: "Obra",
      km_rodados: "12,5",
    },
    null,
    users.operator,
  );
  const body = calls[0].data;
  assert.equal(body.usuario_id, 2);
  assert.equal(body.data, "2026-12-29");
  assert.equal(body.horas, 0);
  assert.equal(body.equipa[0].double_journey, true);
  assert.equal(body.intervencao_maquinas_opcoes.manobradores[0].user_id, 4);
  assert.equal(body.matricula, "AA-00-AA");
  assert.equal(body.maquinas_transportadas, "Laser");
  assert.equal(body.km_rodados, 12.5);
  assert.equal(body.preparacao, true);
  assert.equal(body.acabamento, true);
});
test("permissao e filtros de autoria sao aplicados antes de comunicar ou mostrar dados", async () => {
  const calls = [];
  const { data: d, modules: m } = loader({
    get: async (url, params) => {
      calls.push({ url, params });
      return {
        data: [
          { usuario_id: 2, id: 1 },
          { usuario_id: 1, id: 2 },
        ],
      };
    },
  });
  await assert.rejects(
    d.list(
      m.modules.find((m) => m.key === "users"),
      users.operator,
    ),
    /permissão/,
  );
  assert.equal(calls.length, 0);
  const result = await d.list(
    m.modules.find((m) => m.key === "work"),
    users.operator,
    { usuario_id: 1 },
  );
  assert.equal(calls[0].params.params.usuario_id, 2);
  assert.equal(result.length, 1);
  assert.equal(result[0].usuario_id, 2);
});
test("datas invalidas, numero invalido e requisitos obrigatorios nao sao enviados", () => {
  const { data: d } = loader();
  for (const date of ["31/02/2026", "2026-13-01", "texto"])
    assert.throws(() => d.dateValue(date));
  assert.equal(d.dateValue("29/12/2026"), "2026-12-29");
  assert.throws(() =>
    d.serialize([{ key: "x", label: "Quantidade", type: "number" }], {
      x: "abc",
    }),
  );
  assert.throws(() =>
    d.serialize([{ key: "x", label: "Funcionário", required: true }], {}),
  );
});
test("relatorios separam trabalhadores e manobradores, incluindo legados e intemperie", () => {
  const { reports: r } = loader();
  const summary = r.productionSummary([
    {
      metros_quadrados: "250",
      preparacao: true,
      km_rodados: 12,
      equipa: [
        { user_id: 7, user: { empresa: "UNIDAL" }, intemperie: true },
        { user_id: 8, user: { empresa: "HPR" } },
      ],
      intervencao_maquinas_opcoes: {
        laserComManobrador: { checked: true, m2: "200" },
        manobradores: [{ user_id: 8, opcao: "laserComManobrador" }],
      },
    },
  ]);
  assert.equal(summary.trabalhadores, 1);
  assert.equal(summary.manobradores, 1);
  assert.equal(summary.total_pessoas, 2);
  assert.equal(summary.intemperies, 1);
  assert.equal(summary.etapas.preparacao, 250);
  assert.equal(summary.maquinas.laserComManobrador, 200);
  assert.equal(
    r.period({ periodo: "mês", mes: "2026-02" }).data_fim,
    "2026-02-28",
  );
});
test("dias trabalhados recebe periodo calculado e nao filtra fora a resposta agregada", async () => {
  const { data: d, modules: m } = loader({
    get: async (p, { params }) => {
      assert.equal(params.data_fim, "2026-02-28");
      return { data: { funcionario_nome: "João", total_dias: 12 } };
    },
  });
  const result = await d.list(
    m.modules.find((m) => m.key === "days"),
    users.admin,
    { periodo: "mês", mes: "2026-02", funcionario_id: 7 },
  );
  assert.equal(d.filtered(result, { data_inicio: "2026-02-01" }, "").length, 1);
});
test("formularios cobrem os workflows do web sem pedir IDs ao utilizador", () => {
  const { modules: m } = loader();
  for (const module of m.modules) {
    assert.ok(module.title);
    for (const field of module.fields || []) {
      assert.ok(!/\bID\b/.test(field.label));
    }
  }
  for (const key of [
    "documents",
    "categories",
    "orders",
    "movements",
    "occurrences",
    "notifications",
    "cardLinks",
    "driverLinks",
    "vehicles",
    "days",
  ])
    assert.ok(m.modules.some((m) => m.key === key));
  const usersModule = m.modules.find((m) => m.key === "users");
  assert.ok(usersModule.fields.some((f) => f.key === "funcao_codigos"));
});
test("nenhum menu nativo usa WebView ou link de pagina web", () => {
  const source = fs.readFileSync(root + "/screens/HomeScreen.tsx", "utf8");
  assert.match(source, /navigate\(["']NativeModule/);
  assert.doesNotMatch(source, /navigate\(['"]WebModule/);
  const native = fs.readFileSync(
    root + "/screens/NativeModuleScreen.tsx",
    "utf8",
  );
  assert.doesNotMatch(native, /WebView|apontamento\.unidal\.pt/);
});

test("rotas ativas do web possuem correspondencia nativa e adicoes futuras falham o teste", () => {
  const { modules: m } = loader();
  const app = fs
    .readFileSync(path.join(__dirname, "../../frontend/src/App.tsx"), "utf8")
    .split("// import React")[0]
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const routes = [...app.matchAll(/<Route\s+path="([^"]+)"/g)]
    .map((x) => x[1])
    .filter((x) => !["/login", "*"].includes(x));
  for (const route of routes) {
    const key = route.startsWith("/") ? route : "/" + route;
    assert.ok(
      m.webPaths[key.toLowerCase()],
      `Falta implementar rota web no mobile: ${key}`,
    );
    assert.ok(
      m.modules.some((module) => module.key === m.webPaths[key.toLowerCase()]),
    );
  }
});

test("exporta exemplos reais para verificacao dos contratos Python quando solicitado", async () => {
  if (!process.env.NATIVE_CONTRACT_OUTPUT) return;
  const output = {};
  let last;
  const { data: d, modules: m } = loader({
    request: async (r) => {
      last = r.data;
      return { data: { id: 1 } };
    },
    get: async () => ({ data: [] }),
  });
  for (const key of [
    "work",
    "users",
    "clients",
    "sites",
    "machines",
    "warehouse",
    "orders",
    "categories",
    "occurrences",
    "cards",
    "vehicles",
    "cardLinks",
    "driverLinks",
  ]) {
    const module = m.modules.find((m) => m.key === key);
    function sample(fields) {
      const v = d.defaults(fields);
      for (const f of fields) {
        if (f.type === "select" && f.source) v[f.key] = f.variantOf ? "M" : 1;
        else if (f.type === "select" && f.options)
          v[f.key] = f.initial || f.options[0];
        else if (f.type === "date") v[f.key] = "2026-12-29";
        else if (f.type === "array")
          v[f.key] = f.key === "itens" ? [sample(f.fields)] : [];
        else if (f.type === "text" || !f.type)
          v[f.key] =
            f.key === "email"
              ? "teste@example.com"
              : f.key === "matricula"
                ? "AA-00-AA"
                : f.key === "ultimos_quatro"
                  ? "1234"
                  : "Teste";
        else if (f.type === "password") v[f.key] = "Teste#12345";
      }
      return v;
    }
    await d.save(module, sample(module.fields), null, users.admin);
    output[key] = last;
  }
  fs.writeFileSync(process.env.NATIVE_CONTRACT_OUTPUT, JSON.stringify(output));
  assert.equal(Object.keys(output).length, 13);
});

test("alteracao de palavra-passe exige confirmacao e envia apenas o contrato da API", async () => {
  const calls = [];
  const { data: d, modules: m } = loader({
    request: async (r) => {
      calls.push(r);
      return { data: { ok: true } };
    },
  });
  const module = m.modules.find((m) => m.key === "password");
  await assert.rejects(
    d.save(
      module,
      {
        current_password: "Antiga#123",
        new_password: "Nova#12345",
        confirm_password: "Outra#12345",
      },
      null,
      users.operator,
    ),
    /não coincidem/,
  );
  assert.equal(calls.length, 0);
  await d.save(
    module,
    {
      current_password: "Antiga#123",
      new_password: "Nova#12345",
      confirm_password: "Nova#12345",
    },
    null,
    users.operator,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.new_password, "Nova#12345");
  assert.equal("confirm_password" in calls[0].data, false);
});

test("novos modulos mantem autorizacao e contratos multipart", async () => {
  const requests=[];
  const {modules:m,data:d}=loader({request:async r=>{requests.push(r);return {data:{id:5}};}});
  const module=k=>m.modules.find(x=>x.key===k);
  const holidays=module("holidays");
  assert.equal(holidays.canCreate(users.admin),false);
  assert.equal(holidays.canCreate(users.chief),true);
  await assert.rejects(()=>d.save(holidays,{usuario_id:3,data_inicio:"2027-01-03",data_fim:"2027-01-04"},null,users.admin),/Sem permissão/);
  assert.equal(d.canEdit(holidays,{pode_editar:false},users.chief),false);
  assert.equal(d.canEdit(holidays,{pode_editar:true},users.chief),true);
  await d.save(module("videos"),{titulo:"Formação",categoria_id:1,origem:"link",url_externa:"https://example.com/video",ativo:true},null,users.admin);
  assert.ok(requests.at(-1).data.entries.some(([k,v])=>k==="url_externa"&&v==="https://example.com/video"));
  await d.save(module("videos"),{titulo:"Alterado",categoria_id:1,origem:"link",url_externa:"https://example.com/novo",ativo:false},{id:5,origem:"link"},users.admin);
  assert.equal(requests.at(-1).data.ativo,false);
  assert.equal(requests.at(-1).data.entries,undefined);
  await assert.rejects(()=>d.save(module("fleet"),{},null,users.driver),/Sem permissão/);
  await d.save(module("fleetChecks"),{veiculo_id:3,data:"03/01/2027",itens:{dua:true,seguro:false,kit:null},cartoes:[{cartao_id:8,presente:false}],marcacoes:[],fotos:[{uri:"file://a",name:"a.jpg",mimeType:"image/jpeg"}],remover_fotos:[]},null,users.admin);
  const entries=requests.at(-1).data.entries;
  const payload=JSON.parse(entries.find(([k])=>k==="dados")[1]);
  assert.equal(payload.data,"2027-01-03");
  assert.equal(payload.itens.dua,true);
  assert.equal(payload.itens.seguro,false);
  assert.equal(payload.itens.kit,null);
  assert.equal(payload.cartoes[0].presente,false);
  assert.equal(entries.filter(([k])=>k==="fotos").length,1);
  assert.equal(payload.fotos,undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(holidays.mapQuery({data_inicio:"2027-01-01",data_fim:"2027-01-31",incluir_encerradas:true}))),{inicio:"2027-01-01",fim:"2027-01-31",incluir_encerradas:true});
});
