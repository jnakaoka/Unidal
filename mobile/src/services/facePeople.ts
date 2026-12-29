import { api } from './api';
import { requireFaceApi } from '../utils/faceEnvironment';

export type FacePerson = { id: number; name: string; empresa: string; is_enrolled: boolean };

export async function searchFacePeople(query: string, enrolledOnly = false, signal?: AbortSignal): Promise<FacePerson[]> {
  requireFaceApi();
  return (await api.get('/biometrics/enrollment/users', { params: { q: query.trim(), enrolled_only: enrolledOnly }, signal })).data;
}
