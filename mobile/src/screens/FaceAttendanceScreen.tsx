import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../components/AppTypography";
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { attendanceError, dailyDateLabel, CaptureSession, Employee, faceAttendanceApi as api, Site } from '../services/faceAttendance';
import { freshLocation, sessionRequestId } from '../utils/attendanceLocation';

export default function FaceAttendanceScreen({ navigation }: any) {
  const { user } = useAuth();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  const startId = useRef(sessionRequestId());
  const [busy, setBusy] = useState(false);
  const [sites, setSites] = useState<Site[]>([]);
  const [pending, setPending] = useState<CaptureSession[]>([]);
  const [history, setHistory] = useState<CaptureSession[]>([]);
  const [site, setSite] = useState<Site | null>(null);
  const [session, setSession] = useState<CaptureSession | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Employee[]>([]);
  const [selected, setSelected] = useState<Employee | null>(null);
  const [ready, setReady] = useState(false);
  const [front, setFront] = useState(false);
  const [feedback, setFeedback] = useState('Selecione a obra para começar.');
  const isAdmin = user?.perfil?.nome?.toLowerCase() === 'admin';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useFocusEffect(useCallback(() => {
    let active = true;
    Promise.all([api.sites(), api.pending(), api.history()]).then(([s, p, h]) => { if (active) { setSites(s); setPending(p); setHistory(h); setSession(current => current ? [...p, ...h].find(row => row.id === current.id) || current : current); } })
      .catch(e => { if (active) setFeedback(attendanceError(e)); });
    return () => { active = false; };
  }, []));
  useEffect(() => {
    setResults([]);
    if (query.trim().length < 2 || !session || session.status !== 'open') return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.employees(session.id, query.trim(), controller.signal).then(r => { if (!controller.signal.aborted) setResults(r); })
        .catch(e => { if (!controller.signal.aborted) setFeedback(attendanceError(e)); });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, session?.id, session?.status]);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await action(); }
    catch (e) { if (mounted.current) { const message = attendanceError(e); setFeedback(message); Alert.alert('Não foi possível concluir', message); } }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function refresh(id: string) {
    const row = await api.session(id);
    if (mounted.current) { setSession(row); setSelected(null); setReady(false); }
    return row;
  }
  function capture() {
    if (!session || !selected || !camera.current || !ready) return;
    const current = session, person = selected;
    run(async () => {
      setFeedback('A obter localização precisa…');
      const fix = await freshLocation();
      setFeedback('A capturar o rosto…');
      const photo = await camera.current?.takePictureAsync({ quality: .8, exif: false });
      if (!photo?.uri) throw new Error('Não foi possível capturar a fotografia.');
      setFeedback('A validar rosto e localização…');
      try {
        const row = await api.capture(current.id, person.id, photo.uri, fix);
        if (mounted.current) { setSession(row); setSelected(null); setReady(false); setQuery(''); setFeedback(person.name + ' validado. Diária ainda por confirmar.'); }
      } catch (e) {
        // Uma resposta pode perder-se depois de o servidor aceitar: recuperar antes de repetir.
        try { await refresh(current.id); } catch { /* a lista original mantém-se disponível */ }
        throw e;
      }
    });
  }
  function confirm() {
    if (!session || !session.captures.length) return;
    const current = session;
    Alert.alert('Confirmar diárias de ' + dailyDateLabel(current.work_date), current.obra_name + '\n\n' + current.captures.map(c => c.user_name).join('\n') + '\n\nSerá confirmada uma diária por funcionário nesta obra e data. As horas das capturas ficam apenas para auditoria.', [
      { text: 'Voltar', style: 'cancel' }, { text: 'Confirmar diárias', onPress: () => run(async () => {
        try { setSession(await api.complete(current)); setFeedback('Todas as diárias foram confirmadas.'); }
        catch (e) {
          try { const latest = await refresh(current.id); if (latest.status === 'completed') { setFeedback('Todas as diárias foram confirmadas.'); return; } } catch { /* preservar para repetir */ }
          throw e;
        }
      }) },
    ]);
  }
  const button = (label: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity disabled={disabled || busy} onPress={onPress} style={[styles.button, (disabled || busy) && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>
  );
  if (process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED !== 'true') return <View style={styles.card}><Text>Marcações faciais desativadas neste APK.</Text></View>;

  return <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Diárias da equipa</Text>
      <Text style={styles.feedback} accessibilityLiveRegion="polite">{feedback}</Text>
      {busy && <ActivityIndicator size="large" />}
      {!session ? <>
        {pending.length > 0 && <View style={styles.card}><Text style={styles.heading}>Retomar capturas pendentes</Text>{pending.map(p => <View key={p.id}>{button(p.obra_name + ' · ' + dailyDateLabel(p.work_date) + ' · ' + p.captures.length + ' validados', () => run(async () => { await refresh(p.id); setFeedback('Sessão recuperada. Reveja os funcionários antes de concluir.'); }))}</View>)}</View>}
        {history.length > 0 && <View style={styles.card}><Text style={styles.heading}>Últimas sessões concluídas</Text>{history.map(h => <View key={h.id}>{button(h.obra_name + ' · ' + dailyDateLabel(h.work_date) + ' · ' + (h.completed_at ? new Date(h.completed_at).toLocaleString('pt-PT') : ''), () => run(async () => { await refresh(h.id); setFeedback('Diárias já confirmadas. Não é necessário repetir as capturas.'); }))}</View>)}</View>}
        <Text style={styles.heading}>Obra</Text>
        {sites.map(s => <TouchableOpacity disabled={busy} key={s.obra_id} style={[styles.card, site?.obra_id === s.obra_id && styles.chosen]} onPress={() => { startId.current = sessionRequestId(); setSite(s); }}><Text>{s.name}</Text></TouchableOpacity>)}
        {!sites.length && <Text>Nenhuma obra configurada ou autorizada. Peça a configuração a um administrador.</Text>}
        {button('Iniciar capturas da diária', () => run(async () => { if (site) { setSession(await api.start(startId.current, site.obra_id)); setFeedback('Pesquise o funcionário pelo nome.'); } }), !site)}
        {isAdmin && button('Configurar obras e responsáveis', () => navigation.navigate('FaceAttendanceSite'))}
      </> : <>
        <View style={styles.card}><Text style={styles.heading}>{session.obra_name} · {dailyDateLabel(session.work_date)}</Text><Text>{session.status === 'completed' ? 'Diárias confirmadas' : session.status === 'cancelled' ? 'Sessão cancelada' : 'Capturas pendentes de confirmação'}</Text></View>
        {session.status === 'open' && <>
          {button('Atualizar sessão', () => run(async () => { await refresh(session.id); setFeedback('Lista atualizada.'); }))}
          <TextInput style={styles.input} placeholder="Pesquisar funcionário pelo nome" value={query} editable={!busy} onChangeText={v => { setQuery(v); setSelected(null); setReady(false); }} />
          <Text>Escreva pelo menos duas letras. Resultados limitados a 30; refine o nome se necessário.</Text>
          {results.map(p => <TouchableOpacity key={p.id} disabled={busy || session.captures.some(c => c.user_id === p.id)} style={[styles.card, selected?.id === p.id && styles.chosen]} onPress={() => { setSelected(p); setReady(false); }}><Text style={styles.heading}>{p.name}</Text><Text>{p.empresa}{session.captures.some(c => c.user_id === p.id) ? ' · Já validado' : ''}</Text></TouchableOpacity>)}
          {selected && <View style={styles.card}>
            <Text style={styles.heading}>{selected.name}</Text>
            {!permission?.granted ? button('Permitir câmara', () => { requestPermission(); }) : <>
              {focused && <View style={styles.cameraBox}><CameraView key={String(selected.id) + String(front)} ref={camera} style={styles.camera} facing={front ? 'front' : 'back'} onCameraReady={() => setReady(true)} onMountError={() => { setReady(false); setFeedback('Não foi possível abrir a câmara.'); }} /><View pointerEvents="none" style={styles.guide} /></View>}
              {button('Trocar câmara', () => { setFront(!front); setReady(false); })}
              <Text>Enquadre apenas o rosto do funcionário selecionado, de frente e com boa iluminação.</Text>
              {button('Capturar e validar', capture, !ready)}
            </>}
          </View>}
        </>}
        <Text style={styles.heading}>{session.captures.length} funcionário(s) {session.status === 'completed' ? 'com diária confirmada' : 'validado(s), por confirmar'}</Text>
        {session.captures.map(c => <View key={c.id} style={styles.card}><Text style={styles.heading}>{c.user_name}</Text><Text>Captura (auditoria): {new Date(c.captured_at).toLocaleTimeString('pt-PT')} · distância {c.distance_m.toFixed(0)} m · precisão ±{c.accuracy_m.toFixed(0)} m</Text>{session.status === 'open' && button('Retirar da lista', () => run(async () => { setSession(await api.remove(session.id, c.id)); }))}</View>)}
        {session.status === 'completed' && session.integration_enabled && button(session.apontamento_id ? 'Ver apontamento #' + session.apontamento_id : 'Preparar apontamento da diária', () => navigation.navigate('ApontamentoReview', { sessionId: session.id }))}
        {session.status === 'open' ? <>
          {button('Concluir capturas e confirmar diárias', confirm, !session.captures.length)}
          {button('Cancelar sessão', () => Alert.alert('Cancelar capturas?', 'Nenhuma diária será confirmada.', [{ text: 'Voltar', style: 'cancel' }, { text: 'Cancelar sessão', style: 'destructive', onPress: () => run(async () => { setSession(await api.cancel(session.id)); }) }]))}
        </> : button('Nova sessão', () => { startId.current = sessionRequestId(); if (session.status === 'completed') setHistory(h => [session, ...h.filter(x => x.id !== session.id)].slice(0, 20)); setSession(null); setPending(pending.filter(p => p.id !== session.id)); setQuery(''); setSelected(null); setFeedback('Selecione a obra para a próxima sessão.'); })}
      </>}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f6f8' }, content: { padding: 16, paddingBottom: 36, gap: 12 },
  title: { fontSize: 26, fontWeight: '700' }, heading: { fontWeight: '700', fontSize: 18 },
  feedback: { color: '#374151', lineHeight: 22 }, card: { padding: 14, gap: 8, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#d1d5db' },
  chosen: { borderColor: '#2563eb', borderWidth: 2 }, input: { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af', backgroundColor: '#fff' },
  row: { flexDirection: 'row', gap: 12 }, button: { padding: 14, backgroundColor: '#2563eb', borderRadius: 10, alignItems: 'center', marginVertical: 4 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' }, disabled: { opacity: .45 },
  cameraBox: { height: 340, overflow: 'hidden', borderRadius: 16 }, camera: { flex: 1 },
  guide: { position: 'absolute', left: '15%', top: '12%', width: '70%', height: '76%', borderRadius: 1000, borderWidth: 3, borderColor: '#fff' },
});
