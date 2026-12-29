import React, { useEffect, useState } from "react";
import {
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AppText as Text,
  AppTextInput as Input,
} from "../components/AppTypography";
import * as DocumentPicker from "expo-document-picker";
import { Field, Row } from "./modules";
import { Person } from "./policy";
import { defaults, labelOf, message, normalize, readSource } from "./data";
export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f5f6f8" },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  title: { fontSize: 24, fontWeight: "700" },
  heading: { fontSize: 18, fontWeight: "700" },
  card: {
    backgroundColor: "#fff",
    padding: 14,
    borderWidth: 1,
    borderColor: "#ccd1d9",
    borderRadius: 10,
    gap: 8,
  },
  input: {
    padding: 12,
    borderWidth: 1,
    borderColor: "#9ca3af",
    borderRadius: 8,
    backgroundColor: "#fff",
    color: "#111827",
  },
  button: {
    padding: 14,
    backgroundColor: "#2563eb",
    borderRadius: 8,
    marginVertical: 3,
  },
  buttonText: { color: "#fff", fontWeight: "700", textAlign: "center" },
  error: { color: "#991b1b" },
  muted: { color: "#4b5563" },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  option: {
    padding: 12,
    borderWidth: 1,
    borderColor: "#9ca3af",
    borderRadius: 8,
    backgroundColor: "#fff",
  },
  disabled: { opacity: 0.5 },
});
export function Button({
  title,
  onPress,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </TouchableOpacity>
  );
}
function Choice({
  field,
  value,
  onChange,
  disabled,
  parent,
}: {
  field: Field;
  value: any;
  onChange: (v: any) => void;
  disabled: boolean;
  parent: Row;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  async function load() {
    if (!field.source) return;
    try {
      setRows(await readSource(field.source));
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }
  useEffect(() => {
    let alive = true;
    if (field.source)
      readSource(field.source)
        .then((r) => {
          if (alive) setRows(r);
        })
        .catch((e) => {
          if (alive) setError(message(e));
        });
    return () => {
      alive = false;
    };
  }, [field.source]);
  const key = field.valueKey || "id";
  const variants = field.variantOf
    ? (rows.find((r) => r.id === parent[field.variantOf!])?.tamanhos || []).map(
        (v: Row) => ({ id: v.tamanho, nome: v.tamanho }),
      )
    : null;
  const choices: Row[] =
    field.choices ||
    variants ||
    (field.options
      ? field.options.map((v) => ({ id: v, nome: v }))
      : rows.filter(
          (r) =>
            (!field.filter || field.filter(r)) &&
            (!field.activeOnly ||
              (r.is_active !== false &&
                r.ativo !== false &&
                (!r.estado || r.estado === "ativo"))) &&
            !(
              field.key === "obra_id" &&
              parent.cliente_id &&
              r.cliente_id !== parent.cliente_id
            ),
        ));
  const selected = field.type === "multi" ? value || [] : [value];
  const names = selected
    .filter((v: any) => v !== "" && v !== null && v !== undefined)
    .map((v: any) => {
      const r =
        choices.find((r) => r[key] === v) ||
        rows.find((r) => r[key] === v) ||
        (parent.user?.id === v ? parent.user : null);
      return r ? labelOf(r) : "Seleção atual";
    });
  return (
    <>
      <TouchableOpacity
        disabled={disabled}
        accessibilityLabel={field.label}
        accessibilityRole="button"
        onPress={() => {
          setOpen(true);
          setQ("");
        }}
        style={[styles.option, disabled && styles.disabled]}
      >
        <Text>{names.join(", ") || "Selecionar pelo nome"} ▾</Text>
      </TouchableOpacity>
      {!!error && (
        <>
          <Text style={styles.error}>{error}</Text>
          <Button
            title="Tentar carregar opções"
            onPress={() => void load()}
            disabled={disabled}
          />
        </>
      )}
      <Modal
        visible={open}
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.heading}>{field.label}</Text>
          <Input
            placeholder="Pesquisar pelo nome"
            value={q}
            onChangeText={setQ}
            style={styles.input}
          />
          <Button title="Concluir seleção" onPress={() => setOpen(false)} />
          {!field.required && field.type !== "multi" && (
            <Button
              title="Sem seleção"
              onPress={() => {
                onChange(null);
                setOpen(false);
              }}
            />
          )}
          {choices
            .filter((r) => normalize(labelOf(r)).includes(normalize(q)))
            .slice(0, 80)
            .map((r) => {
              const id = r[key],
                checked = selected.includes(id);
              return (
                <TouchableOpacity
                  key={String(id)}
                  accessibilityRole={
                    field.type === "multi" ? "checkbox" : "radio"
                  }
                  accessibilityState={{ checked }}
                  style={styles.option}
                  onPress={() => {
                    onChange(
                      field.type === "multi"
                        ? checked
                          ? selected.filter((v: any) => v !== id)
                          : [...selected, id]
                        : id,
                    );
                    if (field.type !== "multi") setOpen(false);
                  }}
                >
                  <Text>
                    {checked ? "✓ " : ""}
                    {labelOf(r)}
                    {r.empresa ? " · " + r.empresa : ""}
                  </Text>
                </TouchableOpacity>
              );
            })}
          <Text style={styles.muted}>Pesquise para encontrar mais opções.</Text>
        </ScrollView>
      </Modal>
    </>
  );
}
export function Fields({
  fields,
  value,
  onChange,
  user,
  disabled = false,
}: {
  fields: Field[];
  value: Row;
  onChange: (v: Row) => void;
  user: Person;
  disabled?: boolean;
}) {
  const [error, setError] = useState("");
  return (
    <View style={{ gap: 12 }}>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {fields
        .filter((f) => !f.hidden && (!f.show || f.show(value)))
        .map((f) => {
          const v = value[f.key],
            locked = disabled || !!f.locked?.(user, value);
          const set = (next: any) =>
            onChange({
              ...value,
              [f.key]: next,
              ...(f.key === "cliente_id"
                ? { obra_id: null }
                : f.key === "material_id"
                  ? { tamanho: null }
                  : f.key === "material_enviado_id"
                    ? { tamanho_enviado: null }
                    : {}),
            });
          return (
            <View key={f.key} style={{ gap: 6 }}>
              <Text style={{ fontWeight: "600" }}>
                {f.label}
                {f.required ? " *" : ""}
              </Text>
              {f.type === "select" || f.type === "multi" ? (
                <Choice
                  field={f}
                  value={v}
                  onChange={set}
                  disabled={locked}
                  parent={value}
                />
              ) : f.type === "tri" ? (
                <View style={styles.row}>
                  {[
                    { value: null, label: "Por verificar" },
                    { value: true, label: "Presente / Conforme" },
                    { value: false, label: "Em falta" },
                  ].map((o) => (
                    <Button
                      key={o.label}
                      title={(v === o.value ? "✓ " : "") + o.label}
                      disabled={locked}
                      onPress={() => set(o.value)}
                    />
                  ))}
                </View>
              ) : f.type === "bool" ? (
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !!v, disabled: locked }}
                  disabled={locked}
                  onPress={() => set(!v)}
                  style={styles.option}
                >
                  <Text>{v ? "✓ Sim" : "☐ Não"}</Text>
                </TouchableOpacity>
              ) : f.type === "object" ? (
                <View style={styles.card}>
                  <Fields
                    fields={f.fields || []}
                    value={v || {}}
                    onChange={set}
                    user={user}
                    disabled={locked}
                  />
                </View>
              ) : f.type === "array" ? (
                <View style={{ gap: 8 }}>
                  {(v || []).map((r: Row, i: number) => (
                    <View key={i} style={styles.card}>
                      <Text>
                        {f.label} · {i + 1}
                      </Text>
                      <Fields
                        fields={f.fields || []}
                        value={r}
                        onChange={(next) =>
                          set(
                            v.map((x: Row, j: number) => (i === j ? next : x)),
                          )
                        }
                        user={user}
                        disabled={locked}
                      />
                      <Button
                        title="Retirar item"
                        disabled={locked}
                        onPress={() =>
                          set(v.filter((_: Row, j: number) => j !== i))
                        }
                      />
                    </View>
                  ))}
                  <Button
                    title={"Adicionar · " + f.label}
                    disabled={locked}
                    onPress={() =>
                      set([...(v || []), defaults(f.fields || [])])
                    }
                  />
                </View>
              ) : f.type === "file" ? (
                <>
                  <Text>
                    {(Array.isArray(v)
                      ? v.map((x) => x.name).join(", ")
                      : v?.name) || "Nenhum ficheiro selecionado"}
                  </Text>
                  <Button
                    title="Selecionar ficheiro"
                    disabled={locked}
                    onPress={() => {
                      DocumentPicker.getDocumentAsync({
                        copyToCacheDirectory: true,
                        multiple: !!f.multiple,
                      })
                        .then((r) => {
                          if (!r.canceled)
                            set(f.multiple ? r.assets : r.assets[0]);
                        })
                        .catch((e) => setError(message(e)));
                    }}
                  />
                </>
              ) : (
                <Input
                  accessibilityLabel={f.label}
                  editable={!locked}
                  value={v === undefined || v === null ? "" : String(v)}
                  onChangeText={set}
                  maxLength={f.maxLength}
                  secureTextEntry={f.type === "password"}
                  keyboardType={f.type === "number" ? "decimal-pad" : "default"}
                  autoCapitalize={f.type === "password" ? "none" : "sentences"}
                  placeholder={f.type === "date" ? "DD/MM/AAAA" : f.label}
                  multiline={
                    f.type === "text" &&
                    [
                      "descricao",
                      "observacao",
                      "observacoes",
                      "motivo",
                      "motivo_parcial",
                    ].includes(f.key)
                  }
                  style={styles.input}
                />
              )}
            </View>
          );
        })}
    </View>
  );
}
