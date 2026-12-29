export type Person = {
  id: number;
  name?: string;
  perfil?: { nome: string; is_active?: boolean } | string | null;
  is_active?: boolean;
  funcoes?: { codigo: string; is_active: boolean }[];
};
export type Permission =
  "all" | "admin" | "operational" | "warehouse" | "chief";
export const role = (u: Person | null) =>
  String(typeof u?.perfil === "string" ? u.perfil : u?.perfil?.nome || "")
    .trim()
    .toLowerCase();
export const admin = (u: Person | null) =>
  ["admin", "administrador"].includes(role(u));
export const hasFunction = (u: Person | null, code: string) =>
  !!u?.funcoes?.some((f) => f.is_active && f.codigo === code);
export function allowed(u: Person | null, permission: Permission = "all") {
  if (
    !u ||
    u.is_active === false ||
    (typeof u.perfil === "object" && u.perfil?.is_active === false) ||
    !["admin", "administrador", "operador", "motorista"].includes(role(u))
  )
    return false;
  if (permission === "all" || admin(u)) return true;
  if (permission === "admin" || role(u) !== "operador") return false;
  if (permission === "chief") return hasFunction(u, "CHEFE_EQUIPE");
  if (permission === "warehouse")
    return hasFunction(u, "RESPONSAVEL_ESTALEIRO");
  return (
    hasFunction(u, "CHEFE_EQUIPE") || hasFunction(u, "RESPONSAVEL_ESTALEIRO")
  );
}
