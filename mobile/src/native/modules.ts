import { additionalModules } from "./additionalModules";
import { Person, Permission, admin, hasFunction } from "./policy";
export type Row = Record<string, any>;
export type Field = {
  key: string;
  label: string;
  hidden?: boolean;
  integer?: boolean;
  multiple?: boolean;
  choices?: { id: any; nome: string }[];
  variantOf?: string;
  maxLength?: number;
  type?:
    | "text"
    | "number"
    | "date"
    | "password"
    | "bool"
    | "tri"
    | "select"
    | "multi"
    | "array"
    | "object"
    | "file";
  required?: boolean;
  source?: string;
  options?: string[];
  fields?: Field[];
  initial?: any;
  show?: (row: Row) => boolean;
  locked?: (u: Person, row: Row) => boolean;
  activeOnly?: boolean;
  valueKey?: string;
  filter?: (row: Row) => boolean;
};
export type Action = {
  label: string;
  method?: "post" | "put" | "patch" | "delete";
  path: (r: Row) => string;
  fields?: Field[];
  permission?: Permission;
  body?: (v: Row, r: Row, u: Person) => Row;
  initial?: (r: Row, u: Person) => Row;
  rowsKey?: string;
  when?: (r: Row) => boolean;
  download?: boolean;
  fileName?: (r: Row) => string;
  screen?: string;
};
export type Module = {
  key: string;
  title: string;
  path: string;
  permission: Permission;
  fields?: Field[];
  create?: boolean;
  edit?: boolean;
  remove?: boolean;
  editPermission?: Permission;
  createPermission?: Permission;
  actions?: Action[];
  filters?: Field[];
  query?: (u: Person) => Row;
  rowsKey?: string;
  links?: string[];
  initial?: (u: Person) => Row;
  prepare?: (v: Row, original: Row | null, u: Person) => Row;
  beforeEdit?: (r: Row) => Row;
  display?: string[];
  report?: boolean;
  autoLoad?: boolean;
  canCreate?: (u: Person) => boolean;
  editWhen?: (r: Row) => boolean;
  removePermission?: Permission;
  removeWhen?: (r: Row) => boolean;
  removeLabel?: string;
  detailPath?: (r: Row) => string;
  savePath?: (v: Row, original: Row | null) => string;
  multipart?: (original: Row | null) => boolean;
  mapQuery?: (filters: Row) => Row;
  toolbarActions?: Action[];
};
export const text = (key: string, label: string, required = false): Field => ({
  key,
  label,
  required,
});
export const num = (key: string, label: string, required = false): Field => ({
  key,
  label,
  type: "number",
  required,
  integer: [
    "quantidade",
    "estoque_fisico",
    "estoque_minimo",
    "estoque_inicial",
    "quantidade_enviada",
    "qtd",
    "validade_mes",
    "validade_ano",
  ].includes(key),
});
export const date = (key: string, label: string, required = false): Field => ({
  key,
  label,
  type: "date",
  required,
});
export const bool = (key: string, label: string, initial = false): Field => ({
  key,
  label,
  type: "bool",
  initial,
});
export const select = (
  key: string,
  label: string,
  source: string,
  required = false,
): Field => ({
  key,
  label,
  source,
  type: "select",
  required,
  activeOnly: true,
});
export const multi = (key: string, label: string, source: string): Field => ({
  key,
  label,
  source,
  type: "multi",
  activeOnly: true,
});
export const choice = (
  key: string,
  label: string,
  options: string[],
  initial?: string,
): Field => ({ key, label, type: "select", options, initial });
const array = (key: string, label: string, fields: Field[]): Field => ({
  key,
  label,
  type: "array",
  fields,
});
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const users = "/users/";
const active = users + "?is_active=true";
const works = "/obras/";
const clients = "/clientes/";
const companies = [
  "UNIDAL",
  "HPR",
  "HPNC",
  "ARUNCA",
  "UNISOL",
  "FLORIDAMPLITUDE",
];
const company = choice("empresa", "Empresa", companies);
const observation = text("observacao", "Observações");
const cardNotes = text("observacoes", "Observações");
export const stageFields = [
  "preparacao",
  "bruto",
  "colagem",
  "acabamento",
  "serragem",
  "coli",
  "optipav",
].map((key, i) =>
  bool(
    key,
    [
      "Preparação",
      "Bruto",
      "Colagem",
      "Acabamento",
      "Serragem",
      "Coli",
      "Optipav",
    ][i],
  ),
);
const machineNames: Record<string, string> = {
  manobradorApenas: "Manobrador apenas",
  laserComManobrador: "Laser com manobrador",
  poComManobrador: "Pó com manobrador",
  laserWS940CComManobrador: "Laser WS940C com manobrador",
  lazerYZ30ComManobrador: "Laser YZ30 com manobrador",
  manobrador: "Manobrador (quantidade)",
  soLaser: "Só laser",
  soPo: "Só pó",
  soMaqLaserWS940C: "Só máquina Laser WS940C",
  soMaqLazerYZ30: "Só máquina Laser YZ30",
};
const machineOptions: Field = {
  key: "intervencao_maquinas_opcoes",
  label: "Opções de máquina",
  type: "object",
  show: (v) => !!v.intervencao_maquinas,
  fields: [
    ...Object.entries(machineNames).map(([key, label]): Field => ({
      key,
      label,
      type: "object",
      fields: [
        bool("checked", label),
        text("m2", "m²"),
        company,
        ...(key === "manobrador"
          ? [{ ...num("qtd", "Quantidade"), initial: 1 }]
          : []),
        ...(key === "manobradorApenas"
          ? [
              select("manobrador_user_id", "Maquinista", active),
              bool("double_journey", "Dupla jornada"),
            ]
          : []),
      ],
    })),
    array("manobradores", "Maquinistas por opção", [
      select("user_id", "Funcionário", active, true),
      choice(
        "opcao",
        "Opção de máquina",
        Object.keys(machineNames).filter((k) => k.endsWith("ComManobrador")),
      ),
      text("m2", "m²"),
      bool("double_journey", "Dupla jornada"),
    ]),
  ],
};
const travelFields: Field[] = [
  text("matricula", "Matrícula (registo legado)"),
  text("maquinas_transportadas", "Máquinas transportadas (registo legado)"),
  select(
    "transporte_veiculo_id",
    "Veículo de transporte",
    "/veiculos/?ativo=true",
  ),
  multi(
    "transporte_maquina_ids",
    "Máquinas transportadas",
    "/maquinas/?ativo=true",
  ),
  text("origem", "Origem"),
  text("destino", "Destino"),
  num("km_rodados", "Quilómetros"),
  ...["origem", "destino"].flatMap((prefix) => [
    text(
      prefix + "_morada",
      (prefix === "origem" ? "Origem" : "Destino") + " · Morada",
    ),
    text(prefix + "_codigo_postal", "Código postal · " + prefix),
    text(prefix + "_regiao", "Região · " + prefix),
  ]),
];
export const periodFields: Field[] = [
  choice(
    "periodo",
    "Período",
    ["intervalo", "mês", "ano", "semana"],
    "intervalo",
  ),
  { ...text("mes", "Mês (AAAA-MM)"), show: (v) => v.periodo === "mês" },
  { ...text("ano", "Ano (AAAA)"), show: (v) => v.periodo === "ano" },
  {
    ...text("semana", "Semana (AAAA-W01)"),
    show: (v) => v.periodo === "semana",
  },
  choice(
    "ordenacao",
    "Ordenação por data",
    ["mais recentes", "mais antigos"],
    "mais recentes",
  ),
];
const reportFilters = [
  ...periodFields,
  date("data_inicio", "Desde"),
  date("data_fim", "Até"),
  select("cliente_id", "Cliente", clients),
  select("obra_id", "Obra", works),
  select("usuario_id", "Responsável", active),
  choice("empresa", "Empresa", companies),
];
const membershipFields = [
  select("user_id", "Funcionário", active, true),
  bool("intemperie", "Intempérie"),
  bool("double_journey", "Dupla jornada"),
];
export const modules: Module[] = [
  {
    key: "dashboard",
    title: "Resumo",
    path: "/registro-horas/",
    permission: "all",
    query: (u) => (admin(u) ? {} : { usuario_id: u.id }),
    report: true,
    display: ["data", "obra", "metros_quadrados", "equipa"],
  },
  {
    key: "work",
    title: "Registo de Trabalho",
    path: "/registro-horas/",
    permission: "all",
    create: true,
    edit: true,
    remove: true,
    editPermission: "all",
    filters: reportFilters,
    fields: [
      date("data", "Data", true),
      select("cliente_id", "Cliente", clients, true),
      select("obra_id", "Obra", works, true),
      text("metros_quadrados", "Produção (m²)"),
      ...stageFields,
      bool("double_journey_lider", "Dupla jornada do responsável"),
      array("equipa", "Equipa", membershipFields),
      bool("intervencao_maquinas", "Intervenção de máquinas"),
      machineOptions,
      ...travelFields,
      observation,
    ],
    query: (u) => (admin(u) ? {} : { usuario_id: u.id }),
    initial: (u) => ({ data: today(), equipa: [], usuario_id: u.id }),
    beforeEdit: (r) => ({
      ...r,
      cliente_id: r.cliente_id || r.cliente?.id,
      obra_id: r.obra_id || r.obra?.id,
    }),
    prepare: (v, r, u) => ({
      ...v,
      projeto_id: r?.projeto_id || 1,
      horas: r?.horas || 0,
      ...(!r ? { usuario_id: u.id } : {}),
      intervencao_maquinas_opcoes: v.intervencao_maquinas
        ? v.intervencao_maquinas_opcoes
        : null,
    }),
    display: [
      "data",
      "user",
      "cliente",
      "obra",
      "metros_quadrados",
      "equipa",
      "intervencao_maquinas_opcoes",
      "observacao",
    ],
  },
  {
    key: "production",
    title: "Obras e Produção",
    path: "/registro-horas/",
    permission: "admin",
    filters: [
      ...reportFilters,
      ...stageFields,
      choice(
        "filtro_maquinas",
        "Intervenção de máquinas",
        ["todos", "com", "sem", ...Object.keys(machineNames)],
        "todos",
      ),
    ],
    report: true,
    display: [
      "data",
      "user",
      "cliente",
      "obra",
      "metros_quadrados",
      ...stageFields.map((f) => f.key),
      "equipa",
      "intervencao_maquinas_opcoes",
      "observacao",
    ],
  },
  {
    key: "driversReport",
    title: "Motoristas e Transportes",
    path: "/registro-horas/",
    permission: "admin",
    filters: [
      ...reportFilters,
      select("transporte_veiculo_id", "Veículo", "/veiculos/"),
      select("maquina_id", "Máquina", "/maquinas/"),
      select("motorista_id", "Motorista", active),
      text("matricula", "Matrícula"),
      text("origem", "Origem"),
      text("destino", "Destino"),
    ],
    report: true,
    display: [
      "data",
      "user",
      "origem",
      "destino",
      "km_rodados",
      "transporte_veiculo_id",
      "transporte_maquina_ids",
    ],
  },
  {
    key: "days",
    title: "Dias Trabalhados",
    path: "/relatorio/dias-trabalhados",
    permission: "admin",
    autoLoad: false,
    filters: [
      ...periodFields,
      select("funcionario_id", "Funcionário", users, true),
      date("data_inicio", "Desde"),
      date("data_fim", "Até"),
    ],
    report: true,
    display: [
      "funcionario_nome",
      "total_dias",
      "datas_trabalhadas",
      "total_double_journeys",
      "double_journeys",
      "total_intemperies",
      "intemperies",
      "obras_por_dia",
    ],
  },
  {
    key: "users",
    title: "Utilizadores",
    path: "/users/",
    permission: "admin",
    create: true,
    edit: true,
    remove: true,
    fields: [
      text("name", "Nome", true),
      text("email", "Email", true),
      { key: "password", label: "Palavra-passe inicial", type: "password" },
      select("perfil_id", "Perfil", "/perfis/", true),
      { ...company, required: true },
      {
        ...multi(
          "funcao_codigos",
          "Funções operacionais",
          "/users/funcoes-disponiveis",
        ),
        valueKey: "codigo",
      },
      bool("is_active", "Ativo", true),
    ],
    beforeEdit: (r) => ({
      ...r,
      funcao_codigos: (r.funcoes || []).map((f: Row) => f.codigo),
    }),
    prepare: (v, r) => {
      const { password, ...rest } = v;
      return {
        ...rest,
        e_condutor: (v.funcao_codigos || []).includes("CONDUTOR"),
        ...(!r ? { password } : password ? { password } : {}),
      };
    },
    actions: [
      {
        label: "Redefinir palavra-passe",
        path: () => "/auth/admin-reset-password",
        fields: [
          {
            key: "new_password",
            label: "Nova palavra-passe",
            type: "password",
            required: true,
          },
          {
            key: "confirm_password",
            label: "Confirmar nova palavra-passe",
            type: "password",
            required: true,
          },
        ],
        body: (v, r) => {
          if (v.new_password !== v.confirm_password)
            throw Error("As palavras-passe não coincidem.");
          return { new_password: v.new_password, user_id: r.id };
        },
      },
    ],
    display: ["name", "email", "empresa", "perfil", "funcoes", "is_active"],
  },
  {
    key: "clients",
    title: "Clientes",
    path: clients,
    permission: "admin",
    create: true,
    edit: true,
    remove: true,
    fields: [text("nome", "Nome", true), bool("is_active", "Ativo", true)],
  },
  {
    key: "sites",
    title: "Obras",
    path: works,
    permission: "admin",
    create: true,
    edit: true,
    remove: true,
    fields: [
      text("nome", "Nome", true),
      select("cliente_id", "Cliente", clients, true),
      text("descricao", "Descrição"),
    ],
  },
  {
    key: "machines",
    title: "Máquinas",
    path: "/maquinas/",
    permission: "admin",
    create: true,
    edit: true,
    fields: [
      text("nome", "Nome", true),
      text("referencia", "Referência"),
      bool("ativo", "Ativa", true),
    ],
  },
  {
    key: "documents",
    title: "Documentos",
    path: "/documentos/",
    permission: "all",
    create: true,
    createPermission: "admin",
    remove: true,
    fields: [
      text("titulo", "Título", true),
      select("categoria_id", "Categoria", "/documentos/categorias", true),
      text("descricao", "Descrição"),
      { key: "ficheiro", label: "Ficheiro", type: "file", required: true },
    ],
    links: ["categories", "videos"],
    actions: [
      {
        label: "Descarregar",
        path: (r) => `/documentos/${r.id}/download`,
        download: true,
      },
      {
        label: "Versões",
        method: undefined,
        path: (r) => `/documentos/${r.id}/versoes`,
      },
      {
        label: "Publicar nova versão",
        permission: "admin",
        path: (r) => `/documentos/${r.id}/versoes`,
        fields: [
          { key: "ficheiro", label: "Ficheiro", type: "file", required: true },
        ],
      },
    ],
    display: [
      "titulo",
      "descricao",
      "categoria_id",
      "nome_original",
      "criado_em",
    ],
  },
  {
    key: "categories",
    title: "Categorias de Documentos",
    path: "/documentos/categorias",
    permission: "admin",
    create: true,
    edit: true,
    fields: [
      text("nome", "Nome", true),
      choice(
        "visibilidade",
        "Visibilidade",
        ["todos", "perfis", "usuarios", "admin"],
        "admin",
      ),
      {
        ...multi("perfil_ids", "Perfis autorizados", "/perfis/"),
        show: (v) => v.visibilidade === "perfis",
      },
      {
        ...multi("usuario_ids", "Utilizadores autorizados", users),
        show: (v) => v.visibilidade === "usuarios",
      },
    ],
    prepare: (v) => ({
      ...v,
      perfil_ids: v.visibilidade === "perfis" ? v.perfil_ids || [] : [],
      usuario_ids: v.visibilidade === "usuarios" ? v.usuario_ids || [] : [],
    }),
  },
  {
    key: "notifications",
    title: "Notificações",
    path: "/notificacoes/?limite=100",
    permission: "admin",
    rowsKey: "items",
    actions: [
      {
        label: "Marcar como lida",
        method: "patch",
        path: (r) => `/notificacoes/${r.id}/ler`,
        fields: [],
      },
      {
        label: "Histórico do apontamento",
        path: (r) => `/notificacoes/apontamentos/${r.registro_id}/historico`,
      },
    ],
    display: ["autor_nome", "resumo", "criado_em", "lida_em", "alteracoes"],
  },
  {
    key: "occurrences",
    title: "Ocorrências",
    path: "/ocorrencias/",
    permission: "operational",
    create: true,
    edit: true,
    remove: true,
    fields: [
      date("data", "Data", true),
      {
        ...select("chefe_equipe_id", "Chefe de equipa", active, true),
        filter: (r) =>
          (r.funcoes || []).some(
            (f: Row) => f.codigo === "CHEFE_EQUIPE" && f.is_active,
          ),
        locked: (u) => hasFunction(u, "CHEFE_EQUIPE") && !admin(u),
      },
      select("funcionario_id", "Funcionário", users, true),
      text("descricao", "Descrição", true),
      multi("testemunha_ids", "Testemunhas", active),
    ],
    initial: (u) => ({
      data: today(),
      ...(hasFunction(u, "CHEFE_EQUIPE") && !admin(u)
        ? { chefe_equipe_id: u.id }
        : {}),
    }),
    beforeEdit: (r) => ({
      ...r,
      testemunha_ids: (r.testemunhas || []).map((p: Row) => p.id),
    }),
    display: [
      "data",
      "chefe_equipe",
      "funcionario",
      "descricao",
      "testemunhas",
    ],
  },
  {
    key: "warehouse",
    title: "Armazém",
    path: "/materiais/catalogo",
    permission: "operational",
    create: true,
    edit: true,
    createPermission: "warehouse",
    editPermission: "warehouse",
    fields: [
      text("nome", "Nome", true),
      { ...text("unidade", "Unidade", true), initial: "un" },
      num("estoque_inicial", "Estoque inicial"),
      num("estoque_minimo", "Mínimo"),
      bool("controla_tamanho", "Controla tamanhos"),
      {
        ...array("tamanhos", "Tamanhos", [
          text("tamanho", "Tamanho", true),
          num("estoque_inicial", "Estoque inicial"),
          num("estoque_minimo", "Mínimo"),
        ]),
        show: (v) => v.controla_tamanho,
      },
    ],
    links: ["orders", "movements"],
    actions: [
      {
        label: "Entrada de estoque",
        permission: "warehouse",
        path: (r) => `/materiais/catalogo/${r.id}/entrada`,
        fields: [
          num("quantidade", "Quantidade", true),
          text("tamanho", "Tamanho (se aplicável)"),
          observation,
        ],
      },
      {
        label: "Ajustar inventário",
        permission: "warehouse",
        path: (r) => `/materiais/catalogo/${r.id}/ajuste`,
        fields: [
          num("estoque_fisico", "Contagem física", true),
          text("tamanho", "Tamanho (se aplicável)"),
          text("motivo", "Motivo", true),
        ],
      },
    ],
    prepare: (v, r) =>
      r
        ? { nome: v.nome, unidade: v.unidade, estoque_minimo: v.estoque_minimo }
        : v,
    display: [
      "nome",
      "unidade",
      "estoque_fisico",
      "estoque_reservado",
      "estoque_disponivel",
      "estoque_minimo",
      "tamanhos",
    ],
  },
  {
    key: "orders",
    title: "Pedidos de Materiais",
    path: "/materiais/pedidos",
    permission: "operational",
    create: true,
    createPermission: "chief",
    fields: [
      array("itens", "Itens", [
        select("material_id", "Material", "/materiais/catalogo", true),
        {
          ...select("tamanho", "Tamanho (se aplicável)", "/materiais/catalogo"),
          variantOf: "material_id",
        },
        { ...num("quantidade", "Quantidade", true), initial: 1 },
      ]),
      observation,
    ],
    actions: [
      {
        label: "Preparar itens",
        permission: "warehouse",
        path: (r) => `/materiais/pedidos/${r.id}/itens`,
        rowsKey: "itens",
      },
      {
        label: "Concluir pedido",
        permission: "warehouse",
        when: (r) => r.status !== "CONCLUIDO",
        path: (r) => `/materiais/pedidos/${r.id}/concluir`,
        fields: [
          text("motivo_parcial", "Motivo de conclusão parcial (se aplicável)"),
        ],
      },
    ],
    display: [
      "id",
      "solicitante_id",
      "status",
      "resultado",
      "observacao",
      "itens",
      "motivo_conclusao_parcial",
    ],
  },
  {
    key: "movements",
    title: "Movimentos de Estoque",
    path: "/materiais/movimentos?limite=100",
    permission: "warehouse",
    filters: [select("material_id", "Material", "/materiais/catalogo")],
    display: [
      "criado_em",
      "material_id",
      "tipo",
      "quantidade",
      "tamanho",
      "usuario_nome",
      "observacao",
    ],
  },
  {
    key: "cards",
    title: "Controlo de Cartões",
    path: "/cartoes/",
    permission: "admin",
    create: true,
    edit: true,
    fields: [
      text("nome", "Nome", true),
      text("identificador", "Identificador", true),
      choice(
        "tipo",
        "Tipo",
        ["bancario", "combustivel", "via_verde", "outro"],
        "combustivel",
      ),
      text("emissor", "Emissor"),
      { ...text("ultimos_quatro", "Últimos quatro dígitos"), maxLength: 4 },
      num("validade_mes", "Mês de validade"),
      num("validade_ano", "Ano de validade"),
      choice(
        "estado",
        "Estado",
        ["ativo", "bloqueado", "perdido", "cancelado", "expirado"],
        "ativo",
      ),
      cardNotes,
    ],
    links: ["vehicles", "cardLinks", "driverLinks"],
    actions: [
      {
        label: "Histórico do cartão",
        path: (r) => `/cartao-veiculo-associacoes/cartoes/${r.id}/historico`,
      },
      {
        label: "Transferir cartão",
        path: (r) => `/cartao-veiculo-associacoes/cartoes/${r.id}/transferir`,
        fields: [
          select(
            "veiculo_destino_id",
            "Veículo de destino",
            "/veiculos/?ativo=true",
            true,
          ),
          cardNotes,
        ],
      },
      {
        label: "Desassociar cartão",
        path: (r) => `/cartao-veiculo-associacoes/cartoes/${r.id}/desassociar`,
        fields: [],
      },
    ],
  },
  {
    key: "vehicles",
    title: "Veículos",
    path: "/veiculos/",
    permission: "admin",
    create: true,
    edit: true,
    fields: [
      text("matricula", "Matrícula", true),
      choice(
        "tipo",
        "Tipo",
        ["carrinha", "camiao", "automovel", "outro"],
        "carrinha",
      ),
      text("descricao", "Descrição"),
      text("seguradora", "Seguradora"),
      text("numero_apolice", "Apólice"),
      date("seguro_inicio", "Início do seguro"),
      date("seguro_vencimento", "Vencimento do seguro"),
      bool("ativo", "Ativo", true),
    ],
    actions: [
      {
        label: "Histórico de condutores",
        path: (r) => `/veiculo-condutor-associacoes/veiculos/${r.id}/historico`,
      },
    ],
  },
  {
    key: "cardLinks",
    title: "Associações Cartão / Veículo",
    path: "/cartao-veiculo-associacoes/",
    permission: "admin",
    create: true,
    fields: [
      select("cartao_id", "Cartão", "/cartoes/", true),
      select("veiculo_id", "Veículo", "/veiculos/?ativo=true", true),
      cardNotes,
    ],
    display: [
      "cartao",
      "veiculo",
      "associado_em",
      "desassociado_em",
      "observacoes",
    ],
  },
  {
    key: "driverLinks",
    title: "Associações Veículo / Condutor",
    path: "/veiculo-condutor-associacoes/",
    permission: "admin",
    create: true,
    fields: [
      select("veiculo_id", "Veículo", "/veiculos/?ativo=true", true),
      {
        ...select("condutor_id", "Condutor", active, true),
        filter: (r) =>
          r.e_condutor ||
          (r.funcoes || []).some(
            (f: Row) => f.codigo === "CONDUTOR" && f.is_active,
          ),
      },
      cardNotes,
    ],
    actions: [
      {
        label: "Histórico do condutor",
        path: (r) =>
          `/veiculo-condutor-associacoes/condutores/${r.condutor_id}/historico`,
      },
      {
        label: "Transferir condutor",
        path: (r) =>
          `/veiculo-condutor-associacoes/condutores/${r.condutor_id}/transferir`,
        fields: [
          select(
            "veiculo_destino_id",
            "Veículo de destino",
            "/veiculos/?ativo=true",
            true,
          ),
          cardNotes,
        ],
      },
      {
        label: "Desassociar condutor",
        path: (r) =>
          `/veiculo-condutor-associacoes/veiculos/${r.veiculo_id}/desassociar`,
        fields: [],
      },
    ],
    display: [
      "veiculo",
      "condutor",
      "associado_em",
      "desassociado_em",
      "observacoes",
    ],
  },
  {
    key: "password",
    title: "Alterar Palavra-passe",
    path: "/auth/change-password",
    permission: "all",
    autoLoad: false,
    create: true,
    fields: [
      {
        key: "current_password",
        label: "Palavra-passe atual",
        type: "password",
        required: true,
      },
      {
        key: "new_password",
        label: "Nova palavra-passe",
        type: "password",
        required: true,
      },
      {
        key: "confirm_password",
        label: "Confirmar nova palavra-passe",
        type: "password",
        required: true,
      },
    ],
    prepare: (v) => {
      if (v.new_password !== v.confirm_password)
        throw Error("As palavras-passe não coincidem.");
      return {
        current_password: v.current_password,
        new_password: v.new_password,
      };
    },
  },
];
modules.push(...additionalModules());
export const primaryModules = [
  "dashboard",
  "work",
  "production",
  "driversReport",
  "days",
  "documents",
  "videos",
  "holidays",
  "fleet",
  "notifications",
  "occurrences",
  "warehouse",
  "users",
  "clients",
  "sites",
  "cards",
  "machines",
  "password",
];

// Rotas do web ativo auditadas em main 8b021b1. O teste de paridade sinaliza novas rotas.
export const webPaths: Record<string, string> = {
  "/": "dashboard",
  "/dashboard": "dashboard",
  "/operador-dashboard": "dashboard",
  "/registro-horas": "work",
  "/relatorios": "production",
  "/relatoriosmotorista": "driversReport",
  "/relatorios/dias-trabalhados": "days",
  "/usuarios": "users",
  "/clientes": "clients",
  "/obras": "sites",
  "/controle-cartoes": "cards",
  "/maquinas": "machines",
  "/ocorrencias": "occurrences",
  "/estaleiro": "warehouse",
  "/documentos": "documents",
  "/notificacoes": "notifications",
  "/change-password": "password",
  "/ferias": "holidays",
  "/frota": "fleet",
};
for (const module of modules)
  for (const action of module.actions || [])
    action.permission ??= module.permission;
