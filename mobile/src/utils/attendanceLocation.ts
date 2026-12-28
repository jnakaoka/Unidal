import * as Location from 'expo-location';
import { LocationFix } from '../services/faceAttendance';

export async function freshLocation(): Promise<LocationFix> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error('Permita a localização precisa para validar a obra.');
  if (!(await Location.hasServicesEnabledAsync())) throw new Error('Ative o GPS do telemóvel.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('O GPS demorou demasiado. Vá para uma zona aberta e tente novamente.')), 25000); }),
    ]);
    if (position.mocked) throw new Error('Localização simulada não permitida.');
    if (!position.coords.accuracy || Date.now() - position.timestamp > 30000) throw new Error('O GPS ainda não devolveu uma posição precisa e recente. Tente novamente.');
    return { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy_m: position.coords.accuracy,
      timestamp: new Date(position.timestamp).toISOString(), mocked: false };
  } finally { if (timer) clearTimeout(timer); }
}

// Identificador de idempotência, não é uma credencial; o servidor exige autenticação e propriedade.
export function sessionRequestId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}
