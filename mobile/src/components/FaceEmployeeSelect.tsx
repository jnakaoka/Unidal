import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from './AppTypography';
import { FacePerson, searchFacePeople } from '../services/facePeople';
import { attendanceError } from '../services/faceAttendance';

type Props = { selected: FacePerson | null; onSelect: (person: FacePerson | null) => void; disabled?: boolean; enrolledOnly?: boolean };

export default function FaceEmployeeSelect({ selected, onSelect, disabled = false, enrolledOnly = false }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FacePerson[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (disabled || selected) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setLoaded(false);
    const timer = setTimeout(() => {
      searchFacePeople(query, enrolledOnly, controller.signal).then(rows => {
        if (!controller.signal.aborted) { setResults(rows); setLoaded(true); }
      }).catch(e => {
        if (!controller.signal.aborted) { setResults([]); setError(e?.response?.status === 404 ? 'Atualize a API de testes para pesquisar funcionários pelo nome.' : attendanceError(e)); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, query.trim() ? 300 : 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [query, selected?.id, disabled, enrolledOnly]);

  if (selected) return <View style={styles.selected}>
    <Text style={styles.title}>Funcionário selecionado</Text>
    <Text style={styles.name}>{selected.name}</Text><Text>{selected.empresa}</Text>
    <Text>{selected.is_enrolled ? 'Perfil facial ativo' : 'Sem fotografia facial associada'}</Text>
    <TouchableOpacity disabled={disabled} onPress={() => onSelect(null)} style={styles.change}><Text style={styles.link}>Alterar funcionário</Text></TouchableOpacity>
  </View>;

  return <View style={styles.container}>
    <Text style={styles.title}>Funcionário do cadastro existente</Text>
    <TextInput value={query} onChangeText={setQuery} editable={!disabled} maxLength={100} placeholder="Pesquisar funcionário pelo nome" style={styles.input} />
    {loading && <ActivityIndicator color="#2563eb" />}
    {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    {!loading && !error && loaded && !results.length && <Text>Nenhum funcionário encontrado nesta base. São usados os funcionários já cadastrados no sistema de apontamentos; não é criado um cadastro separado.</Text>}
    {!loading && !error && results.map(person => <TouchableOpacity disabled={disabled} key={person.id} style={styles.option} onPress={() => onSelect(person)}>
      <Text style={styles.name}>{person.name}</Text><Text>{person.empresa}</Text>
      <Text>{person.is_enrolled ? 'Perfil facial ativo' : 'Sem fotografia facial associada'}</Text>
    </TouchableOpacity>)}
    <Text>São apresentados até 30 resultados. Escreva parte do nome para refinar a pesquisa.</Text>
  </View>;
}
const styles = StyleSheet.create({ container: { gap: 10 }, title: { fontWeight: '700', fontSize: 16 }, name: { fontWeight: '700', fontSize: 18 }, input: { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af' }, option: { padding: 14, gap: 4, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af', backgroundColor: '#fff' }, selected: { padding: 14, gap: 6, borderRadius: 10, borderWidth: 2, borderColor: '#2563eb', backgroundColor: '#eff6ff' }, change: { paddingVertical: 10 }, link: { fontWeight: '700', color: '#1d4ed8' }, error: { color: '#991b1b', backgroundColor: '#fef2f2', padding: 12 } });
