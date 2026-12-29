import React, { useEffect, useState } from "react";
import { ActivityIndicator, Linking, View } from "react-native";
import { VideoView, useVideoPlayer } from "expo-video";
import { AppText as Text } from "../components/AppTypography";
import { Button, styles } from "../native/Fields";
import { api, getAccessToken } from "../services/api";
import { message } from "../native/data";
function Player({
  source,
}: {
  source: { uri: string; headers: Record<string, string> };
}) {
  const player = useVideoPlayer(source);
  const [error, setError] = useState("");
  useEffect(() => {
    const sub = player.addListener("statusChange", (e) => {
      if (e.status === "error")
        setError(
          "Não foi possível reproduzir o vídeo. Volte à lista e tente novamente.",
        );
    });
    return () => sub.remove();
  }, [player]);
  return (
    <>
      {!!error && <Text style={styles.error}>{error}</Text>}
      <VideoView
        player={player}
        style={{ width: "100%", height: 300 }}
        nativeControls
        allowsFullscreen
      />
    </>
  );
}
export default function TrainingVideoScreen({ route }: any) {
  const video = route.params?.video;
  const [source, setSource] = useState<{
    uri: string;
    headers: Record<string, string>;
  } | null>(null);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState<any>(null);
  useEffect(() => {
    let mounted = true;
    (async () => {
      // Recheck authorisation and refresh an expired session before native streaming.
      const available = (await api.get("/videos-formacao/")).data;
      const current = available.find((v: any) => v.id === video?.id);
      if (!current) throw Error("Vídeo indisponível para este utilizador.");
      if (mounted) setVerified(current);
      if (current.url_externa) return;
      const token = await getAccessToken();
      if (!token) throw Error("Inicie sessão novamente.");
      const base = api.defaults.baseURL?.replace(/\/$/, "");
      if (!base) throw Error("API não configurada.");
      if (mounted)
        setSource({
          uri: `${base}/videos-formacao/${video.id}/ficheiro`,
          headers: { Authorization: `Bearer ${token}` },
        });
    })().catch((e) => {
      if (mounted) setError(message(e));
    });
    return () => {
      mounted = false;
    };
  }, [video?.id]);
  const external = verified?.url_externa;
  return (
    <View style={[styles.page, styles.content]}>
      <Text style={styles.title}>{video?.titulo}</Text>
      <Text>{video?.descricao}</Text>
      {!!error ? (
        <Text style={styles.error}>{error}</Text>
      ) : external ? (
        <Button
          title="Abrir vídeo"
          onPress={() => {
            if (!/^https:\/\//i.test(external)) {
              setError("Link inválido.");
              return;
            }
            Linking.openURL(external).catch((e) => setError(message(e)));
          }}
        />
      ) : source ? (
        <Player source={source} />
      ) : (
        <ActivityIndicator />
      )}
    </View>
  );
}
