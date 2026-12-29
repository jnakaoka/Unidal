import HolidayCalendar from "../native/HolidayCalendar";
import { monthPeriod } from "../native/additionalModules";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import {
  AppText as Text,
  AppTextInput as Input,
} from "../components/AppTypography";
import { useAuth } from "../contexts/AuthContext";
import {
  Action,
  Field,
  Module,
  modules,
  Row,
  num,
  text,
  select,
} from "../native/modules";
import { allowed, admin, Person } from "../native/policy";
import {
  canEdit,
  defaults,
  execute,
  filtered,
  labelOf,
  list,
  message,
  save,
  serialize,
  readSource,
} from "../native/data";
import { Button, Fields, styles } from "../native/Fields";
import { download, exportRows, readable } from "../native/files";
import { api } from "../services/api";
import { obterSituacaoValidadeCartao } from "../native/cardValidity";
import { period, productionSummary } from "../native/reports";
import { faceAttendanceApi } from "../services/faceAttendance";
export default function NativeModuleScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const module = modules.find((m) => m.key === route.params?.moduleKey);
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Row>({});
  const [applied, setApplied] = useState<Row>({});
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lookupNames, setLookupNames] = useState<
    Record<string, Record<string, string>>
  >({});
  useEffect(() => {
    let mounted = true;
    const sources: Record<string, string> =
      module?.key === "orders" || module?.key === "movements"
        ? { material: "/materiais/catalogo", usuario: "/users/" }
        : module?.key === "documents"
          ? { categoria: "/documentos/categorias" }
          : {};
    Promise.allSettled(
      Object.entries(sources).map(
        async ([key, path]) =>
          [
            key,
            Object.fromEntries(
              (await readSource(path)).map((r: Row) => [r.id, labelOf(r)]),
            ),
          ] as const,
      ),
    ).then((results) => {
      if (mounted)
        setLookupNames(
          Object.fromEntries(
            results
              .filter(
                (
                  r,
                ): r is PromiseFulfilledResult<
                  readonly [string, { [k: string]: string }]
                > => r.status === "fulfilled",
              )
              .map((r) => r.value),
          ),
        );
    });
    return () => {
      mounted = false;
    };
  }, [module?.key, user?.id]);
  function friendly(value: any): any {
    if (Array.isArray(value)) return value.map(friendly);
    if (!value || typeof value !== "object") return value;
    const out: Row = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith("_")) continue;
      const key = k.replace(/_/g, " ");
      if (
        [
          "material_id",
          "material_solicitado_id",
          "material_enviado_id",
        ].includes(k)
      )
        out[key.replace(" id", "")] =
          lookupNames.material?.[String(v)] ||
          (v ? "Material indisponível" : "—");
      else if (
        ["usuario_id", "solicitante_id"].includes(k) &&
        lookupNames.usuario
      )
        out[key.replace(" id", "")] =
          lookupNames.usuario[String(v)] || "Utilizador indisponível";
      else if (k === "categoria_id" && lookupNames.categoria)
        out.Categoria =
          lookupNames.categoria[String(v)] || "Categoria indisponível";
      else out[key] = friendly(v);
    }
    return out;
  }
  const [faceEnabled, setFaceEnabled] = useState(false);
  useEffect(() => {
    let mounted = true;
    if (
      module?.key === "work" &&
      process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED === "true"
    )
      faceAttendanceApi
        .capabilities()
        .then((c) => {
          if (mounted) setFaceEnabled(c.enabled);
        })
        .catch(() => {
          if (mounted) setFaceEnabled(false);
        });
    return () => {
      mounted = false;
    };
  }, [module?.key, user?.id]);
  const [selected, setSelected] = useState<Row | null>(null);
  const [form, setForm] = useState<{
    fields: Field[];
    value: Row;
    original: Row | null;
    action?: Action;
    title: string;
  } | null>(null);
  const [extra, setExtra] = useState<Row[] | null>(null);
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const alive = useRef(true);
  const request = useRef(0);
  const permitted = !!module && allowed(user, module.permission);
  async function load(filters = filter) {
    if (!permitted || !module || !user || lock.current) return;
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const result = await list(
        module,
        user,
        serialize(module.filters || [], filters),
      );
      if (alive.current && id === request.current) {
        setRows(result);
        setApplied(period(serialize(module.filters || [], filters)));
        setPage(0);
        setSelected(null);
      }
    } catch (e) {
      if (alive.current && id === request.current) setError(message(e));
    } finally {
      if (alive.current && id === request.current) setBusy(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    setRows([]);
    setFilter({});
    setApplied({});
    setSelected(null);
    setForm(null);
    setExtra(null);
    setNotice("");
    setError("");
    if (module?.autoLoad !== false) void load({});
    return () => {
      alive.current = false;
      ++request.current;
    };
  }, [module?.key, user?.id]);
  useFocusEffect(
    React.useCallback(() => {
      if (module?.autoLoad !== false) void load();
    }, [module?.key, user?.id]),
  );
  async function open(original: Row | null) {
    if (!module || !user) return;
    try {
      if (original && module.detailPath)
        original = (await api.get(module.detailPath(original))).data;
      let fields = module.fields || [];
      if (module.key === "videos")
        fields = fields
          .filter(
            (f) =>
              (original || f.key !== "ativo") &&
              (!original || f.key !== "ficheiro"),
          )
          .map((f) =>
            original && f.key === "origem" ? { ...f, locked: () => true } : f,
          );
      if (original && module.key === "fleetChecks")
        fields = fields.map((f) =>
          ["veiculo_id", "data"].includes(f.key)
            ? { ...f, locked: () => true }
            : f,
        );
      if (original && module.key === "holidays")
        fields = fields.map((f) =>
          f.key === "usuario_id" ? { ...f, locked: () => true } : f,
        );
      if (original && module.key === "fleetMarkers")
        fields = fields.map((f) =>
          f.key === "veiculo_id" ? { ...f, locked: () => true } : f,
        );
      if (module.key === "fleetChecks")
        fields = fields.map((f) =>
          f.key === "remover_fotos"
            ? {
                ...f,
                choices: (original?.fotos || []).map(
                  (id: number, i: number) => ({
                    id,
                    nome: `Fotografia ${i + 1}`,
                  }),
                ),
              }
            : f,
        );
      const value = defaults(
        fields,
        original
          ? module.beforeEdit?.(original) || original
          : module.initial?.(user) || {},
      );
      if (module.key === "fleetChecks") value.fotos = [];
      setForm({
        fields,
        value,
        original,
        title:
          module.key === "password"
            ? "Alterar palavra-passe"
            : original
              ? "Editar registo"
              : "Novo registo",
      });
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }
  async function action(a: Action, row: Row) {
    if (!user || !allowed(user, a.permission || module!.permission)) return;
    setError("");
    try {
      if (a.screen) {
        navigation.navigate(a.screen, { video: row });
        return;
      }
      if (a.download) {
        setBusy(true);
        await download(
          a.path(row),
          a.fileName?.(row) || row.nome_original || "documento",
        );
        setBusy(false);
        return;
      }
      if (a.rowsKey) {
        setExtra(
          (row[a.rowsKey] || []).map((r: Row) => ({
            ...r,
            _pedido_id: row.id,
          })),
        );
        return;
      }
      if (a.fields) {
        const fields = a.fields.map((f) =>
          f.key === "tamanho" && row.controla_tamanho
            ? {
                ...f,
                type: "select" as const,
                options: (row.tamanhos || []).map((v: Row) => v.tamanho),
              }
            : f,
        );
        setForm({
          fields,
          value: defaults(fields, a.initial?.(row, user) || {}),
          original: row,
          action: a,
          title: a.label,
        });
        return;
      }
      setBusy(true);
      setExtra(await execute(a, row, {}, user));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (lock.current || !form || !module || !user) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const response = form.action
        ? await execute(form.action, form.original || {}, form.value, user)
        : await save(module, form.value, form.original, user);
      setNotice(
        module.key === "password"
          ? "Palavra-passe alterada."
          : "Guardado com sucesso.",
      );
      setForm(null);
      setSelected(null);
      setExtra(null);
      if (module.autoLoad !== false) {
        setRows(
          await list(module, user, serialize(module.filters || [], filter)),
        );
      }
      if (response?.temporary_password)
        Alert.alert("Palavra-passe temporária", response.temporary_password);
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function confirm() {
    if (!form) return;
    try {
      serialize(form.fields, form.value);
    } catch (e) {
      setError(message(e));
      return;
    }
    Alert.alert("Confirmar alteração", form.title + "?", [
      { text: "Voltar", style: "cancel" },
      { text: "Confirmar", onPress: () => void commit() },
    ]);
  }
  async function remove(row: Row) {
    if (
      !module ||
      !user ||
      !allowed(user, module.removePermission || "admin") ||
      (module.removeWhen && !module.removeWhen(row)) ||
      lock.current
    )
      return;
    Alert.alert(
      (module.removeLabel || "Eliminar registo") + "?",
      "Esta ação altera o registo existente.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: module.removeLabel || "Eliminar",
          style: "destructive",
          onPress: () => {
            lock.current = true;
            setBusy(true);
            api
              .delete(module.path.replace(/\/$/, "") + "/" + row.id)
              .then(async () => {
                setSelected(null);
                setRows(
                  await list(
                    module,
                    user,
                    serialize(module.filters || [], filter),
                  ),
                );
              })
              .catch((e) => setError(message(e)))
              .finally(() => {
                lock.current = false;
                setBusy(false);
              });
          },
        },
      ],
    );
  }
  const visible = (module ? filtered(rows, applied, q) : []).sort((a, b) => {
    const compare = String(a.data || a.criado_em || "").localeCompare(
      String(b.data || b.criado_em || ""),
    );
    return filter.ordenacao === "mais antigos" ? compare : -compare;
  });
  function details(row: Row, keys?: string[]) {
    return (
      <View style={styles.card}>
        {(keys || Object.keys(row))
          .filter(
            (k) =>
              !k.startsWith("_") &&
              ![
                "password",
                "hashed_password",
                "embedding",
                "request_hash",
              ].includes(k),
          )
          .map((k) => (
            <View key={k}>
              <Text style={{ fontWeight: "700" }}>
                {module?.fields?.find((f) => f.key === k)?.label ||
                  k.replace(/_/g, " ")}
              </Text>
              <Text selectable>{readable(friendly(row[k]))}</Text>
            </View>
          ))}
      </View>
    );
  }
  if (!permitted || !module || !user)
    return (
      <SafeAreaView style={styles.page}>
        <Text style={styles.error}>Sem permissão para este módulo.</Text>
      </SafeAreaView>
    );
  const exportData = visible.map((r) =>
    friendly(
      Object.fromEntries(
        (module.display || Object.keys(r)).map((k) => [k, r[k]]),
      ),
    ),
  );
  return (
    <SafeAreaView style={styles.page} edges={["bottom", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>{module.title}</Text>
        {busy && <ActivityIndicator color="#2563eb" />}
        {!!error && !form && (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
        {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
        {module.key === "holidays" && (
          <HolidayCalendar
            rows={rows}
            month={
              applied.data_inicio || applied.inicio || monthPeriod().data_inicio
            }
            disabled={busy}
            onMonth={(range) => {
              const next = { ...filter, ...range };
              setFilter(next);
              void load(next);
            }}
            onSelect={(r) => setSelected(r)}
          />
        )}
        {(module.toolbarActions || [])
          .filter((a) => allowed(user, a.permission || module.permission))
          .map((a) => (
            <Button
              key={a.label}
              title={a.label}
              disabled={busy}
              onPress={() => void action(a, {})}
            />
          ))}
        {!!module.filters?.length && (
          <View style={styles.card}>
            <Text style={styles.heading}>Filtros</Text>
            <Fields
              fields={module.filters}
              value={filter}
              onChange={setFilter}
              user={user}
            />
            <Button
              title="Aplicar filtros"
              disabled={busy}
              onPress={() => void load()}
            />
            <Button
              title="Limpar filtros"
              disabled={busy}
              onPress={() => {
                setFilter({});
                setQ("");
                setPage(0);
                if (module.autoLoad !== false) void load({});
                else {
                  setRows([]);
                  setApplied({});
                }
              }}
            />
          </View>
        )}
        {module.create &&
          allowed(user, module.createPermission || module.permission) &&
          (!module.canCreate || module.canCreate(user)) && (
            <Button
              title={
                module.key === "password"
                  ? "Alterar palavra-passe"
                  : "Novo · " + module.title
              }
              disabled={busy}
              onPress={() => open(null)}
            />
          )}
        {module.key === "password" && admin(user) && (
          <Button
            title="Redefinir palavra-passe de utilizador"
            disabled={busy}
            onPress={() => {
              const a: Action = {
                label: "Redefinir palavra-passe",
                permission: "admin",
                path: () => "/auth/admin-reset-password",
                fields: [
                  select("user_id", "Utilizador", "/users/", true),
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
                body: (v) => {
                  if (v.new_password !== v.confirm_password)
                    throw Error("As palavras-passe não coincidem.");
                  return { user_id: v.user_id, new_password: v.new_password };
                },
              };
              void action(a, {});
            }}
          />
        )}
        {(module.links || []).map((key) => {
          const target = modules.find((m) => m.key === key)!;
          return allowed(user, target.permission) ? (
            <Button
              key={key}
              title={target.title}
              onPress={() =>
                navigation.push("NativeModule", {
                  moduleKey: key,
                  title: target.title,
                })
              }
            />
          ) : null;
        })}
        {module.key === "work" && faceEnabled && (
          <Button
            title="Validar equipa por reconhecimento facial"
            onPress={() => navigation.navigate("FaceAttendance")}
          />
        )}
        {module.autoLoad !== false && (
          <Button
            title="Recarregar dados"
            disabled={busy}
            onPress={() => void load()}
          />
        )}
        {module.key !== "password" && (
          <Input
            accessibilityLabel="Pesquisar registos"
            placeholder="Pesquisar registos"
            style={styles.input}
            value={q}
            onChangeText={(v) => {
              setQ(v);
              setPage(0);
            }}
          />
        )}
        {module.key !== "password" && <Text>{visible.length} registo(s)</Text>}
        {module.key === "cards" && (
          <View style={styles.card}>
            <Text style={styles.heading}>Resumo dos cartões</Text>
            <Text>
              Ativos: {visible.filter((r) => r.estado === "ativo").length} ·
              Expirados:{" "}
              {
                visible.filter(
                  (r) => obterSituacaoValidadeCartao(r as any) === "expirado",
                ).length
              }{" "}
              · Vencem até dois meses:{" "}
              {
                visible.filter(
                  (r) =>
                    obterSituacaoValidadeCartao(r as any) === "vence_em_breve",
                ).length
              }
            </Text>
          </View>
        )}
        {module.report && visible.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.heading}>Resumo</Text>
            {module.key !== "days" && (
              <Text selectable>{readable(productionSummary(visible))}</Text>
            )}
            <Button
              title="Exportar CSV"
              disabled={busy}
              onPress={() => {
                setBusy(true);
                exportRows(module.title, exportData)
                  .catch((e) => setError(message(e)))
                  .finally(() => setBusy(false));
              }}
            />
            <Button
              title="Exportar PDF"
              disabled={busy}
              onPress={() => {
                setBusy(true);
                exportRows(module.title, exportData, true)
                  .catch((e) => setError(message(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        )}
        {visible.slice(page * 20, page * 20 + 20).map((row, i) => (
          <View key={row.id || i} style={styles.card}>
            <Text style={styles.heading}>
              {row.data ||
                row.titulo ||
                row.nome ||
                row.name ||
                row.resumo ||
                labelOf(row)}
            </Text>
            {module.key === "cards" && (
              <Text>
                Validade:{" "}
                {obterSituacaoValidadeCartao(row as any).replace(/_/g, " ")}
              </Text>
            )}
            <Text>
              {readable(
                row.obra ||
                  row.cliente ||
                  row.funcionario ||
                  row.empresa ||
                  row.status ||
                  row.estado ||
                  row.matricula ||
                  "",
              )}
            </Text>
            <Button
              title="Consultar"
              onPress={() => {
                setExtra(null);
                if (module.detailPath) {
                  setBusy(true);
                  api
                    .get(module.detailPath(row))
                    .then((r) => setSelected(r.data))
                    .catch((e) => setError(message(e)))
                    .finally(() => setBusy(false));
                } else setSelected(row);
              }}
            />
          </View>
        ))}
        {visible.length > 20 && (
          <View style={styles.row}>
            <Button
              title="Anterior"
              disabled={page === 0}
              onPress={() => setPage(page - 1)}
            />
            <Text>
              Página {page + 1} de {Math.max(1, Math.ceil(visible.length / 20))}
            </Text>
            <Button
              title="Seguinte"
              disabled={(page + 1) * 20 >= visible.length}
              onPress={() => setPage(page + 1)}
            />
          </View>
        )}
        {!!selected && (
          <>
            <Text style={styles.heading}>Detalhes</Text>
            {details(selected, module.display)}
            {module.key === "fleetChecks" &&
              (selected.fotos || []).map((id: number, i: number) => (
                <Button
                  key={id}
                  title={`Consultar fotografia ${i + 1}`}
                  disabled={busy}
                  onPress={() =>
                    void action(
                      {
                        label: "Fotografia",
                        download: true,
                        permission: "admin",
                        path: () =>
                          `/frota/verificacoes/${selected.id}/fotos/${id}`,
                        fileName: () => `foto-${id}.jpg`,
                      },
                      selected,
                    )
                  }
                />
              ))}
            {canEdit(module, selected, user) && (
              <Button
                title="Editar"
                disabled={busy}
                onPress={() => open(selected)}
              />
            )}
            {module.remove &&
              allowed(user, module.removePermission || "admin") &&
              (!module.removeWhen || module.removeWhen(selected)) && (
                <Button
                  title={
                    module.removeLabel ||
                    (module.key === "documents" ? "Arquivar" : "Eliminar")
                  }
                  disabled={busy}
                  onPress={() => void remove(selected)}
                />
              )}
            {(module.actions || [])
              .filter(
                (a) =>
                  allowed(user, a.permission || module.permission) &&
                  (!a.when || a.when(selected)),
              )
              .map((a) => (
                <Button
                  key={a.label}
                  title={a.label}
                  disabled={busy}
                  onPress={() => void action(a, selected)}
                />
              ))}
            <Button
              title="Fechar detalhes"
              onPress={() => {
                setSelected(null);
                setExtra(null);
              }}
            />
          </>
        )}
        {extra && (
          <>
            <Text style={styles.heading}>Histórico / itens</Text>
            {(Array.isArray(extra) ? extra : [extra]).map((r, i) => (
              <View key={i}>
                {details(r)}
                {r._pedido_id && allowed(user, "warehouse") && (
                  <Button
                    title="Preparar este item"
                    onPress={() =>
                      void action(
                        {
                          label: "Preparar item",
                          permission: "warehouse",
                          method: "put",
                          path: () =>
                            `/materiais/pedidos/${r._pedido_id}/itens/${r.id}`,
                          fields: [
                            num(
                              "quantidade_enviada",
                              "Quantidade enviada",
                              true,
                            ),
                            select(
                              "material_enviado_id",
                              "Substituir por material (opcional)",
                              "/materiais/catalogo",
                            ),
                            {
                              ...select(
                                "tamanho_enviado",
                                "Tamanho enviado",
                                "/materiais/catalogo",
                              ),
                              variantOf: "material_enviado_id",
                            },
                            text(
                              "motivo_substituicao",
                              "Motivo da substituição",
                            ),
                          ],
                          initial: (r) => ({
                            ...r,
                            material_enviado_id:
                              r.material_enviado_id || r.material_solicitado_id,
                            tamanho_enviado:
                              r.tamanho_enviado || r.tamanho_solicitado,
                          }),
                          body: (v, r) => ({
                            ...v,
                            material_enviado_id:
                              v.material_enviado_id === r.material_solicitado_id
                                ? null
                                : v.material_enviado_id,
                          }),
                        },
                        r,
                      )
                    }
                  />
                )}
                {module.key === "documents" && r.nome_original && selected && (
                  <Button
                    title="Descarregar versão"
                    onPress={() => {
                      setBusy(true);
                      download(
                        `/documentos/${selected.id}/download?versao_id=${r.id}`,
                        r.nome_original,
                      )
                        .catch((e) => setError(message(e)))
                        .finally(() => setBusy(false));
                    }}
                  />
                )}
              </View>
            ))}
          </>
        )}
      </ScrollView>
      <Modal
        visible={!!form}
        animationType="slide"
        onRequestClose={() => {
          if (!busy) setForm(null);
        }}
      >
        <SafeAreaView style={styles.page}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.title}>{form?.title}</Text>
            {!!error && <Text style={styles.error}>{error}</Text>}
            {form && (
              <Fields
                fields={form.fields}
                value={form.value}
                onChange={(v) => setForm({ ...form, value: v })}
                user={user}
                disabled={busy}
              />
            )}
            {module.key === "fleetChecks" && form && !form.original && (
              <Button
                title="Carregar cartões associados à viatura nesta data"
                disabled={busy}
                onPress={() => {
                  try {
                    const v = serialize(form.fields, form.value);
                    if (!v.veiculo_id || !v.data)
                      throw Error("Selecione a viatura e a data.");
                    setBusy(true);
                    api
                      .get(`/frota/viaturas/${v.veiculo_id}/cartoes`, {
                        params: { data: v.data },
                      })
                      .then((r) =>
                        setForm((current) =>
                          current
                            ? {
                                ...current,
                                value: { ...current.value, cartoes: r.data },
                              }
                            : null,
                        ),
                      )
                      .catch((e) => setError(message(e)))
                      .finally(() => setBusy(false));
                  } catch (e) {
                    setError(message(e));
                  }
                }}
              />
            )}
            <Button title="Guardar" disabled={busy} onPress={confirm} />
            <Button
              title="Cancelar"
              disabled={busy}
              onPress={() => {
                setForm(null);
                setError("");
              }}
            />
            {busy && <ActivityIndicator />}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
