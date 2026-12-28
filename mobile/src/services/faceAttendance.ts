import { api } from './api';

export type Employee = { id: number; name: string; empresa: string };
export type Site = { obra_id: number; name: string; latitude: number; longitude: number; radius_m: number; max_accuracy_m: number; leader_ids: number[] };
export type Capture = { id: string; user_id: number; user_name: string; captured_at: string; distance_m: number; accuracy_m: number };
export type CaptureSession = { id: string; obra_id: number; obra_name: string; work_date: string; status: 'open' | 'completed' | 'cancelled'; expires_at: string; completed_at: string | null; captures: Capture[]; integration_enabled?: boolean; apontamento_id?: number | null };
export type MachineOption = { checked: boolean; m2?: string; empresa?: string | null; qtd?: number; manobrador_user_id?: number | null; double_journey?: boolean };
export type MachineOperator = { user_id: number; opcao: string; m2: string; double_journey: boolean };
export type MachineOptions = { [key: string]: MachineOption | MachineOperator[] | undefined; manobradores?: MachineOperator[] };
export type ApontamentoValues = { metros_quadrados: string; preparacao: boolean; bruto: boolean; colagem: boolean; acabamento: boolean; serragem: boolean; coli: boolean; optipav: boolean; double_journey_lider: boolean; observacao: string; intervencao_maquinas?: boolean; intervencao_maquinas_opcoes?: MachineOptions | null };
export type ApontamentoDraft = { session_id: string; work_date: string; obra_id: number; obra_name: string; cliente_id: number; cliente_name: string; leader_name: string; projeto_name: string; apontamento_id: number | null; equipa: { user_id: number; name: string; empresa: string; intemperie: boolean; double_journey: boolean }[]; values: ApontamentoValues; conflicts: { user_id: number; name: string; registro_ids: number[] }[] };
export type LocationFix = { latitude: number; longitude: number; accuracy_m: number; timestamp: string; mocked: boolean };

function guard() {
  const url = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED !== 'true' || !url) throw new Error('Configure a API de testes para confirmar diárias.');
  const hostname = new URL(url).hostname.toLowerCase();
  if (hostname === 'api.unidal.pt') throw new Error('Marcações experimentais bloqueadas na API de produção.');
}
async function get<T>(path: string, params?: object, signal?: AbortSignal): Promise<T> {
  guard();
  return (await api.get('/face-attendance' + path, { params, signal })).data;
}
async function post<T>(path: string, data?: object): Promise<T> {
  guard();
  return (await api.post('/face-attendance' + path, data, { timeout: 60000 })).data;
}
export const faceAttendanceApi = {
  prepareApontamento: (id: string) => get<ApontamentoDraft>('/sessions/' + id + '/apontamento'),
  createApontamento: (id: string, data: ApontamentoValues & { equipa: { user_id: number; intemperie: boolean; double_journey: boolean }[] }) => post<{ apontamento_id: number; already_created: boolean }>('/sessions/' + id + '/apontamento', data),
  sites: () => get<Site[]>('/sites'),
  pending: () => get<CaptureSession[]>('/sessions'),
  history: () => get<CaptureSession[]>('/history'),
  session: (id: string) => get<CaptureSession>('/sessions/' + id),
  employees: (sessionId: string, q: string, signal?: AbortSignal) => get<Employee[]>('/employees', { session_id: sessionId, q }, signal),
  configuration: () => get<{ obras: { id: number; name: string }[]; leaders: Employee[] }>('/configuration'),
  async configure(obraId: number, data: Omit<Site, 'obra_id' | 'name'>) {
    guard();
    return (await api.put('/face-attendance/sites/' + obraId, data)).data;
  },
  start: (id: string, obraId: number) => post<CaptureSession>('/sessions', { id, obra_id: obraId }),
  async capture(sessionId: string, userId: number, uri: string, location: LocationFix) {
    guard();
    const form = new FormData();
    form.append('user_id', String(userId));
    form.append('location', JSON.stringify(location));
    form.append('image', { uri, name: 'capture.jpg', type: 'image/jpeg' } as any);
    return (await api.post<CaptureSession>('/face-attendance/sessions/' + sessionId + '/captures', form,
      { timeout: 60000, headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  async remove(sessionId: string, captureId: string) {
    guard();
    return (await api.delete<CaptureSession>('/face-attendance/sessions/' + sessionId + '/captures/' + captureId)).data;
  },
  complete: (s: CaptureSession) => post<CaptureSession>('/sessions/' + s.id + '/complete', { capture_ids: s.captures.map(c => c.id) }),
  cancel: (id: string) => post<CaptureSession>('/sessions/' + id + '/cancel'),
};

export function attendanceError(error: any): string {
  const detail = error?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (error?.code === 'ECONNABORTED' || !error?.response && error?.isAxiosError) return 'Ligação interrompida. Atualize a sessão antes de repetir; os funcionários já validados continuam guardados.';
  return error?.message || 'Não foi possível concluir. Tente novamente.';
}

export function dailyDateLabel(value: string) {
  return value.split('-').reverse().join('/');
}
