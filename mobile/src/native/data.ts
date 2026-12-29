import { api } from "../services/api";
import { Field, Module, Row, Action } from "./modules";
import { period } from "./reports";
import { allowed, admin, Person } from "./policy";
export const message = (e: any): string => {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d))
    return d.map((x) => String(x.msg || "Campo inválido")).join("\n");
  return !e?.response && e?.isAxiosError
    ? "Não foi possível confirmar a operação. Recarregue os dados antes de repetir."
    : e?.message || "Não foi possível concluir.";
};
export function defaults(fields: Field[], initial: Row = {}): Row {
  return Object.fromEntries(
    fields.map((f) => [
      f.key,
      initial[f.key] ??
        (f.initial !== undefined
          ? f.initial
          : f.type === "tri"
            ? null
            : f.type === "bool"
              ? false
              : f.type === "array" || f.type === "multi"
                ? []
                : f.type === "object"
                  ? defaults(f.fields || [])
                  : ""),
    ]),
  );
}
export function dateValue(value: string) {
  const s = value.trim();
  if (!s) return "";
  const parts = s.includes("/") ? s.split("/").reverse() : s.split("-");
  if (
    parts.length !== 3 ||
    !/^\d{4}$/.test(parts[0]) ||
    !/^\d{1,2}$/.test(parts[1]) ||
    !/^\d{1,2}$/.test(parts[2])
  )
    throw Error("Indique uma data válida (DD/MM/AAAA).");
  const [y, m, d] = parts.map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  )
    throw Error("Data inválida.");
  return `${parts[0]}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
export function serialize(fields: Field[], values: Row): Row {
  const result: Row = {};
  for (const f of fields) {
    if (f.show && !f.show(values)) continue;
    const v = values[f.key];
    if (
      f.required &&
      (v === null ||
        v === undefined ||
        v === "" ||
        (Array.isArray(v) && !v.length))
    )
      throw Error("Preencha " + f.label + ".");
    if (v === undefined || v === null || v === "") {
      if (f.type === "select" || f.type === "date" || f.type === "tri")
        result[f.key] = null;
      else if (v === "" && (f.type === "text" || !f.type)) result[f.key] = "";
      continue;
    }
    if (f.type === "number") {
      const n = Number(String(v).replace(",", "."));
      if (!Number.isFinite(n))
        throw Error(f.label + ": indique um número válido.");
      if (f.integer && !Number.isInteger(n))
        throw Error(f.label + ": indique um número inteiro.");
      result[f.key] = n;
    } else if (f.type === "date") result[f.key] = dateValue(v);
    else if (f.type === "object") result[f.key] = serialize(f.fields || [], v);
    else if (f.type === "array")
      result[f.key] = v.map((row: Row) => serialize(f.fields || [], row));
    else result[f.key] = v;
  }
  return result;
}
export async function list(module: Module, user: Person, filters: Row = {}) {
  if (!allowed(user, module.permission))
    throw Error("Sem permissão para este módulo.");
  const mapped = module.mapQuery ? module.mapQuery(filters) : period(filters);
  const params = { ...(module.query?.(user) || {}), ...mapped };
  if (module.key === "work" && !admin(user)) params.usuario_id = user.id;
  if (
    module.key === "days" &&
    (!params.funcionario_id || !params.data_inicio || !params.data_fim)
  )
    throw Error("Selecione funcionário e período completos.");
  const response = await api.get(module.path, { params });
  const rows = module.rowsKey ? response.data[module.rowsKey] : response.data;
  if (module.rowsKey && response.data.total > rows.length) {
    for (
      let offset = rows.length;
      offset < response.data.total;
      offset += 100
    ) {
      const next = await api.get(module.path, {
        params: { ...params, offset },
      });
      rows.push(...(next.data[module.rowsKey] || []));
    }
  }
  return (Array.isArray(rows) ? rows : [rows])
    .filter(Boolean)
    .filter(
      (r: Row) =>
        !["work", "dashboard"].includes(module.key) ||
        admin(user) ||
        r.usuario_id === user.id,
    );
}
export async function readSource(source: string) {
  const r = await api.get(source);
  return Array.isArray(r.data) ? r.data : r.data.items || [];
}
export const labelOf = (r: Row) =>
  String(
    r.name ||
      r.nome ||
      r.matricula ||
      r.titulo ||
      r.codigo ||
      r.descricao ||
      "Referência " + r.id,
  );
export const normalize = (s: any): string =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export function filtered(rows: Row[], filters: Row, search: string) {
  return rows.filter((r) => {
    if (search && !normalize(JSON.stringify(r)).includes(normalize(search)))
      return false;
    for (const [key, val] of Object.entries(filters)) {
      if (val === "" || val === null || val === undefined || val === false)
        continue;
      if (
        key === "data_inicio" &&
        (r.data || r.criado_em) &&
        String(r.data || r.criado_em).slice(0, 10) < val
      )
        return false;
      else if (
        key === "data_fim" &&
        (r.data || r.criado_em) &&
        String(r.data || r.criado_em).slice(0, 10) > val
      )
        return false;
      else if (
        [
          "cliente_id",
          "obra_id",
          "usuario_id",
          "transporte_veiculo_id",
        ].includes(key) &&
        r[key] !== undefined &&
        r[key] !== val
      )
        return false;
      else if (
        key === "empresa" &&
        !normalize(JSON.stringify([r.user?.empresa, r.equipa])).includes(
          normalize(val),
        )
      )
        return false;
      else if (
        key === "maquina_id" &&
        !(r.transporte_maquina_ids || []).includes(val)
      )
        return false;
      else if (key === "motorista_id" && r.usuario_id !== val) return false;
      else if (
        ["matricula", "origem", "destino"].includes(key) &&
        !normalize(r[key]).includes(normalize(val))
      )
        return false;
      else if (key === "filtro_maquinas" && val !== "todos") {
        if (val === "com" && !r.intervencao_maquinas) return false;
        if (val === "sem" && r.intervencao_maquinas) return false;
        if (
          !["com", "sem"].includes(val) &&
          !r.intervencao_maquinas_opcoes?.[val]?.checked
        )
          return false;
      } else if (typeof val === "boolean" && val && !r[key]) return false;
    }
    return true;
  });
}
export function canEdit(module: Module, row: Row, user: Person) {
  return (
    !!module.edit &&
    (!module.editWhen || module.editWhen(row)) &&
    allowed(user, module.editPermission || "admin") &&
    (module.key !== "work" || admin(user) || row.usuario_id === user.id)
  );
}
export async function save(
  module: Module,
  values: Row,
  original: Row | null,
  user: Person,
) {
  if (
    !allowed(user, module.permission) ||
    !(original
      ? canEdit(module, original, user)
      : allowed(user, module.createPermission || module.permission) &&
        (!module.canCreate || module.canCreate(user)))
  )
    throw Error("Sem permissão para guardar.");
  let body = serialize(module.fields || [], values);
  body = module.prepare?.(body, original, user) || body;
  const path =
    module.savePath?.(body, original) ||
    (original
      ? module.path.replace(/\/$/, "") + "/" + original.id
      : module.path);
  if (module.key === "work") {
    if (body.transporte_veiculo_id) {
      const vehicles = await readSource("/veiculos/");
      body.matricula =
        vehicles.find((r: Row) => r.id === body.transporte_veiculo_id)
          ?.matricula ||
        body.matricula ||
        null;
    }
    if (body.transporte_maquina_ids?.length) {
      const machines = await readSource("/maquinas/");
      body.maquinas_transportadas = machines
        .filter((r: Row) => body.transporte_maquina_ids.includes(r.id))
        .map(labelOf)
        .join(", ");
    }
  }
  return (
    await api.request({
      method: original ? "put" : "post",
      url: path,
      data: multipart(body, module.multipart?.(original)),
    })
  ).data;
}
export function multipart(body: Row, force = false) {
  const isFile = (v: any) => v && typeof v === "object" && v.uri && v.name;
  if (
    !force &&
    !Object.values(body).some(
      (v) => isFile(v) || (Array.isArray(v) && v.some(isFile)),
    )
  )
    return body;
  const form = new FormData();
  for (const [k, v] of Object.entries(body)) {
    if (v === null || v === undefined) continue;
    const appendFile = (f: any) =>
      form.append(k, {
        uri: f.uri,
        name: f.name,
        type: f.mimeType || "application/octet-stream",
      } as any);
    if (isFile(v)) appendFile(v);
    else if (Array.isArray(v) && v.every(isFile)) v.forEach(appendFile);
    else form.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  return form;
}
export async function execute(
  action: Action,
  row: Row,
  values: Row,
  user: Person,
) {
  if (!allowed(user, action.permission || "all")) throw Error("Sem permissão.");
  const payload =
    action.body?.(serialize(action.fields || [], values), row, user) ||
    serialize(action.fields || [], values);
  const method = action.method || (action.fields ? "post" : "get");
  return (
    await api.request({
      method,
      url: action.path(row),
      ...(method === "get" ? {} : { data: multipart(payload) }),
    })
  ).data;
}
