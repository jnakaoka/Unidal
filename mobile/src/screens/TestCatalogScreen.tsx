import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { AppText as Text, AppTextInput as TextInput } from '../components/AppTypography';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { attendanceError } from '../services/faceAttendance';
import { Client, testCatalog, Work } from '../services/testCatalog';
import { isFaceTestApp } from '../utils/moduleEnvironment';

const normalized = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();
function loadError(error: any) {
  return error?.response?.status === 404
    ? 'A API de testes ainda não disponibiliza estes cadastros. Atualize o serviço api-mobile.'
    : attendanceError(error);
}

export default function TestCatalogScreen({ route, navigation }: any) {
  const worksMode = route.params?.kind === 'obras';
  const { user } = useAuth();
  const allowed = user?.perfil?.nome?.toLowerCase() === 'admin' && isFaceTestApp();
  const mounted = useRef(false);
  const request = useRef(0);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [query, setQuery] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [clientId, setClientId] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [clientsError, setClientsError] = useState('');
  const [worksError, setWorksError] = useState('');
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [worksLoaded, setWorksLoaded] = useState(false);

  const load = useCallback(async () => {
    const version = ++request.current;
    setLoading(true);
    // Uma falha ao listar obras não pode apagar os clientes que chegaram com sucesso.
    const [c, o] = await Promise.allSettled([testCatalog.clients(), worksMode ? testCatalog.works() : Promise.resolve([] as Work[])]);
    if (!mounted.current || version !== request.current) return;
    if (c.status === 'fulfilled') {
      setClients(c.value); setClientsLoaded(true); setClientsError('');
      setClientId(id => c.value.some(row => row.id === id && row.is_active) ? id : 0);
    } else setClientsError(loadError(c.reason));
    if (o.status === 'fulfilled') { setWorks(o.value); setWorksLoaded(true); setWorksError(''); }
    else setWorksError(loadError(o.reason));
    setLoading(false);
  }, [worksMode]);

  useFocusEffect(useCallback(() => {
    mounted.current = true;
    setBusy(lock.current);
    setClientQuery('');
    if (allowed) void load();
    return () => { mounted.current = false; request.current++; };
  }, [allowed, load]));

  async function save() {
    if (lock.current || loading) return;
    lock.current = true; setBusy(true);
    try {
      const clean = name.trim().replace(/\s+/g, ' ');
      if (!clean || worksMode && !clientId) throw new Error('Preencha o nome e selecione o cliente da obra.');
      const created = worksMode ? await testCatalog.createWork(clean, clientId, description.trim()) : await testCatalog.createClient(clean);
      if (mounted.current) {
        // Mostrar imediatamente o registo confirmado pelo POST, mesmo se o refresh perder a ligação.
        if (worksMode) setWorks(rows => [created as Work, ...rows.filter(r => r.id !== created.id)]);
        else setClients(rows => [created as Client, ...rows.filter(r => r.id !== created.id)]);
        setQuery(created.nome); setName(''); setDescription('');
        setFeedback(worksMode ? 'Obra criada. Configure agora a localização em Diárias da equipa.' : 'Cliente criado. Já pode associar uma obra a este cliente.');
        await load();
      }
    } catch (e) {
      if (mounted.current) { const message = attendanceError(e); setFeedback(message); Alert.alert('Não foi possível concluir', message); }
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }

  if (!allowed) return <SafeAreaView style={styles.container}><Text>Cadastro reservado aos administradores da app de testes.</Text></SafeAreaView>;
  const activeClients = clients.filter(c => c.is_active);
  const candidates = activeClients.filter(c => normalized(c.nome).includes(normalized(clientQuery)));
  const selectedClient = activeClients.find(c => c.id === clientId);
  const list = (worksMode ? works : clients).filter(row => normalized(row.nome).includes(normalized(query)));
  const disabled = busy || loading;
  const button = (label: string, onPress: () => void, unavailable = false) => <TouchableOpacity disabled={disabled || unavailable} onPress={onPress} style={[styles.button, (disabled || unavailable) && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>;

  return <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.heading}>{worksMode ? 'Obras' : 'Clientes'}</Text>
    <Text>Ambiente de testes · Estes cadastros são usados pelas diárias desta app.</Text>
    {!!feedback && <Text accessibilityLiveRegion="polite">{feedback}</Text>}
    {!!clientsError && <Text style={styles.error} accessibilityLiveRegion="polite">Não foi possível atualizar os clientes: {clientsError}</Text>}
    {worksMode && !!worksError && <Text style={styles.error} accessibilityLiveRegion="polite">Não foi possível atualizar as obras: {worksError}</Text>}
    {disabled && <ActivityIndicator color="#2563eb" />}
    <View style={styles.card}>
      <Text style={styles.heading}>{worksMode ? 'Nova obra' : 'Novo cliente'}</Text>
      <TextInput value={name} onChangeText={setName} placeholder={worksMode ? 'Nome da obra' : 'Nome do cliente'} style={styles.input} maxLength={255} editable={!disabled} />
      {worksMode && <>
        <Text style={styles.itemName}>Cliente</Text>
        <Text accessibilityLiveRegion="polite">{selectedClient ? 'Selecionado: ' + selectedClient.nome : 'Selecione um cliente abaixo.'}</Text>
        <TextInput value={clientQuery} onChangeText={setClientQuery} placeholder="Pesquisar cliente pelo nome" style={styles.input} editable={!disabled} />
        <Text>{clientsLoaded ? activeClients.length + ' cliente(s) ativo(s)' : 'A carregar clientes…'}</Text>
        {candidates.slice(0, 20).map(c => <TouchableOpacity accessibilityRole="radio" accessibilityState={{ checked: c.id === clientId }} key={c.id} disabled={disabled} onPress={() => setClientId(c.id)} style={[styles.clientOption, clientId === c.id && styles.selected]}><Text style={styles.itemName}>{clientId === c.id ? '✓ ' : ''}{c.nome}</Text></TouchableOpacity>)}
        {candidates.length > 20 && <Text>Refine a pesquisa para ver os restantes clientes.</Text>}
        {!loading && clientsLoaded && !clientsError && !activeClients.length && <Text>Não há clientes ativos. Crie primeiro um cliente para associar a obra.</Text>}
        {!loading && activeClients.length > 0 && !candidates.length && <Text>Nenhum cliente corresponde à pesquisa.</Text>}
        {button('Criar cliente', () => navigation.push('TestCatalog', { kind: 'clientes', title: 'Clientes' }))}
        {button('Atualizar lista de clientes', () => { void load(); })}
        <TextInput value={description} onChangeText={setDescription} placeholder="Descrição (opcional)" style={styles.input} editable={!disabled} multiline />
      </>}
      {button(worksMode ? 'Criar obra' : 'Criar cliente', () => { void save(); }, !name.trim() || worksMode && !selectedClient)}
    </View>
    <TextInput value={query} onChangeText={setQuery} placeholder="Pesquisar por nome" style={styles.input} />
    {button('Atualizar cadastros', () => { void load(); })}
    <Text>{list.length} resultado(s){list.length > 50 ? ' · refine a pesquisa para ver os restantes' : ''}</Text>
    {!loading && !(worksMode ? worksError : clientsError) && (worksMode ? worksLoaded : clientsLoaded) && !list.length && <Text>{query ? 'Nenhum resultado corresponde à pesquisa.' : worksMode ? 'Nenhuma obra cadastrada neste ambiente.' : 'Nenhum cliente cadastrado neste ambiente.'}</Text>}
    {list.slice(0, 50).map(row => <View key={row.id} style={styles.card}><Text style={styles.itemName}>{row.nome}</Text>{worksMode ? <Text>{(row as Work).cliente?.nome || clients.find(c => c.id === (row as Work).cliente_id)?.nome}</Text> : <Text>{(row as Client).is_active ? 'Ativo' : 'Inativo'}</Text>}</View>)}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f6f8' }, content: { padding: 18, gap: 12, paddingBottom: 36 },
  heading: { color: '#111827', fontSize: 24, fontWeight: '700' }, itemName: { color: '#111827', fontSize: 18, fontWeight: '700' },
  error: { color: '#991b1b', backgroundColor: '#fef2f2', padding: 12, borderRadius: 8 },
  card: { padding: 16, gap: 10, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#d1d5db' },
  input: { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af', backgroundColor: '#fff' },
  clientOption: { padding: 14, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#64748b' },
  selected: { borderWidth: 2, borderColor: '#2563eb', backgroundColor: '#eff6ff' },
  button: { padding: 15, backgroundColor: '#2563eb', borderRadius: 10 }, buttonText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' }, disabled: { opacity: .5 },
});
