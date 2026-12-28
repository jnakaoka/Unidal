import { api } from './api';
import { isFaceTestApp } from '../utils/moduleEnvironment';

export type FacePerson = { id: number; name: string; empresa: string; is_enrolled: boolean };

export async function searchFacePeople(query: string, enrolledOnly = false, signal?: AbortSignal): Promise<FacePerson[]> {
  const url = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!isFaceTestApp() || !url) throw new Error('Configure a API de testes para consultar os funcionários.');
  if (new URL(url).hostname.toLowerCase() === 'api.unidal.pt') throw new Error('Consulta facial experimental bloqueada na API de produção.');
  return (await api.get('/biometrics/enrollment/users', { params: { q: query.trim(), enrolled_only: enrolledOnly }, signal })).data;
}
