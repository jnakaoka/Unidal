import * as FS from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Print from "expo-print";
import { api } from "../services/api";
import { Row } from "./modules";
const html = (s: any) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
function base64(bytes: Uint8Array) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i],
      b = bytes[i + 1],
      c = bytes[i + 2];
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out +=
      chars[(n >>> 18) & 63] +
      chars[(n >>> 12) & 63] +
      (i + 1 < bytes.length ? chars[(n >>> 6) & 63] : "=") +
      (i + 2 < bytes.length ? chars[n & 63] : "=");
  }
  return out;
}
export function readable(v: any): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "Sim" : "Não";
  if (Array.isArray(v)) return v.map(readable).join("; ");
  if (typeof v === "object") {
    if (v.name || v.nome || v.matricula || v.titulo)
      return v.name || v.nome || v.matricula || v.titulo;
    return Object.entries(v)
      .filter(
        ([k]) =>
          ![
            "embedding",
            "hashed_password",
            "registro_id",
            "profile_stamp",
            "request_hash",
          ].includes(k),
      )
      .map(([k, x]) => k.replace(/_/g, " ") + ": " + readable(x))
      .join(" · ");
  }
  return String(v);
}
function cache() {
  if (!FS.cacheDirectory) throw Error("Armazenamento temporário indisponível.");
  return FS.cacheDirectory;
}
async function share(uri: string, mimeType?: string) {
  if (!(await Sharing.isAvailableAsync()))
    throw Error(
      "A partilha de ficheiros não está disponível neste dispositivo.",
    );
  await Sharing.shareAsync(uri, { mimeType });
}
export async function download(path: string, name: string) {
  const result = await api.get(path, { responseType: "arraybuffer" });
  const uri = cache() + Date.now() + "-" + name.replace(/[^\w.\-]/g, "_");
  await FS.writeAsStringAsync(uri, base64(new Uint8Array(result.data)), {
    encoding: FS.EncodingType.Base64,
  });
  await share(uri, result.headers["content-type"]);
}
export async function exportRows(title: string, rows: Row[], pdf = false) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  if (!keys.length) throw Error("Não existem dados para exportar.");
  if (pdf) {
    const result = await Print.printToFileAsync({
      html: `<html><meta charset="utf-8"><style>body{font-family:sans-serif}table{border-collapse:collapse;font-size:9px}td,th{border:1px solid #bbb;padding:4px}</style><h1>${html(title)}</h1><table><tr>${keys.map((k) => "<th>" + html(k.replace(/_/g, " ")) + "</th>").join("")}</tr>${rows.map((r) => "<tr>" + keys.map((k) => "<td>" + html(readable(r[k])) + "</td>").join("") + "</tr>").join("")}</table></html>`,
    });
    await share(result.uri, "application/pdf");
  } else {
    const quote = (v: any) =>
      '"' +
      readable(v)
        .replace(/^\s*[=+@-]/, "' $&")
        .replace(/"/g, '""') +
      '"';
    const csv =
      "\uFEFF" +
      [
        keys.map(quote).join(";"),
        ...rows.map((r) => keys.map((k) => quote(r[k])).join(";")),
      ].join("\r\n");
    const uri = cache() + "unidal-" + Date.now() + ".csv";
    await FS.writeAsStringAsync(uri, csv, { encoding: FS.EncodingType.UTF8 });
    await share(uri, "text/csv");
  }
}
