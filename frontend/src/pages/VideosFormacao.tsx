import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { ExternalLink, Film, PlayCircle } from "lucide-react";
import api from "../services/api";

type Categoria = { id: number; nome: string };
type Video = {
  id: number;
  titulo: string;
  descricao: string;
  categoria_id: number;
  ativo: boolean;
  origem: "link" | "ficheiro";
  url_externa: string | null;
  tamanho: number | null;
  criado_em: string;
};

const input = "w-full rounded border p-2";
const primary = "inline-flex items-center gap-2 rounded bg-red-700 px-3 py-2 text-white disabled:opacity-50";
const secondary = "rounded border px-3 py-2 disabled:opacity-50";
const inicial = { titulo: "", descricao: "", categoria_id: "", ativo: true, url_externa: "" };

function detalheErro(e: unknown) {
  const detalhe = axios.isAxiosError(e) ? e.response?.data?.detail : null;
  return typeof detalhe === "string" ? detalhe : "Não foi possível concluir a operação.";
}

function Leitor({ video, fechar }: { video: Video; fechar: () => void }) {
  const [url, setUrl] = useState("");
  const [erro, setErro] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    api.get<Blob>(`/videos-formacao/${video.id}/ficheiro`, {
      responseType: "blob", signal: controller.signal,
    }).then(r => {
      if (!controller.signal.aborted) {
        objectUrl = URL.createObjectURL(r.data);
        setUrl(objectUrl);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setErro("Não foi possível carregar o vídeo. Verifique a ligação e as permissões de acesso.");
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [video.id]);

  return <section className="space-y-3 rounded bg-white p-4 shadow" aria-label="Leitor de vídeo">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-semibold">{video.titulo}</h2>
      <button type="button" className={secondary} onClick={fechar}>Fechar leitor</button>
    </div>
    {!url && !erro && <p role="status">A carregar vídeo… Aguarde antes de iniciar a reprodução.</p>}
    {url && <video className="w-full max-h-[60vh] rounded bg-black" src={url} controls playsInline onError={() => setErro("O navegador não conseguiu reproduzir este vídeo. Experimente outro navegador ou solicite um ficheiro MP4 compatível.")}/>}
    {erro && <p role="alert" className="text-red-700">{erro}</p>}
  </section>;
}

export default function VideosFormacao({ admin, categorias }: { admin: boolean; categorias: Categoria[] }) {
  const [videos, setVideos] = useState<Video[]>([]);
  const [filtro, setFiltro] = useState("");
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [limite, setLimite] = useState(50);
  const [formAberto, setFormAberto] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [formulario, setFormulario] = useState(inicial);
  const [origem, setOrigem] = useState<"link" | "ficheiro">("link");
  const [ficheiro, setFicheiro] = useState<File | null>(null);
  const [playerId, setPlayerId] = useState<number | null>(null);
  const leitorRef = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    const r = await api.get<Video[]>("/videos-formacao/");
    setVideos(r.data);
  }, []);

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    api.get<Video[]>("/videos-formacao/").then(r => {
      if (!cancelado) setVideos(r.data);
    }).catch(e => {
      if (!cancelado) setErro(detalheErro(e));
    }).finally(() => {
      if (!cancelado) setLoading(false);
    });
    if (admin) api.get<{ max_mb: number }>("/videos-formacao/config")
      .then(r => { if (!cancelado) setLimite(r.data.max_mb); })
      .catch(() => { /* O limite padrão também é validado no servidor. */ });
    return () => { cancelado = true; };
  }, [admin]);

  function fecharForm() {
    setFormAberto(false);
    setEditId(null);
    setFormulario(inicial);
    setOrigem("link");
    setFicheiro(null);
  }

  function editar(video: Video) {
    setFormAberto(true);
    setEditId(video.id);
    setOrigem(video.origem);
    setFormulario({
      titulo: video.titulo, descricao: video.descricao, categoria_id: String(video.categoria_id),
      ativo: video.ativo, url_externa: video.url_externa || "",
    });
    setFicheiro(null);
  }

  async function guardar() {
    setBusy(true); setErro("");
    try {
      if (editId !== null) {
        await api.put(`/videos-formacao/${editId}`, {
          ...formulario, categoria_id: Number(formulario.categoria_id),
          url_externa: origem === "link" ? formulario.url_externa : null,
        });
      } else {
        const dados = new FormData();
        dados.append("titulo", formulario.titulo);
        dados.append("descricao", formulario.descricao);
        dados.append("categoria_id", formulario.categoria_id);
        dados.append("origem", origem);
        if (origem === "link") dados.append("url_externa", formulario.url_externa);
        else if (ficheiro) {
          if (ficheiro.size > limite * 1024 * 1024) throw new Error("limite");
          dados.append("ficheiro", ficheiro);
        } else throw new Error("ficheiro");
        await api.post("/videos-formacao/", dados, { headers: { "Content-Type": "multipart/form-data" } });
      }
      fecharForm();
      await carregar();
    } catch (e) {
      setErro(e instanceof Error && e.message === "limite" ? `O limite por vídeo é ${limite} MB.` : e instanceof Error && e.message === "ficheiro" ? "Selecione um ficheiro." : detalheErro(e));
    } finally { setBusy(false); }
  }

  async function mudarEstado(video: Video) {
    setBusy(true); setErro("");
    try {
      await api.put(`/videos-formacao/${video.id}`, {
        titulo: video.titulo, descricao: video.descricao, categoria_id: video.categoria_id,
        ativo: !video.ativo, url_externa: video.url_externa,
      });
      if (playerId === video.id && video.ativo) setPlayerId(null);
      await carregar();
    } catch (e) { setErro(detalheErro(e)); }
    finally { setBusy(false); }
  }

  const nomes = new Map(categorias.map(c => [c.id, c.nome]));
  const normalizar = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtrados = videos.filter(v => nomes.has(v.categoria_id)
    && (!filtro || String(v.categoria_id) === filtro)
    && normalizar(`${v.titulo} ${v.descricao} ${nomes.get(v.categoria_id) || ""}`).includes(normalizar(busca.trim())));
  const emReproducao = videos.find(v => v.id === playerId && nomes.has(v.categoria_id));

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Vídeos educativos</h2>
      {admin && !formAberto && <button type="button" className={primary} onClick={() => setFormAberto(true)} disabled={!categorias.length}>Publicar vídeo</button>}
    </div>
    {erro && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{erro}</p>}
    {admin && !categorias.length && <p className="rounded bg-white p-3 text-sm text-gray-600">Crie primeiro uma categoria e selecione os funcionários que podem aceder.</p>}
    {admin && formAberto && <form className="space-y-3 rounded bg-white p-4 shadow" onSubmit={e => { e.preventDefault(); void guardar(); }}>
      <h3 className="font-semibold">{editId === null ? "Novo vídeo" : "Editar vídeo"}</h3>
      <label className="block">Título<input className={input} value={formulario.titulo} onChange={e => setFormulario({ ...formulario, titulo: e.target.value })} required maxLength={200}/></label>
      <label className="block">Categoria<select className={input} value={formulario.categoria_id} onChange={e => setFormulario({ ...formulario, categoria_id: e.target.value })} required><option value="" disabled>Selecione</option>{categorias.map(c => <option value={c.id} key={c.id}>{c.nome}</option>)}</select></label>
      <label className="block">Descrição<textarea className={input} value={formulario.descricao} onChange={e => setFormulario({ ...formulario, descricao: e.target.value })} maxLength={10000}/></label>
      {editId === null && <label className="block">Origem<select className={input} value={origem} onChange={e => { setOrigem(e.target.value as "link" | "ficheiro"); setFicheiro(null); }}><option value="link">Link externo (YouTube, Vimeo, etc.)</option><option value="ficheiro">Carregar ficheiro</option></select></label>}
      {origem === "link" && <label className="block">Link HTTPS<input className={input} type="url" required maxLength={2048} placeholder="https://…" value={formulario.url_externa} onChange={e => setFormulario({ ...formulario, url_externa: e.target.value })}/><span className="block text-sm text-gray-600">O vídeo abre no site de origem. Use apenas links que podem ser partilhados com os destinatários.</span></label>}
      {origem === "ficheiro" && editId === null && <label className="block">Ficheiro MP4 ou WebM (até {limite} MB)<input className={input} type="file" accept=".mp4,.webm,video/mp4,video/webm" required onChange={e => setFicheiro(e.target.files?.[0] || null)}/><span className="block text-sm text-gray-600">Para vídeos maiores, prefira um link externo.</span></label>}
      {editId !== null && <label className="flex items-center gap-2"><input type="checkbox" checked={formulario.ativo} onChange={e => setFormulario({ ...formulario, ativo: e.target.checked })}/> Disponível para funcionários autorizados</label>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy}>{busy ? "A guardar…" : editId === null ? "Publicar" : "Guardar alterações"}</button>
        <button type="button" className={secondary} onClick={fecharForm} disabled={busy}>Cancelar</button>
      </div>
    </form>}
    <div ref={leitorRef}>{emReproducao && <Leitor key={emReproducao.id} video={emReproducao} fechar={() => setPlayerId(null)}/>}</div>
    <div className="flex flex-wrap gap-3">
      <input aria-label="Pesquisar vídeos" placeholder="Pesquisar vídeos" className="rounded border p-2" value={busca} onChange={e => setBusca(e.target.value)}/>
      <select aria-label="Filtrar categoria" className="rounded border p-2" value={filtro} onChange={e => setFiltro(e.target.value)}><option value="">Todas as categorias</option>{categorias.map(c => <option value={c.id} key={c.id}>{c.nome}</option>)}</select>
    </div>
    {loading && <p role="status">A carregar vídeos…</p>}
    {!loading && !filtrados.length && <p className="rounded bg-white p-4 text-gray-600">{videos.length ? "Nenhum vídeo encontrado para os filtros atuais." : "Ainda não existem vídeos disponíveis."}</p>}
    <div className="grid gap-3 md:grid-cols-2">
      {filtrados.map(video => <article key={video.id} className="flex flex-col gap-3 rounded bg-white p-4 shadow">
        <div className="flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-red-50 text-red-700"><Film size={24}/></div>
          <div className="min-w-0">
            <h3 className="break-words font-semibold">{video.titulo}</h3>
            <p className="text-sm text-gray-600">{nomes.get(video.categoria_id)} · {video.origem === "link" ? "Link externo" : "Vídeo"}</p>
            {admin && !video.ativo && <p className="text-sm font-medium text-red-700">Desativado</p>}
          </div>
        </div>
        {video.descricao && <p className="whitespace-pre-wrap break-words text-sm text-gray-700">{video.descricao}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2">
          {video.origem === "link" && video.url_externa ? <a className={primary} href={video.url_externa} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/> Ver vídeo</a> : <button className={primary} onClick={() => { setPlayerId(video.id); leitorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><PlayCircle size={18}/> Ver vídeo</button>}
          {admin && <><button className={secondary} disabled={busy} onClick={() => editar(video)}>Editar</button><button className={secondary} disabled={busy || editId === video.id} onClick={() => void mudarEstado(video)}>{video.ativo ? "Desativar" : "Ativar"}</button></>}
        </div>
      </article>)}
    </div>
  </section>;
}
