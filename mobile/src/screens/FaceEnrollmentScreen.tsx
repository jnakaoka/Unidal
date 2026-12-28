import React, { useRef, useState } from "react";
import { ActivityIndicator, Image, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText as Text } from "../components/AppTypography";
import { CameraView, useCameraPermissions } from "expo-camera";
import { SafeAreaView } from "react-native-safe-area-context";
import { faceCaptureError } from "../utils/faceCapture";
import { biometricsApi } from "../services/api";

import FaceEmployeeSelect from "../components/FaceEmployeeSelect";
import { FacePerson } from "../services/facePeople";

const LIVE_FACE_ENABLED = process.env.EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED === "true";

const CAPTURE_GUIDANCE = "Posicione o rosto de frente na moldura, com boa iluminação.";

export default function FaceEnrollmentScreen() {
  const cameraRef = useRef<CameraView | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);
  const [front, setFront] = useState(true);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [person, setPerson] = useState<FacePerson | null>(null);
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
    if (!cameraRef.current || !cameraReady || capturing || busy || photoUri !== null || (LIVE_FACE_ENABLED && !person)) return;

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
    const id = person?.id;
    if (!id) {
      Alert.alert("Atenção", "Selecione o funcionário pelo nome.");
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
    const id = person?.id;
    if (!id) {
      Alert.alert("Atenção", "Selecione o funcionário pelo nome.");
      return;
    }
    Alert.alert("Revogar perfil facial", "O perfil facial de " + person?.name + " será removido. Deseja continuar?", [
      { text: "Cancelar", style: "cancel" },
      { text: "Revogar", style: "destructive", onPress: async () => {
        try {
          setBusy(true);
          await biometricsApi.revoke(id);
          setProfileStatus("Perfil facial revogado");
          setPerson(current => current ? { ...current, is_enrolled: false } : null);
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
    const id = person?.id;
    if (!id || !photoUri) {
      Alert.alert("Atenção", "Selecione o funcionário e capture uma fotografia.");
      return;
    }
    try {
      setBusy(true);
      await biometricsApi.enroll(id, photoUri);
      setPerson(current => current ? { ...current, is_enrolled: true } : null);
      setProfileStatus("Perfil facial ativo");
      Alert.alert("Cadastro concluído", "A fotografia foi associada a " + person?.name + ". Este funcionário já pode ser pesquisado nas diárias.", [
        { text: "OK", onPress: () => { resetCapture(); setPerson(null); setProfileStatus(""); } },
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
          A Unidal precisa da câmara para associar a fotografia ao funcionário selecionado.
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
          <FaceEmployeeSelect selected={person} disabled={busy || capturing} onSelect={value => { resetCapture(); setPerson(value); setProfileStatus(""); }} />
          <View style={styles.profileActions}>
            <TouchableOpacity style={styles.profileButton} onPress={checkStatus} disabled={busy || capturing || !person}>
              <Text style={styles.profileButtonText}>Consultar estado</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.profileButton} onPress={confirmRevoke} disabled={busy || capturing || !person}>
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
              key={String(person?.id ?? "demo") + String(front)}
              ref={cameraRef}
              style={styles.camera}
              facing={front ? "front" : "back"}
              mirror={front}
              onCameraReady={() => setCameraReady(true)}
            />
            <View style={styles.faceGuide} pointerEvents="none" />
          </>
        )}
      </View>

      <View style={styles.controls}>
        {!photoUri && <TouchableOpacity style={styles.profileButton} disabled={busy || capturing} onPress={() => { setCameraReady(false); setFront(value => !value); }}><Text style={styles.profileButtonText}>Trocar câmara</Text></TouchableOpacity>}
        <Text style={styles.instruction}>{photoUri ? (LIVE_FACE_ENABLED ? "Fotografia validada. Confirme ou refaça." : "Fotografia capturada. Confirme ou refaça.") : "Olhe diretamente para a câmera"}</Text>
        <Text style={styles.feedback}>{feedback}</Text>

        {!photoUri ? (
          <TouchableOpacity
            style={[styles.captureButton, (!cameraReady || capturing || busy || (LIVE_FACE_ENABLED && !person)) && styles.disabled]}
            onPress={capture}
            disabled={!cameraReady || capturing || busy || (LIVE_FACE_ENABLED && !person)}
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
              <Text style={styles.primaryButtonText}>{busy ? "A processar..." : LIVE_FACE_ENABLED ? "Associar fotografia ao funcionário" : "Concluir demonstração"}</Text>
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
