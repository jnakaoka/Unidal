import { api } from './api';
import { isFaceTestApp } from '../utils/moduleEnvironment';

export type Client = { id: number; nome: string; is_active: boolean };
export type Work = { id: number; nome: string; descricao: string | null; cliente_id: number; cliente?: { id: number; nome: string } | null };

function guard() {
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!isFaceTestApp() || !configured) throw new Error('Cadastros disponíveis apenas na API de testes configurada.');
  const url = new URL(configured);
  if (url.hostname.toLowerCase() === 'api.unidal.pt') throw new Error('O cadastro de testes está bloqueado na API de produção.');
}
export const testCatalog = {
  async clients(): Promise<Client[]> { guard(); return (await api.get('/face-attendance/catalog/clientes')).data; },
  async works(): Promise<Work[]> { guard(); return (await api.get('/face-attendance/catalog/obras')).data; },
  async createClient(nome: string): Promise<Client> { guard(); return (await api.post('/face-attendance/catalog/clientes', { nome, is_active: true })).data; },
  async createWork(nome: string, cliente_id: number, descricao: string): Promise<Work> {
    guard(); return (await api.post('/face-attendance/catalog/obras', { nome, cliente_id, descricao })).data;
  },
};
