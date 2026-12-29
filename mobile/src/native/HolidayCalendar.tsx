import React from "react";
import { View, TouchableOpacity } from "react-native";
import { AppText as Text } from "../components/AppTypography";
import { Button, styles } from "./Fields";
import type { Row } from "./modules";
import { monthPeriod, today } from "./additionalModules";
export default function HolidayCalendar({
  rows,
  month,
  onMonth,
  onSelect,
  disabled = false,
}: {
  rows: Row[];
  month?: string;
  onMonth: (range: Row) => void;
  onSelect: (r: Row) => void;
  disabled?: boolean;
}) {
  const [year, m] = (month || today()).split("-").map(Number);
  const start = new Date(Date.UTC(year, m - 1, 1));
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const padding = (start.getUTCDay() + 6) % 7;
  const move = (offset: number) =>
    onMonth(
      monthPeriod(
        new Date(Date.UTC(year, m - 1 + offset, 1)).toISOString().slice(0, 10),
      ),
    );
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>
        {start.toLocaleDateString("pt-PT", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        })}
      </Text>
      <View style={styles.row}>
        <Button
          title="Mês anterior"
          disabled={disabled}
          onPress={() => move(-1)}
        />
        <Button
          title="Mês seguinte"
          disabled={disabled}
          onPress={() => move(1)}
        />
      </View>
      <Text>
        Aprovadas: verde · Pendentes: amarelo. Toque num nome para consultar.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((d) => (
          <Text key={d} style={{ width: "14.28%", textAlign: "center" }}>
            {d}
          </Text>
        ))}
        {Array.from({ length: padding + count }, (_, i) => {
          const day = i - padding + 1,
            iso = `${year}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const matches =
            day > 0
              ? rows.filter((r) => r.data_inicio <= iso && r.data_fim >= iso)
              : [];
          return (
            <View
              key={i}
              style={{
                width: "14.28%",
                minHeight: 62,
                borderWidth: 0.5,
                borderColor: "#ccd1d9",
                padding: 2,
              }}
            >
              {day > 0 && <Text>{day}</Text>}
              {matches.map((r) => (
                <TouchableOpacity
                  key={r.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${day}: ${r.nome}, ${r.estado}`}
                  onPress={() => onSelect(r)}
                  style={{
                    backgroundColor:
                      r.estado === "aprovada"
                        ? "#dcfce7"
                        : r.estado === "pendente"
                          ? "#fef3c7"
                          : "#e5e7eb",
                    padding: 2,
                    marginTop: 2,
                  }}
                >
                  <Text style={{ fontSize: 11, color: "#111827" }}>
                    {r.nome}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          );
        })}
      </View>
    </View>
  );
}
