/** O APK de laboratório nunca comunica com a biometria de produção. */
export function requireFaceApi() {
  if (process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED !== 'true') throw new Error('Biometria experimental desativada neste APK.');
  const configured = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!configured) throw new Error('Configure a API de testes antes de usar a biometria.');
  let url: URL;
  try { url = new URL(configured); } catch { throw new Error('URL da API facial inválida.'); }
  if (process.env.EXPO_PUBLIC_FACE_PILOT_ENABLED === 'true') {
    if (url.origin !== 'https://api.unidal.pt' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('O piloto exige a API de produção HTTPS configurada corretamente.');
  } else if (url.hostname.toLowerCase() === 'api.unidal.pt') {
    throw new Error('Biometria experimental bloqueada na API de produção.');
  }
}
