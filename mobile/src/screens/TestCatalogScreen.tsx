import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { attendanceError } from '../services/faceAttendance';
import { Client, testCatalog, Work } from '../services/testCatalog';
import { isFaceTestApp } from '../utils/moduleEnvironment';

const normalized = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();

export default function TestCatalogScreen({ route, navigation }: any) {
  const worksMode = route.params?.kind === 'obras';
  const { user } = useAuth();
  const admin = user?.perfil?.nome?.toLowerCase() === 'admin';
  const allowed = admin && isFaceTestApp();
  const mounted = useRef(true);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [clientId, setClientId] = useState(0);
  const [feedback, setFeedback] = useState('');

  async function load() {
    const [c, o] = await Promise.all([testCatalog.clients(), worksMode ? testCatalog.works() : Promise.resolve([])]);
    if (mounted.current) { setClients(c); setWorks(o); }
  }
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await action(); }
    catch (e) { if (mounted.current) { const message = attendanceError(e); setFeedback(message); Alert.alert('Não foi possível concluir', message); } }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  useEffect(() => {
    mounted.current = true;
    if (allowed) run(load);
    return () => { mounted.current = false; };
  }, [allowed, worksMode]);

  if (!allowed) return <SafeAreaView style={styles.content}><Text>Cadastro reservado aos administradores da app de testes.</Text></SafeAreaView>;
  const list = (worksMode ? works : clients).filter(row => normalized(row.nome).includes(normalized(query)));
  const button = (label: string, onPress: () => void, disabled = false) => <TouchableOpacity disabled={busy || disabled} onPress={onPress} style={[styles.button, (busy || disabled) && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>;

  return <SafeAreaView style={{ flex: 1 }} edges={['bottom', 'left', 'right']}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.heading}>{worksMode ? 'Obras' : 'Clientes'}</Text>
    <Text>Ambiente de testes · Estes cadastros são usados pelas diárias desta app.</Text>
    {!!feedback && <Text accessibilityLiveRegion="polite">{feedback}</Text>}
    {busy && <ActivityIndicator />}
    <View style={styles.card}>
      <Text style={styles.heading}>{worksMode ? 'Nova obra' : 'Novo cliente'}</Text>
      <TextInput value={name} onChangeText={setName} placeholder={worksMode ? 'Nome da obra' : 'Nome do cliente'} style={styles.input} maxLength={255} editable={!busy} />
      {worksMode && <>
        <Text>Cliente</Text>
        <Picker selectedValue={clientId} onValueChange={setClientId} enabled={!busy}><Picker.Item label="Selecione o cliente" value={0} />{clients.filter(c => c.is_active).map(c => <Picker.Item key={c.id} label={c.nome} value={c.id} />)}</Picker>
        {!clients.some(c => c.is_active) && <Text>Crie primeiro um cliente para associar a obra.</Text>}
        {button('Abrir clientes', () => navigation.push('TestCatalog', { kind: 'clientes', title: 'Clientes' }))}
        {button('Atualizar lista de clientes', () => run(load))}
        <TextInput value={description} onChangeText={setDescription} placeholder="Descrição (opcional)" style={styles.input} editable={!busy} multiline />
      </>}
      {button(worksMode ? 'Criar obra' : 'Criar cliente', () => run(async () => {
        const clean = name.trim().replace(/\s+/g, ' ');
        if (!clean || worksMode && !clientId) throw new Error('Preencha o nome e selecione o cliente da obra.');
        if (worksMode) await testCatalog.createWork(clean, clientId, description.trim());
        else await testCatalog.createClient(clean);
        if (mounted.current) { setName(''); setDescription(''); setFeedback(worksMode ? 'Obra criada. Já pode configurar a localização em Diárias da equipa.' : 'Cliente criado. Já pode associar obras a este cliente.'); }
        await load();
      }), !name.trim() || worksMode && !clientId)}
    </View>
    <TextInput value={query} onChangeText={setQuery} placeholder="Pesquisar por nome" style={styles.input} />
    {button('Atualizar cadastros', () => run(load))}
    <Text>{list.length} resultado(s){list.length > 50 ? ' · refine a pesquisa para ver os restantes' : ''}</Text>
    {list.slice(0, 50).map(row => <View key={row.id} style={styles.card}><Text style={styles.itemName}>{row.nome}</Text>{worksMode ? <Text>{(row as Work).cliente?.nome || clients.find(c => c.id === (row as Work).cliente_id)?.nome}</Text> : <Text>{(row as Client).is_active ? 'Ativo' : 'Inativo'}</Text>}</View>)}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({ content: { padding: 18, gap: 12, paddingBottom: 36 }, heading: { fontSize: 24, fontWeight: '700' }, itemName: { fontSize: 18, fontWeight: '700' }, card: { padding: 16, gap: 10, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#d1d5db' }, input: { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af', backgroundColor: '#fff' }, button: { padding: 15, backgroundColor: '#2563eb', borderRadius: 10 }, buttonText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' }, disabled: { opacity: .5 } });
