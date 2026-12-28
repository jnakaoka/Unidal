import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText as Text, AppTextInput as TextInput } from '../components/AppTypography';
import { attendanceError, dailyDateLabel, faceAttendanceApi as api, ApontamentoDraft, ApontamentoValues, MachineOption, MachineOptions } from '../services/faceAttendance';

const STAGES: { key: keyof ApontamentoValues; label: string }[] = [
  { key: 'preparacao', label: 'Preparação' }, { key: 'bruto', label: 'Bruto' }, { key: 'colagem', label: 'Colagem' },
  { key: 'acabamento', label: 'Acabamento' }, { key: 'serragem', label: 'Serragem' }, { key: 'coli', label: 'Coli' }, { key: 'optipav', label: 'Optipav' },
];

const MACHINES = [
  ['manobradorApenas', 'Manobrador de máquina apenas', true],
  ['laserComManobrador', 'Laser com manobrador', true], ['poComManobrador', 'Pó com manobrador', true],
  ['laserWS940CComManobrador', 'Laser WS940C com manobrador', true], ['lazerYZ30ComManobrador', 'Laser YZ30 com manobrador', true],
  ['manobrador', 'Manobrador (quantidade)', false], ['soLaser', 'Só laser', false], ['soPo', 'Só pó', false],
  ['soMaqLaserWS940C', 'Só máquina Laser WS940C', false], ['soMaqLazerYZ30', 'Só máquina Laser YZ30', false],
] as const;

