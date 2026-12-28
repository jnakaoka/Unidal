import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity } from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../components/AppTypography";
import { Picker } from '@react-native-picker/picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { attendanceError, Employee, faceAttendanceApi as api, Site } from '../services/faceAttendance';
import { freshLocation } from '../utils/attendanceLocation';

export default function FaceAttendanceSiteScreen({ navigation }: any) {
  const [obras, setObras] = useState<{ id: number; name: string }[]>([]);
  const [leaders, setLeaders] = useState<Employee[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [obraId, setObraId] = useState(0);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [radius, setRadius] = useState('100');
  const [accuracy, setAccuracy] = useState('30');
  const [leaderIds, setLeaderIds] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([api.configuration(), api.sites()]).then(([c, s]) => { setObras(c.obras); setLeaders(c.leaders); setSites(s); })
      .catch(e => Alert.alert('Configuração indisponível', attendanceError(e)));
  }, []);
  function select(id: number) {
    setObraId(id);
    const s = sites.find(x => x.obra_id === id);
    setLatitude(s ? String(s.latitude) : ''); setLongitude(s ? String(s.longitude) : '');
    setRadius(String(s?.radius_m ?? 100)); setAccuracy(String(s?.max_accuracy_m ?? 30)); setLeaderIds(s?.leader_ids ?? []);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try { await action(); } catch (e) { Alert.alert('Não foi possível guardar', attendanceError(e)); } finally { setBusy(false); }
  }
  const button = (label: string, action: () => void) => <TouchableOpacity disabled={busy} style={styles.button} onPress={action}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>;
  return <SafeAreaView style={{ flex: 1, backgroundColor: "#f5f6f8" }} edges={['bottom', 'left', 'right']}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.heading}>Localização da obra</Text><Text>Configure o centro e a zona permitida. Apenas administradores podem alterar estes dados.</Text>
    <Picker style={{ color: "#111827", backgroundColor: "#ffffff" }} dropdownIconColor="#111827" mode="dropdown" enabled={!busy} selectedValue={obraId} onValueChange={select}><Picker.Item color="#111827" style={{ backgroundColor: "#ffffff" }} label="Selecione a obra" value={0} />{obras.map(o => <Picker.Item color="#111827" style={{ backgroundColor: "#ffffff" }} key={o.id} label={o.name} value={o.id} />)}</Picker>
    <Text>Latitude</Text><TextInput editable={!busy} style={styles.input} value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" />
    <Text>Longitude</Text><TextInput editable={!busy} style={styles.input} value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" />
    {button('Usar a minha localização como centro', () => run(async () => { const fix = await freshLocation(); setLatitude(String(fix.latitude)); setLongitude(String(fix.longitude)); Alert.alert('Centro obtido', 'Precisão GPS: ±' + fix.accuracy_m.toFixed(0) + ' m. Confirme se está no centro da obra antes de guardar.'); }))}
    <Text>Raio permitido (10 a 1000 metros)</Text><TextInput editable={!busy} style={styles.input} value={radius} onChangeText={setRadius} keyboardType="numeric" />
    <Text>Precisão GPS máxima (1 a 100 metros; menor que o raio)</Text><TextInput editable={!busy} style={styles.input} value={accuracy} onChangeText={setAccuracy} keyboardType="numeric" />
    <Text style={styles.heading}>Chefes autorizados nesta obra</Text><Text>Os administradores mantêm acesso. Selecione os operadores que podem confirmar diárias nesta obra.</Text>
    <TextInput editable={!busy} style={styles.input} placeholder="Pesquisar responsável pelo nome" value={query} onChangeText={setQuery} />
    {leaders.filter(l => leaderIds.includes(l.id) || query.trim().length >= 2 && l.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(l => <TouchableOpacity disabled={busy} key={l.id} style={styles.input} onPress={() => setLeaderIds(ids => ids.includes(l.id) ? ids.filter(x => x !== l.id) : [...ids, l.id])}><Text>{leaderIds.includes(l.id) ? '✓ ' : ''}{l.name} · {l.empresa}</Text></TouchableOpacity>)}
    {busy && <ActivityIndicator />}
    {button('Guardar configuração', () => run(async () => {
      const numbers = [latitude, longitude, radius, accuracy].map(x => x.trim() ? Number(x.replace(',', '.')) : NaN);
      if (!obraId || !numbers.every(Number.isFinite)) throw new Error('Selecione uma obra e preencha coordenadas, raio e precisão válidos.');
      await api.configure(obraId, { latitude: numbers[0], longitude: numbers[1], radius_m: numbers[2], max_accuracy_m: numbers[3], leader_ids: leaderIds });
      Alert.alert('Obra configurada', 'A zona e os responsáveis foram guardados.', [{ text: 'OK', onPress: () => navigation.goBack() }]);
    }))}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({ content: { padding: 18, gap: 12, paddingBottom: 36 }, heading: { fontWeight: '700', fontSize: 22 }, input: { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af', backgroundColor: '#fff' }, button: { padding: 16, backgroundColor: '#2563eb', borderRadius: 10 }, buttonText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' } });
