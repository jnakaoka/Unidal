import React, { useRef, useState } from "react";
import { ActivityIndicator, Image, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../components/AppTypography";
import { CameraView, useCameraPermissions } from "expo-camera";
import { SafeAreaView } from "react-native-safe-area-context";
import { faceCaptureError } from "../utils/faceCapture";
import { biometricsApi } from "../services/api";

const LIVE_FACE_ENABLED = process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED === "true";

const CAPTURE_GUIDANCE = "Posicione o rosto de frente na moldura, com boa iluminação.";

export default function FaceEnrollmentScreen() {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [profileStatus, setProfileStatus] = useState("");
  const [capturing, setCapturing] = useState(false);
  const [feedback, setFeedback] = useState(CAPTURE_GUIDANCE);

  function resetCapture() {
    setCameraReady(false);
    setPhotoUri(null);
    setFeedback(CAPTURE_GUIDANCE);
  }

  async function capture() {
    if (!cameraRef.current || !cameraReady || capturing || busy || photoUri !== null) return;

    try {
      setCapturing(true);
      const picture = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        exif: false,
      });

      if (picture?.uri) {
        if (LIVE_FACE_ENABLED) {
          setBusy(true);
          setFeedback("A validar a fotografia. Aguarde a resposta da API...");
          try {
            await biometricsApi.checkCapture(picture.uri);
            setFeedback("Rosto validado. Captura aceite.");
          } catch (error: any) {
            const failure = faceCaptureError(error);
            setFeedback(failure.message);
            Alert.alert(failure.title, failure.message);
            return;
          } finally {
            setBusy(false);
          }
        } else {
          setFeedback("Fotografia capturada localmente. Sem envio à API.");
        }
        setPhotoUri(picture.uri);
      }
    } catch {
      Alert.alert("Erro", "Não foi possível capturar a fotografia.");
    } finally {
      setCapturing(false);
    }
  }

  function finishDemo() {
    Alert.alert(
      "Demonstração concluída",
      "A fotografia foi capturada no dispositivo. Não foi enviada para a API nem foi criado um cadastro biométrico.",
      [
        { text: "Continuar a testar", style: "cancel" },
        { text: "Recomeçar", onPress: resetCapture },
      ]
    );
  }

  async function checkStatus() {
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0) {
      Alert.alert("Atenção", "Indique um ID válido.");
      return;
    }
    try {
      setBusy(true);
      const result = await biometricsApi.status(id);
      setProfileStatus(result.is_enrolled ? "Perfil facial ativo" : "Sem perfil facial ativo");
    } catch (error: any) {
      Alert.alert("Erro ao consultar", error?.response?.data?.detail || "Não foi possível consultar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  function confirmRevoke() {
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0) {
      Alert.alert("Atenção", "Indique um ID válido.");
      return;
    }
    Alert.alert("Revogar perfil facial", "O template biométrico será apagado. Deseja continuar?", [
      { text: "Cancelar", style: "cancel" },
      { text: "Revogar", style: "destructive", onPress: async () => {
        try {
          setBusy(true);
          await biometricsApi.revoke(id);
          setProfileStatus("Perfil facial revogado");
          Alert.alert("Concluído", "O perfil facial foi revogado.");
        } catch (error: any) {
          Alert.alert("Erro ao revogar", error?.response?.data?.detail || "Não foi possível revogar o perfil.");
        } finally {
          setBusy(false);
        }
      } },
    ]);
  }

  async function finishEnrollment() {
    if (!LIVE_FACE_ENABLED) {
      finishDemo();
      return;
    }
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0 || !photoUri) {
      Alert.alert("Atenção", "Indique um ID válido e capture uma fotografia.");
      return;
    }
    try {
      setBusy(true);
      await biometricsApi.enroll(id, photoUri);
      setProfileStatus("Perfil facial ativo");
      Alert.alert("Cadastro concluído", "Template facial registado.", [
        { text: "OK", onPress: () => { resetCapture(); setUserId(""); } },
      ]);
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      Alert.alert("Falha no cadastro", typeof detail === "string" ? detail : "Não foi possível cadastrar o rosto.");
    } finally {
      setBusy(false);
    }
  }

  if (!permission) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.permissionTitle}>Acesso à câmera</Text>
        <Text style={styles.permissionText}>
          A Unidal precisa da câmera frontal para realizar o cadastro facial.
        </Text>
        <TouchableOpacity style={styles.primaryButton} onPress={requestPermission}>
          <Text style={styles.primaryButtonText}>Permitir câmera</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={["bottom", "left", "right"]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.form}>
        <Text style={styles.title}>{LIVE_FACE_ENABLED ? "Cadastro facial experimental" : "Demonstração facial local"}</Text>
        <Text style={styles.subtitle}>
          {LIVE_FACE_ENABLED ? "Uma fotografia será enviada à API para validação. Utilize apenas participantes autorizados." : "Teste da câmara e de uma fotografia no dispositivo. Não há deteção automática de rostos nem envio de imagens à API."}
        </Text>
      </View>

      {LIVE_FACE_ENABLED && (
        <View style={styles.form}>
          <Text style={styles.label}>ID do funcionário autorizado</Text>
          <TextInput style={styles.input} keyboardType="number-pad" value={userId} onChangeText={(value) => { setUserId(value); setProfileStatus(""); }} editable={!busy} placeholder="ID do utilizador" />
          <View style={styles.profileActions}>
            <TouchableOpacity style={styles.profileButton} onPress={checkStatus} disabled={busy}>
              <Text style={styles.profileButtonText}>Consultar estado</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.profileButton} onPress={confirmRevoke} disabled={busy}>
              <Text style={styles.profileButtonText}>Revogar perfil</Text>
            </TouchableOpacity>
          </View>
          {!!profileStatus && <Text style={styles.feedback}>{profileStatus}</Text>}
        </View>
      )}
      <View style={[styles.cameraContainer, photoUri && LIVE_FACE_ENABLED ? styles.validatedCapture : null]}>
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={styles.camera} resizeMode="contain" accessibilityLabel="Fotografia facial capturada" />
        ) : (
          <>
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing="front"
              mirror
              onCameraReady={() => setCameraReady(true)}
            />
            <View style={styles.faceGuide} pointerEvents="none" />
          </>
        )}
      </View>

      <View style={styles.controls}>
        <Text style={styles.instruction}>{photoUri ? (LIVE_FACE_ENABLED ? "Fotografia validada. Confirme ou refaça." : "Fotografia capturada. Confirme ou refaça.") : "Olhe diretamente para a câmera"}</Text>
        <Text style={styles.feedback}>{feedback}</Text>

        {!photoUri ? (
          <TouchableOpacity
            style={[styles.captureButton, (!cameraReady || capturing || busy) && styles.disabled]}
            onPress={capture}
            disabled={!cameraReady || capturing || busy}
          >
            {capturing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryButtonText}>Capturar</Text>
            )}
          </TouchableOpacity>
        ) : (
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={resetCapture}
              disabled={busy}
            >
              <Text style={styles.secondaryButtonText}>Refazer</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={finishEnrollment}
              disabled={busy}
            >
              <Text style={styles.primaryButtonText}>{busy ? "A processar..." : LIVE_FACE_ENABLED ? "Enviar cadastro" : "Concluir demonstração"}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  profileActions: { flexDirection: "row", gap: 8, marginTop: 10 },
  profileButton: { flex: 1, borderWidth: 1, borderColor: "#9ca3af", padding: 10, borderRadius: 8, alignItems: "center" },
  profileButtonText: { color: "#374151", fontWeight: "600" },
  feedback: { textAlign: "center", color: "#374151", fontSize: 13, marginBottom: 10 },
  container: { flex: 1, backgroundColor: "#f9fafb" },
  content: { paddingBottom: 20 },
  center: {
    flex: 1,
    padding: 24,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#f9fafb",
  },
  form: { padding: 16 },
  title: { fontSize: 24, fontWeight: "700", color: "#111827" },
  subtitle: { marginTop: 6, color: "#6b7280", lineHeight: 20 },
  label: { marginTop: 16, marginBottom: 6, fontWeight: "600", color: "#374151" },
  input: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  cameraContainer: {
    marginHorizontal: 16,
    aspectRatio: 3 / 4,
    overflow: "hidden",
    borderRadius: 18,
    backgroundColor: "#111827",
  },
  validatedCapture: { borderWidth: 3, borderColor: "#16a34a" },
  camera: { flex: 1 },
  faceGuide: {
    position: "absolute",
    left: "15%",
    top: "15%",
    width: "70%",
    height: "70%",
    borderRadius: 1000,
    borderWidth: 3,
    borderColor: "#fff",
  },
  controls: { padding: 16 },
  instruction: { textAlign: "center", fontSize: 17, fontWeight: "600", color: "#111827" },
  permissionTitle: { fontSize: 22, fontWeight: "700", marginBottom: 8 },
  permissionText: { textAlign: "center", color: "#6b7280", marginBottom: 20 },
  primaryButton: {
    backgroundColor: "#2563eb",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
  },
  captureButton: {
    backgroundColor: "#2563eb",
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
  },
  primaryButtonText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  secondaryButton: {
    borderWidth: 1,
    borderColor: "#9ca3af",
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: "center",
    flex: 1,
  },
  secondaryButtonText: { color: "#374151", fontWeight: "700", fontSize: 16 },
  actionRow: { flexDirection: "row", gap: 10 },
  disabled: { opacity: 0.55 },
});