export default function ApontamentoReviewScreen({ route }: any) {
  const sessionId = route.params?.sessionId as string;
  const [draft, setDraft] = useState<ApontamentoDraft | null>(null);
  const [values, setValues] = useState<ApontamentoValues | null>(null);
  const [members, setMembers] = useState<ApontamentoDraft['equipa']>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recordId, setRecordId] = useState<number | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  async function load() {
    setError('');
    const row = await api.prepareApontamento(sessionId);
    if (!alive.current) return;
    setDraft(row); setValues(row.values); setMembers(row.equipa); setRecordId(row.apontamento_id);
  }
  useEffect(() => {
    alive.current = true; setBusy(true);
    load().catch(e => { if (alive.current) setError(attendanceError(e)); }).finally(() => { if (alive.current) setBusy(false); });
    return () => { alive.current = false; };
  }, [sessionId]);
  async function save() {
    if (lock.current || !values || !draft || recordId) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const options = values.intervencao_maquinas_opcoes;
      const machineValues = options ? { ...options, manobradores: (options.manobradores || []).map(m => ({ ...m, double_journey: !!members.find(person => person.user_id === m.user_id)?.double_journey })), ...(options.manobradorApenas ? { manobradorApenas: { ...(options.manobradorApenas as MachineOption), double_journey: !!members.find(person => person.user_id === (options.manobradorApenas as MachineOption).manobrador_user_id)?.double_journey } } : {}) } : null;
      const result = await api.createApontamento(sessionId, { ...values, intervencao_maquinas_opcoes: machineValues, equipa: members.map(({ user_id, intemperie, double_journey }) => ({ user_id, intemperie, double_journey })) });
      if (alive.current) { setRecordId(result.apontamento_id); Alert.alert('Apontamento criado', 'Referência: ' + result.apontamento_id); }
    } catch (e) {
      // Se o servidor gravou e a resposta se perdeu, a consulta recupera o vínculo único.
      try {
        const latest = await api.prepareApontamento(sessionId);
        if (latest.apontamento_id) { if (alive.current) { setDraft(latest); setValues(latest.values); setMembers(latest.equipa); setRecordId(latest.apontamento_id); } return; }
      } catch { /* manter todos os dados para nova tentativa */ }
      if (alive.current) setError(attendanceError(e));
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  function machineOption(key: string): MachineOption {
    return (values?.intervencao_maquinas_opcoes?.[key] as MachineOption) || { checked: false };
  }
  function changeMachine(key: string, patch: Partial<MachineOption>) {
    if (!values) return;
    const options: MachineOptions = { ...(values.intervencao_maquinas_opcoes || {}), [key]: { ...machineOption(key), ...patch } };
    if (patch.checked === false) {
      options[key] = { checked: false };
      options.manobradores = (options.manobradores || []).filter(m => m.opcao !== key);
    }
    setValues({ ...values, intervencao_maquinas_opcoes: options });
  }
  function toggleOperator(key: string, userId: number) {
    if (!values) return;
    if (key === 'manobradorApenas') {
      const person = members.find(m => m.user_id === userId)!;
      changeMachine(key, { manobrador_user_id: userId, empresa: person.empresa, double_journey: person.double_journey });
      return;
    }
    const options = values.intervencao_maquinas_opcoes || {};
    const list = options.manobradores || [];
    const exists = list.some(m => m.opcao === key && m.user_id === userId);
    const person = members.find(m => m.user_id === userId)!;
    setValues({ ...values, intervencao_maquinas_opcoes: { ...options, manobradores: exists ? list.filter(m => !(m.opcao === key && m.user_id === userId)) : [...list, { user_id: userId, opcao: key, m2: machineOption(key).m2 || '', double_journey: person.double_journey }] } });
  }
  function confirm() {
    if (!draft || busy) return;
    Alert.alert('Criar apontamento da diária?', dailyDateLabel(draft.work_date) + ' · ' + draft.obra_name + '\n\n' + members.map(m => m.name).join('\n') + '\n\nConfirme a equipa e os dados de produção. Nenhuma hora de fotografia será convertida em horas trabalhadas.', [
      { text: 'Voltar', style: 'cancel' }, { text: 'Confirmar apontamento', onPress: () => { void save(); } },
    ]);
  }
  const readonly = busy || !!recordId;
  const button = (label: string, action: () => void, disabled = false) => <TouchableOpacity disabled={disabled || busy} style={[styles.button, (disabled || busy) && styles.disabled]} onPress={action}><Text style={styles.buttonText}>{label}</Text></TouchableOpacity>;
  return <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.title}>Rever apontamento</Text>
    {busy && <ActivityIndicator color="#2563eb" />}
    {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    {!!recordId && <Text style={styles.success} accessibilityLiveRegion="polite">Apontamento #{recordId} criado e ligado à sessão. Não é necessário repetir.</Text>}
    {draft && values && <>
      <View style={styles.card}><Text style={styles.heading}>{dailyDateLabel(draft.work_date)} · {draft.obra_name}</Text><Text>Cliente: {draft.cliente_name}</Text><Text>Responsável: {draft.leader_name}</Text><Text>{members.length} funcionário(s) com diária confirmada</Text></View>
      <Text>Esta revisão cria o apontamento normal da diária na base de testes. As horas das capturas servem apenas para auditoria.</Text>
      {draft.conflicts.length > 0 && !recordId && <View style={styles.card}><Text style={styles.error}>Já existem apontamentos para:</Text>{draft.conflicts.map(c => <Text key={c.user_id}>{c.name} · referências {c.registro_ids.join(', ')}</Text>)}<Text>Reveja os registos existentes antes de continuar.</Text></View>}
      <Text style={styles.heading}>Produção e etapas</Text>
      <TextInput value={values.metros_quadrados || ''} editable={!readonly} placeholder="Metros quadrados (opcional)" style={styles.input} maxLength={255} onChangeText={v => setValues({ ...values, metros_quadrados: v })} />
      {STAGES.map(stage => <TouchableOpacity key={stage.key} disabled={readonly} accessibilityRole="checkbox" accessibilityState={{ checked: !!values[stage.key] }} style={styles.option} onPress={() => setValues({ ...values, [stage.key]: !values[stage.key] })}><Text>{values[stage.key] ? '✓ ' : '☐ '}{stage.label}</Text></TouchableOpacity>)}
      <TouchableOpacity disabled={readonly} accessibilityRole="checkbox" accessibilityState={{ checked: !!values.intervencao_maquinas }} style={styles.option} onPress={() => setValues({ ...values, intervencao_maquinas: !values.intervencao_maquinas, intervencao_maquinas_opcoes: values.intervencao_maquinas ? null : {} })}><Text>{values.intervencao_maquinas ? '✓ ' : '☐ '}Intervenção de máquinas</Text></TouchableOpacity>
      {!!values.intervencao_maquinas && <><Text>Selecione os maquinistas pelo nome entre os funcionários validados. O maquinista pode ser o próprio responsável, desde que também esteja validado nesta sessão.</Text>
        {MACHINES.map(([key, label, withOperator]) => <View key={key} style={styles.card}>
          <TouchableOpacity disabled={readonly} accessibilityRole="checkbox" accessibilityState={{ checked: !!machineOption(key).checked }} style={styles.option} onPress={() => changeMachine(key, { checked: !machineOption(key).checked })}><Text>{machineOption(key).checked ? '✓ ' : '☐ '}{label}</Text></TouchableOpacity>
          {!!machineOption(key).checked && <>
            {key !== 'manobrador' && key !== 'manobradorApenas' && <TextInput editable={!readonly} placeholder={'m² · ' + label} value={machineOption(key).m2 || ''} style={styles.input} onChangeText={m2 => {
              const options = values.intervencao_maquinas_opcoes || {};
              setValues({ ...values, intervencao_maquinas_opcoes: { ...options, [key]: { ...machineOption(key), m2 }, manobradores: (options.manobradores || []).map(m => m.opcao === key ? { ...m, m2 } : m) } });
            }} />}
            {key === 'manobrador' && <TextInput editable={!readonly} placeholder="Quantidade de manobradores" keyboardType="number-pad" value={String(machineOption(key).qtd ?? 1)} style={styles.input} onChangeText={v => changeMachine(key, { qtd: Number(v) || 1 })} />}
            <TextInput editable={!readonly} placeholder={'Empresa · ' + label} value={machineOption(key).empresa || ''} style={styles.input} onChangeText={empresa => changeMachine(key, { empresa })} />
            {withOperator && members.map(m => {
              const checked = key === 'manobradorApenas' ? machineOption(key).manobrador_user_id === m.user_id : (values.intervencao_maquinas_opcoes?.manobradores || []).some(op => op.opcao === key && op.user_id === m.user_id);
              return <TouchableOpacity key={m.user_id} disabled={readonly} accessibilityRole="checkbox" accessibilityState={{ checked }} style={styles.option} onPress={() => toggleOperator(key, m.user_id)}><Text>{checked ? '✓ ' : '☐ '}{m.name} · {label}</Text></TouchableOpacity>;
            })}
          </>}
        </View>)}
      </>}
      <Text style={styles.heading}>Equipa validada</Text>
      <Text>O responsável não é acrescentado automaticamente à equipa; só participa se também tiver uma diária validada.</Text>
      {members.map(m => <View key={m.user_id} style={styles.card}><Text style={styles.heading}>{m.name}</Text><Text>{m.empresa}</Text>{(['intemperie', 'double_journey'] as const).map(key => <TouchableOpacity key={key} disabled={readonly} accessibilityRole="checkbox" accessibilityState={{ checked: m[key] }} style={styles.option} onPress={() => setMembers(rows => rows.map(row => row.user_id === m.user_id ? { ...row, [key]: !row[key] } : row))}><Text>{m[key] ? '✓ ' : '☐ '}{key === 'intemperie' ? 'Intempérie' : 'Double Journey'}</Text></TouchableOpacity>)}</View>)}
      <TouchableOpacity disabled={readonly} accessibilityRole="checkbox" accessibilityState={{ checked: values.double_journey_lider }} style={styles.option} onPress={() => setValues({ ...values, double_journey_lider: !values.double_journey_lider })}><Text>{values.double_journey_lider ? '✓ ' : '☐ '}Double Journey do responsável (regra do apontamento atual)</Text></TouchableOpacity>
      <TextInput value={values.observacao || ''} editable={!readonly} placeholder="Observações (opcional)" multiline maxLength={5000} style={styles.input} onChangeText={v => setValues({ ...values, observacao: v })} />
      {!recordId && button('Rever e criar apontamento', confirm, draft.conflicts.length > 0)}
    </>}
    {button('Atualizar revisão', () => { if (lock.current) return; setBusy(true); load().catch(e => setError(attendanceError(e))).finally(() => { if (alive.current) setBusy(false); }); })}
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: '#f5f6f8' }, content: { padding: 18, gap: 12, paddingBottom: 36 }, title: { fontSize: 26, fontWeight: '700' }, heading: { fontSize: 18, fontWeight: '700' }, card: { padding: 14, gap: 8, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#d1d5db' }, option: { padding: 14, backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#9ca3af' }, input: { padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#9ca3af' }, button: { padding: 16, backgroundColor: '#2563eb', borderRadius: 10 }, buttonText: { color: '#fff', textAlign: 'center', fontWeight: '700', fontSize: 16 }, error: { color: '#991b1b' }, success: { color: '#166534', fontWeight: '700' }, disabled: { opacity: .5 } });
