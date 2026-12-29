import { Row } from "./modules";
export const stages = [
  "preparacao",
  "bruto",
  "colagem",
  "acabamento",
  "serragem",
  "coli",
  "optipav",
];
export function operators(row: Row) {
  const options = row.intervencao_maquinas_opcoes || {};
  const items = [...(options.manobradores || [])];
  for (const key of [
    "manobradorApenas",
    "laserComManobrador",
    "poComManobrador",
    "laserWS940CComManobrador",
    "lazerYZ30ComManobrador",
  ])
    if (options[key]?.checked && options[key].manobrador_user_id)
      items.push({
        user_id: options[key].manobrador_user_id,
        opcao: key,
        m2: options[key].m2,
        double_journey: options[key].double_journey,
      });
  return items;
}
export function productionSummary(rows: Row[]) {
  const out: Row = {
    apontamentos: rows.length,
    producao_m2: 0,
    quilometros: 0,
    trabalhadores: 0,
    manobradores: 0,
    intemperies: 0,
    duplas_jornadas: 0,
    etapas: {},
    maquinas: {},
    empresas: {},
  };
  const number = (x: any) => Number(String(x || 0).replace(",", ".")) || 0;
  for (const row of rows) {
    const ops = operators(row);
    const ids = new Set(ops.map((x: Row) => x.user_id));
    const workers = (row.equipa || []).filter(
      (m: Row) => !ids.has(m.user_id ?? m.user?.id),
    );
    out.producao_m2 += number(row.metros_quadrados);
    out.quilometros += number(row.km_rodados);
    out.trabalhadores += workers.length;
    out.manobradores +=
      ids.size ||
      (row.intervencao_maquinas_opcoes?.manobrador?.checked
        ? number(row.intervencao_maquinas_opcoes.manobrador.qtd) || 1
        : 0);
    out.intemperies += workers.filter((m: Row) => m.intemperie).length;
    out.duplas_jornadas +=
      (row.equipa || []).filter((m: Row) => m.double_journey).length +
      Number(!!row.double_journey_lider);
    for (const key of stages)
      if (row[key])
        out.etapas[key] = (out.etapas[key] || 0) + number(row.metros_quadrados);
    for (const [key, value] of Object.entries(
      row.intervencao_maquinas_opcoes || {},
    )) {
      const v = value as Row;
      if (key !== "manobradores" && v?.checked)
        out.maquinas[key] = (out.maquinas[key] || 0) + number(v.m2);
    }
    for (const member of workers) {
      const company = member.user?.empresa || "Sem empresa";
      out.empresas[company] = (out.empresas[company] || 0) + 1;
    }
  }
  out.total_pessoas = out.trabalhadores + out.manobradores;
  return out;
}
export function period(values: Row): Row {
  const v = { ...values };
  if (v.periodo === "mês" && v.mes) {
    if (!/^\d{4}-\d{2}$/.test(v.mes)) throw Error("Indique o mês em AAAA-MM.");
    const [y, m] = v.mes.split("-").map(Number);
    if (m < 1 || m > 12) throw Error("Mês inválido.");
    v.data_inicio = v.mes + "-01";
    v.data_fim = v.mes + "-" + new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  if (v.periodo === "ano" && v.ano) {
    if (!/^\d{4}$/.test(String(v.ano))) throw Error("Ano inválido.");
    v.data_inicio = v.ano + "-01-01";
    v.data_fim = v.ano + "-12-31";
  }
  if (v.periodo === "semana" && v.semana) {
    const match = /^(\d{4})-W(\d{2})$/i.exec(v.semana);
    if (!match || +match[2] < 1 || +match[2] > 53)
      throw Error("Indique a semana em AAAA-W01.");
    const jan4 = new Date(Date.UTC(+match[1], 0, 4));
    const day = jan4.getUTCDay() || 7;
    jan4.setUTCDate(jan4.getUTCDate() - day + 1 + (+match[2] - 1) * 7);
    v.data_inicio = jan4.toISOString().slice(0, 10);
    jan4.setUTCDate(jan4.getUTCDate() + 6);
    v.data_fim = jan4.toISOString().slice(0, 10);
  }
  if (v.data_inicio && v.data_fim && v.data_inicio > v.data_fim)
    throw Error("A data inicial não pode ser posterior à data final.");
  delete v.periodo;
  delete v.mes;
  delete v.ano;
  delete v.semana;
  delete v.ordenacao;
  return v;
}
