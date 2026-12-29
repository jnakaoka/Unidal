import type { Action, Field, Module, Row } from "./modules";
import { hasFunction } from "./policy";
const text = (key: string, label: string, required = false): Field => ({
  key,
  label,
  required,
  type: "text",
});
const number = (key: string, label: string, required = false): Field => ({
  key,
  label,
  required,
  type: "number",
  integer: true,
});
const date = (key: string, label: string, required = false): Field => ({
  key,
  label,
  required,
  type: "date",
});
const select = (
  key: string,
  label: string,
  source: string,
  required = false,
): Field => ({ key, label, source, required, type: "select" });
const options = (
  key: string,
  label: string,
  values: string[],
  required = false,
): Field => ({ key, label, options: values, required, type: "select" });
const bool = (key: string, label: string, initial = false): Field => ({
  key,
  label,
  type: "bool",
  initial,
});
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
export function monthPeriod(iso = today()) {
  const [year, month] = iso.split("-").map(Number);
  return {
    data_inicio: `${year}-${String(month).padStart(2, "0")}-01`,
    data_fim: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  };
}
const validities: Field[] = [
  date("revisao_data", "Próxima revisão"),
  number("revisao_km", "Quilómetros da próxima revisão"),
  date("seguro_validade", "Validade do seguro"),
  date("inspecao_validade", "Validade da inspeção"),
  date("extintor_validade", "Validade do extintor"),
  date("kit_validade", "Validade do kit"),
];
const markerFields: Field[] = [
  options(
    "tipo",
    "Tipo",
    ["revisao", "oficina", "inspecao", "seguro", "outro"],
    true,
  ),
  text("descricao", "Descrição"),
  date("data", "Data", true),
  text("hora", "Hora (HH:MM)"),
];
const checklist: [string, string][] = [
  ["dua", "Documento Único Automóvel"],
  ["seguro", "Certificado de seguro"],
  ["inspecao", "Comprovativo de inspeção"],
  ["declaracao", "Declaração amigável"],
  ["extintor", "Extintor"],
  ["kit", "Primeiros socorros"],
  ["colete", "Colete refletor"],
  ["triangulo", "Triângulo"],
];
const checkFields: Field[] = [
  select("veiculo_id", "Viatura", "/frota/viaturas", true),
  date("data", "Data", true),
  select("responsavel_id", "Responsável", "/users/"),
  number("km", "Quilometragem"),
  ...validities,
  {
    key: "itens",
    label: "Documentação e segurança",
    type: "object",
    fields: checklist.map(([key, label]) => ({ key, label, type: "tri" })),
  },
  {
    key: "cartoes",
    label: "Cartões verificados",
    type: "array",
    fields: [
      select("cartao_id", "Cartão (cadastro existente)", "/cartoes/", true),
      { key: "presente", label: "Presença", type: "tri" },
    ],
  },
  text("observacao", "Observação"),
  {
    key: "marcacoes",
    label: "Marcações",
    type: "array",
    fields: [
      { ...number("id", "Marcação existente"), hidden: true },
      ...markerFields,
    ],
  },
  {
    key: "fotos",
    label: "Fotografias (máximo de 8 no total, JPEG/PNG/WebP até 8 MB cada)",
    type: "file",
    multiple: true,
  },
  {
    key: "remover_fotos",
    label: "Retirar fotografias existentes",
    type: "multi",
    choices: [],
  },
];
export function additionalModules(): Module[] {
  return [
    {
      key: "videos",
      title: "Vídeos de formação",
      path: "/videos-formacao/",
      permission: "all",
      create: true,
      edit: true,
      createPermission: "admin",
      links: ["categories"],
      initial: () => ({ origem: "link", ativo: true }),
      multipart: (original) => !original,
      fields: [
        text("titulo", "Título", true),
        text("descricao", "Descrição"),
        select("categoria_id", "Categoria", "/documentos/categorias", true),
        options("origem", "Origem", ["link", "ficheiro"], true),
        {
          ...text("url_externa", "Link HTTPS"),
          show: (r) => r.origem === "link",
        },
        {
          key: "ficheiro",
          label: "Vídeo MP4 ou WebM",
          type: "file",
          show: (r) => r.origem === "ficheiro",
        },
        bool("ativo", "Ativo", true),
      ],
      prepare: (v, original) => {
        if (original) {
          if (v.origem !== original.origem)
            throw Error(
              "A origem do vídeo não pode ser alterada. Publique outro vídeo.",
            );
          return {
            titulo: v.titulo,
            descricao: v.descricao,
            categoria_id: v.categoria_id,
            ativo: v.ativo,
            url_externa: v.origem === "link" ? v.url_externa : null,
          };
        }
        if (v.origem === "ficheiro" && !v.ficheiro)
          throw Error("Selecione um vídeo.");
        if (v.origem === "link" && !v.url_externa)
          throw Error("Indique o link HTTPS.");
        return v;
      },
      actions: [
        {
          label: "Ver vídeo",
          path: (r) => `/videos-formacao/${r.id}/ficheiro`,
          screen: "TrainingVideo",
        },
      ],
      display: ["titulo", "descricao", "origem", "ativo", "criado_em"],
    },
    {
      key: "holidays",
      title: "Calendário de férias",
      path: "/ferias/",
      permission: "all",
      create: true,
      createPermission: "all",
      canCreate: (u) => hasFunction(u, "CHEFE_EQUIPE"),
      edit: true,
      editPermission: "all",
      editWhen: (r) => r.pode_editar === true,
      remove: true,
      removePermission: "all",
      removeWhen: (r) => r.pode_cancelar === true,
      removeLabel: "Cancelar pedido",
      mapQuery: (f) => {
        const p = monthPeriod();
        return {
          inicio: f.data_inicio || p.data_inicio,
          fim: f.data_fim || p.data_fim,
          incluir_encerradas: !!f.incluir_encerradas,
        };
      },
      filters: [
        date("data_inicio", "Início do período"),
        date("data_fim", "Fim do período"),
        bool("incluir_encerradas", "Incluir recusados e cancelados"),
      ],
      fields: [
        select("usuario_id", "Funcionário", "/ferias/funcionarios", true),
        date("data_inicio", "Início das férias", true),
        date("data_fim", "Fim das férias", true),
        text("observacao", "Observação"),
      ],
      prepare: (v, o) =>
        o
          ? {
              data_inicio: v.data_inicio,
              data_fim: v.data_fim,
              observacao: v.observacao,
            }
          : v,
      actions: [
        {
          label: "Decidir pedido",
          method: "patch",
          permission: "admin",
          when: (r) => r.estado === "pendente",
          path: (r) => `/ferias/${r.id}/decisao`,
          fields: [
            options("estado", "Decisão", ["aprovada", "reprovada"], true),
            text("motivo", "Motivo (obrigatório na recusa)"),
          ],
        },
      ],
      display: [
        "nome",
        "empresa",
        "data_inicio",
        "data_fim",
        "estado",
        "observacao",
        "motivo_decisao",
        "criado_por_nome",
        "decidido_por_nome",
      ],
    },
    {
      key: "fleet",
      title: "Gestão de viaturas",
      path: "/frota/viaturas",
      permission: "admin",
      create: true,
      edit: true,
      links: ["fleetChecks", "fleetKm", "fleetMarkers", "fleetAlerts", "cards"],
      initial: () => ({ tipo: "carrinha", ativo: true }),
      fields: [
        text("matricula", "Matrícula", true),
        options(
          "tipo",
          "Tipo",
          ["carrinha", "camiao", "automovel", "outro"],
          true,
        ),
        text("descricao", "Descrição"),
        options("empresa", "Empresa", [
          "UNIDAL",
          "UNISOL",
          "HPR",
          "HPNC",
          "ARUNCA",
          "FLORIDAMPLITUDE",
        ]),
        bool("ativo", "Ativa", true),
        text("seguradora", "Seguradora"),
        text("numero_apolice", "Apólice"),
        date("seguro_inicio", "Início do seguro"),
        ...validities,
      ],
      toolbarActions: [
        {
          label: "Exportar frota em Excel",
          download: true,
          path: () => "/frota/exportar.xlsx",
          fileName: () => "frota.xlsx",
          permission: "admin",
        },
      ],
      actions: [
        {
          label: "Cartões associados",
          path: (r) => `/frota/viaturas/${r.id}/cartoes`,
          permission: "admin",
        },
      ],
      display: [
        "matricula",
        "descricao",
        "tipo",
        "empresa",
        "ativo",
        "km",
        "cartoes",
        "verificacao",
        "alertas",
        ...validities.map((f) => f.key),
      ],
    },
    {
      key: "fleetChecks",
      title: "Verificações de viaturas",
      path: "/frota/verificacoes",
      permission: "admin",
      create: true,
      edit: true,
      remove: true,
      removeLabel: "Cancelar verificação",
      removeWhen: (r) => !r.cancelada,
      editWhen: (r) => !r.cancelada,
      detailPath: (r) => `/frota/verificacoes/${r.id}`,
      beforeEdit: (r) => ({
        ...r,
        marcacoes: (r.marcacoes || []).filter(
          (m: Row) => m.estado === "agendada",
        ),
      }),
      initial: (u) => ({ data: today(), responsavel_id: u.id }),
      fields: checkFields,
      multipart: () => true,
      prepare: (v, o) => {
        const { fotos, remover_fotos, ...rest } = v;
        const remaining =
          (o?.fotos?.length || 0) -
          (remover_fotos?.length || 0) +
          (fotos?.length || 0);
        if (remaining > 8)
          throw Error("São permitidas até oito fotografias por verificação.");
        if ((fotos || []).some((f: Row) => f.size > 8 * 1024 * 1024))
          throw Error("Cada fotografia deve ter até 8 MB.");
        rest.cartoes = (rest.cartoes || []).map((c: Row) => ({
          cartao_id: c.cartao_id,
          presente: c.presente,
        }));
        rest.marcacoes = (rest.marcacoes || []).map((m: Row) => ({
          ...m,
          id: m.id || undefined,
          hora: m.hora || null,
        }));
        return {
          dados: JSON.stringify({
            ...rest,
            remover_fotos: remover_fotos || [],
          }),
          fotos: fotos || [],
        };
      },
      actions: [
        {
          label: "Descarregar PDF",
          download: true,
          path: (r) => `/frota/verificacoes/${r.id}/pdf`,
          fileName: (r) => `verificacao-${r.id}.pdf`,
          permission: "admin",
        },
      ],
      display: [
        "matricula",
        "empresa",
        "data",
        "responsavel_nome",
        "km",
        "itens",
        "cartoes",
        "observacao",
        "marcacoes",
        "fotos",
        "cancelada",
      ],
    },
    {
      key: "fleetKm",
      title: "Quilometragem",
      path: "/frota/km",
      permission: "admin",
      create: true,
      remove: true,
      removeLabel: "Cancelar leitura",
      removeWhen: (r) => !r.cancelado && !r.verificacao_id,
      initial: () => ({ data: today() }),
      fields: [
        select("veiculo_id", "Viatura", "/frota/viaturas", true),
        date("data", "Data", true),
        number("km", "Quilómetros", true),
      ],
      savePath: (v) => `/frota/viaturas/${v.veiculo_id}/km`,
      prepare: (v) => v,
      display: [
        "veiculo_id",
        "data",
        "km",
        "usuario_nome",
        "verificacao_id",
        "cancelado",
      ],
    },
    {
      key: "fleetMarkers",
      title: "Marcações da frota",
      path: "/frota/marcacoes",
      permission: "admin",
      create: true,
      edit: true,
      fields: [
        select("veiculo_id", "Viatura", "/frota/viaturas", true),
        ...markerFields,
        options("estado", "Estado", ["agendada", "concluida", "cancelada"]),
      ],
      initial: () => ({ tipo: "revisao", estado: "agendada" }),
      savePath: (v, o) =>
        o
          ? `/frota/marcacoes/${o.id}`
          : `/frota/viaturas/${v.veiculo_id}/marcacoes`,
      prepare: (v) => ({ ...v, hora: v.hora || null }),
      actions: [
        {
          label: "Adicionar ao calendário",
          download: true,
          permission: "admin",
          path: (r) => `/frota/marcacoes/${r.id}/calendario.ics`,
          fileName: (r) => `marcacao-${r.id}.ics`,
        },
      ],
      display: ["veiculo_id", "tipo", "descricao", "data", "hora", "estado"],
    },
    {
      key: "fleetAlerts",
      rowsKey: "items",
      title: "Alertas da frota",
      path: "/frota/alertas",
      permission: "admin",
      display: ["matricula", "tipo", "mensagem", "nivel"],
    },
  ];
}
