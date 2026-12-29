/** As sessões da API local nunca são partilhadas com a plataforma web de produção. */
export function isFaceTestApp() {
  return process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED === 'true' && process.env.EXPO_PUBLIC_FACE_PILOT_ENABLED !== 'true';
}

export function canUseProductionWeb() {
  if (isFaceTestApp()) return false;
  try {
    const api = new URL(process.env.EXPO_PUBLIC_API_BASE_URL || 'https://api.unidal.pt');
    return api.origin === 'https://api.unidal.pt';
  } catch { return false; }
}

export function moduleTarget(path: string) {
  if (isFaceTestApp()) {
    if (path === '/clientes') return { screen: 'TestCatalog', params: { kind: 'clientes', title: 'Clientes' } };
    if (path === '/obras') return { screen: 'TestCatalog', params: { kind: 'obras', title: 'Obras' } };
    return null;
  }
  return canUseProductionWeb() ? { screen: 'WebModule', params: { path } } : null;
}
