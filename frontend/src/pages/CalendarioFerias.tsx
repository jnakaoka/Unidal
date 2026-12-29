import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

type Funcionario = { id: number; nome: string; empresa: string; ativo: boolean };
type Estado = "pendente" | "aprovada" | "reprovada" | "cancelada";
type Periodo = {
  id: number; usuario_id: number; nome: string; empresa: string; funcionario_ativo: boolean;
  data_inicio: string; data_fim: string; observacao: string | null; estado: Estado;
  motivo_decisao: string | null; criado_por_nome: string | null; decidido_por_nome: string | null;
  pode_editar: boolean; pode_cancelar: boolean;
};
type Formulario = { usuario_id: string; data_inicio: string; data_fim: string; observacao: string };

const estados: Record<Estado, { label: string; cor: string }> = {
  pendente: { label: "Pendente", cor: "bg-amber-100 text-amber-900" },
  aprovada: { label: "Aprovado", cor: "bg-emerald-100 text-emerald-900" },
  reprovada: { label: "Reprovado", cor: "bg-red-100 text-red-900" },
  cancelada: { label: "Cancelado", cor: "bg-gray-100 text-gray-700" },
};
function aberto(p: Periodo) { return p.estado === "pendente" || p.estado === "aprovada"; }
function detalheDia(data: string, periodos: Periodo[]) {
  return [formatarData(data), ...periodos.map(p => `${p.nome} — ${estados[p.estado].label}`)].join("\n");
}

const diasSemana = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const cores = [
  "bg-indigo-100 text-indigo-900", "bg-emerald-100 text-emerald-900",
  "bg-amber-100 text-amber-900", "bg-sky-100 text-sky-900",
  "bg-violet-100 text-violet-900", "bg-rose-100 text-rose-900",
];
const input = "w-full rounded-md border border-gray-300 bg-white px-3 py-2";
const primary = "inline-flex items-center gap-2 rounded-md bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-50";
const secondary = "rounded-md border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50";

function dataIso(ano: number, mes: number, dia: number) {
  return `${String(ano).padStart(4, "0")}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
function nomeMes(ano: number, mes: number) {
  const nome = new Date(ano, mes, 1).toLocaleDateString("pt-PT", { month: "long" });
  return nome[0].toUpperCase() + nome.slice(1);
}
function formatarData(data: string) {
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
}
function quantidadeDias(ano: number, mes: number) {
  return new Date(ano, mes + 1, 0).getDate();
}
function inicioSemana(ano: number, mes: number) {
  return (new Date(ano, mes, 1).getDay() + 6) % 7;
}
function sobrepoe(p: Periodo, inicio: string, fim: string) {
  return p.data_inicio <= fim && p.data_fim >= inicio;
}
function corEmpresa(empresa: string) {
  let hash = 0;
  for (const letra of empresa) hash = (hash * 31 + letra.charCodeAt(0)) >>> 0;
  return cores[hash % cores.length];
}
function detalheErro(e: unknown) {
  const detalhe = axios.isAxiosError(e) ? e.response?.data?.detail : null;
  if (typeof detalhe === "string") return detalhe;
  if (Array.isArray(detalhe) && detalhe.length && typeof detalhe[0]?.msg === "string") {
    return detalhe[0].msg.replace(/^Value error, /, "");
  }
  return "Não foi possível concluir a operação. Tente novamente.";
}
function resumoPeriodo(periodos: Periodo[]) {
  const total = new Set(periodos.map(p => p.usuario_id)).size;
  return `${total} ${total === 1 ? "funcionário" : "funcionários"} · ${periodos.length} ${periodos.length === 1 ? "período" : "períodos"}`;
}

export default function CalendarioFerias() {
  const { user } = useAuth();
  const admin = user?.perfil === "admin";
  const chefe = (user?.funcoes || []).some(f => f.is_active && f.codigo.trim().toUpperCase() === "CHEFE_EQUIPE");
  const gestor = admin || chefe;
  const hoje = new Date();
  const hojeIso = dataIso(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const [ano, setAno] = useState(hoje.getFullYear());
  const [mes, setMes] = useState(hoje.getMonth());
  const [vista, setVista] = useState<"mensal" | "anual">("mensal");
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [empresa, setEmpresa] = useState("");
  const [funcionario, setFuncionario] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState<"todos" | Estado>("todos");
  const [funcionarios, setFuncionarios] = useState<Funcionario[]>([]);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [loading, setLoading] = useState(true);
  const [erroLista, setErroLista] = useState("");
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [revisao, setRevisao] = useState(0);
  const [formulario, setFormulario] = useState<Formulario | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [buscaFuncionario, setBuscaFuncionario] = useState("");
  const [busy, setBusy] = useState(false);
  const [rejeitar, setRejeitar] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");
  const formRef = useRef<HTMLDivElement>(null);
  const detalhesRef = useRef<HTMLElement>(null);
  const formularioAberto = formulario !== null;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErroLista("");
    setPeriodos([]);
    api.get<Periodo[]>("/ferias/", {
      params: { inicio: dataIso(ano, 0, 1), fim: dataIso(ano, 11, 31), incluir_encerradas: true },
      signal: controller.signal,
    }).then(r => {
      if (!controller.signal.aborted) setPeriodos(r.data);
    }).catch(e => {
      if (!controller.signal.aborted) setErroLista(detalheErro(e));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [ano, gestor, revisao]);

  useEffect(() => {
    if (!gestor) return;
    const controller = new AbortController();
    api.get<Funcionario[]>("/ferias/funcionarios", { signal: controller.signal }).then(r => {
      if (!controller.signal.aborted) setFuncionarios(r.data);
    }).catch(e => {
      if (!controller.signal.aborted) setErro("Não foi possível carregar os funcionários: " + detalheErro(e));
    });
    return () => controller.abort();
  }, [gestor]);

  useEffect(() => {
    if (formularioAberto) formRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    // Scroll only when the form opens or switches records, not on every keystroke.
  }, [editId, formularioAberto]);

  useEffect(() => {
    if (diaSelecionado) detalhesRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [diaSelecionado]);

  const empresas = useMemo(() => Array.from(new Set(funcionarios.map(f => f.empresa))).sort((a, b) => a.localeCompare(b, "pt")), [funcionarios]);
  const filtrados = useMemo(() => periodos.filter(p => (!empresa || p.empresa === empresa) && (!funcionario || String(p.usuario_id) === funcionario) && (estadoFiltro === "todos" || p.estado === estadoFiltro)), [periodos, empresa, funcionario, estadoFiltro]);
  const ativos = useMemo(() => filtrados.filter(aberto), [filtrados]);
  const primeiroMes = dataIso(ano, mes, 1);
  const ultimoMes = dataIso(ano, mes, quantidadeDias(ano, mes));
  const mesAtivos = ativos.filter(p => sobrepoe(p, primeiroMes, ultimoMes));
  const lista = filtrados.filter(p => vista === "anual" || (diaSelecionado
    ? sobrepoe(p, diaSelecionado, diaSelecionado)
    : sobrepoe(p, primeiroMes, ultimoMes)));

  function navegar(direcao: number) {
    setDiaSelecionado(null);
    if (vista === "anual") {
      setAno(a => Math.min(9998, Math.max(1900, a + direcao)));
      return;
    }
    const novo = new Date(ano, mes + direcao, 1);
    if (novo.getFullYear() < 1900 || novo.getFullYear() > 9998) return;
    setAno(novo.getFullYear());
    setMes(novo.getMonth());
  }

  function abrirMes(indice: number) {
    setMes(indice);
    setVista("mensal");
    setDiaSelecionado(null);
  }

  function novo() {
    const data = diaSelecionado || (ano === hoje.getFullYear() && mes === hoje.getMonth() ? hojeIso : primeiroMes);
    const selecionado = funcionarios.find(f => String(f.id) === funcionario && f.ativo);
    setFormulario({ usuario_id: selecionado ? String(selecionado.id) : "", data_inicio: data, data_fim: data, observacao: "" });
    setBuscaFuncionario("");
    setEditId(null); setErro(""); setMensagem("");
  }

  function editar(p: Periodo) {
    setEditId(p.id);
    setBuscaFuncionario("");
    setFormulario({ usuario_id: String(p.usuario_id), data_inicio: p.data_inicio, data_fim: p.data_fim, observacao: p.observacao || "" });
    setErro(""); setMensagem("");
  }

  async function guardar() {
    if (!formulario || busy) return;
    if (formulario.data_fim < formulario.data_inicio) {
      setErro("A data de fim não pode ser anterior à data de início.");
      return;
    }
    setBusy(true); setErro(""); setMensagem("");
    try {
      const dados = { data_inicio: formulario.data_inicio, data_fim: formulario.data_fim, observacao: formulario.observacao };
      if (editId === null) await api.post("/ferias/", { ...dados, usuario_id: Number(formulario.usuario_id) });
      else await api.put(`/ferias/${editId}`, dados);
      const [novoAno, novoMes] = formulario.data_inicio.split("-").map(Number);
      setAno(novoAno); setMes(novoMes - 1); setDiaSelecionado(null);
      setFormulario(null); setEditId(null);
      setMensagem(editId === null ? "Pedido registado. Aguardando aprovação do escritório." : "Pedido atualizado.");
      setEstadoFiltro("todos");
      setRevisao(r => r + 1);
    } catch (e) { setErro(detalheErro(e)); }
    finally { setBusy(false); }
  }

  async function cancelar(p: Periodo) {
    if (busy || !window.confirm(`Cancelar o pedido de férias de ${p.nome}, de ${formatarData(p.data_inicio)} a ${formatarData(p.data_fim)}?`)) return;
    setBusy(true); setErro(""); setMensagem("");
    try {
      await api.delete(`/ferias/${p.id}`);
      if (editId === p.id) { setFormulario(null); setEditId(null); }
      setMensagem("Pedido cancelado.");
      setRevisao(r => r + 1);
    } catch (e) { setErro(detalheErro(e)); }
    finally { setBusy(false); }
  }

  async function decidir(p: Periodo, estado: "aprovada" | "reprovada") {
    if (busy) return;
    if (estado === "aprovada" && !window.confirm(`Aprovar as férias de ${p.nome}?`)) return;
    if (estado === "reprovada" && !motivo.trim()) {
      setErro("Informe o motivo da recusa.");
      return;
    }
    setBusy(true); setErro(""); setMensagem("");
    try {
      await api.patch(`/ferias/${p.id}/decisao`, { estado, motivo: estado === "reprovada" ? motivo : "" });
      setMensagem(estado === "aprovada" ? "Pedido aprovado." : "Pedido reprovado.");
      setRejeitar(null); setMotivo("");
      setRevisao(r => r + 1);
    } catch (e) { setErro(detalheErro(e)); }
    finally { setBusy(false); }
  }

  const pesquisa = buscaFuncionario.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const funcionariosForm = funcionarios.filter(f => (f.ativo || String(f.id) === formulario?.usuario_id)
    && (String(f.id) === formulario?.usuario_id || `${f.nome} ${f.empresa}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(pesquisa)));

  const pendentesAno = periodos.filter(p => p.estado === "pendente").length;
  return <div className="mx-auto max-w-7xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-gray-800 sm:text-3xl">Calendário de férias</h1>
        <p className="mt-1 text-sm text-gray-600">{gestor ? "Planeamento e acompanhamento dos pedidos de férias." : "Consulta dos seus pedidos de férias e respetivas decisões."}</p>
      </div>
      {chefe && <button className={primary} onClick={novo} disabled={busy || funcionarios.every(f => !f.ativo)}><Plus size={18}/> Registar pedido</button>}
    </div>

    {mensagem && <p role="status" className="rounded-md bg-emerald-50 p-3 text-emerald-900">{mensagem}</p>}
    {erro && <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800">{erro}</p>}

    {chefe && formulario && <div ref={formRef} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void guardar(); }}>
        <h2 className="text-lg font-semibold">{editId === null ? "Registar pedido de férias" : "Editar pedido pendente"}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            {editId === null && <label className="mb-2 block text-sm">Pesquisar funcionário
              <input className={input} placeholder="Nome ou empresa" value={buscaFuncionario} onChange={e => setBuscaFuncionario(e.target.value)}/>
            </label>}
            <label className="block text-sm">Funcionário
              <select aria-label="Funcionário do pedido" className={input} value={formulario.usuario_id} required disabled={editId !== null || busy}
                onChange={e => setFormulario(f => f ? { ...f, usuario_id: e.target.value } : f)}>
                <option value="">Selecione</option>
                {funcionariosForm.map(f => <option key={f.id} value={f.id}>{f.nome} — {f.empresa}{!f.ativo ? " (inativo)" : ""}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm">Data de início
            <input className={input} type="date" required value={formulario.data_inicio} onChange={e => setFormulario(f => f ? { ...f, data_inicio: e.target.value } : f)}/>
          </label>
          <label className="block text-sm">Data de fim (inclusive)
            <input className={input} type="date" required min={formulario.data_inicio} value={formulario.data_fim} onChange={e => setFormulario(f => f ? { ...f, data_fim: e.target.value } : f)}/>
          </label>
        </div>
        <label className="block text-sm">Observação (opcional)
          <textarea className={input} rows={2} maxLength={1000} value={formulario.observacao} onChange={e => setFormulario(f => f ? { ...f, observacao: e.target.value } : f)}/>
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy}>{busy ? "A guardar…" : "Guardar pedido"}</button>
          <button className={secondary} type="button" disabled={busy} onClick={() => { setFormulario(null); setEditId(null); setErro(""); }}>Cancelar edição</button>
        </div>
      </form>
    </div>}

    {admin && pendentesAno > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
      <strong>{pendentesAno} {pendentesAno === 1 ? "pedido pendente" : "pedidos pendentes"} em {ano}</strong>
      <button className={secondary} onClick={() => { setEstadoFiltro("pendente"); setEmpresa(""); setFuncionario(""); setVista("anual"); setDiaSelecionado(null); }}>Ver pedidos para decisão</button>
    </div>}
    <div className="grid items-end gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:grid-cols-3">
      {gestor && <>
      <label className="block text-sm font-medium">Empresa
        <select aria-label="Filtrar empresa" className={input} value={empresa} onChange={e => { setEmpresa(e.target.value); setFuncionario(""); setDiaSelecionado(null); }}>
          <option value="">Todas as empresas</option>{empresas.map(e => <option key={e}>{e}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Funcionário
        <select aria-label="Filtrar funcionário" className={input} value={funcionario} onChange={e => { setFuncionario(e.target.value); setDiaSelecionado(null); }}>
          <option value="">Todos os funcionários</option>
          {funcionarios.filter(f => !empresa || f.empresa === empresa).map(f => <option key={f.id} value={f.id}>{f.nome}{!f.ativo ? " (inativo)" : ""}</option>)}
        </select>
      </label>
      </>}
      <label className="block text-sm font-medium">Estado do pedido
        <select aria-label="Estado do pedido" className={input} value={estadoFiltro} onChange={e => { setEstadoFiltro(e.target.value as "todos" | Estado); setDiaSelecionado(null); }}>
          <option value="todos">Todos os estados</option>
          {Object.entries(estados).map(([v, e]) => <option key={v} value={v}>{e.label}</option>)}
        </select>
      </label>
    </div>

    <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-3 shadow-sm sm:p-5" aria-label="Calendário">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button aria-label={vista === "mensal" ? "Mês anterior" : "Ano anterior"} className={secondary} onClick={() => navegar(-1)}><ChevronLeft size={18}/></button>
          <h2 className="min-w-[7rem] text-center text-base font-semibold sm:min-w-[9rem] sm:text-lg">{vista === "mensal" ? `${nomeMes(ano, mes)} ${ano}` : ano}</h2>
          <button aria-label={vista === "mensal" ? "Próximo mês" : "Próximo ano"} className={secondary} onClick={() => navegar(1)}><ChevronRight size={18}/></button>
          <button className={secondary} onClick={() => { setAno(hoje.getFullYear()); setMes(hoje.getMonth()); setDiaSelecionado(null); }}>Hoje</button>
        </div>
        <div className="flex gap-1 rounded-md bg-gray-100 p-1" aria-label="Vista do calendário">
          {(["mensal", "anual"] as const).map(v => <button key={v} type="button" aria-pressed={vista === v} className={`rounded px-3 py-1.5 text-sm ${vista === v ? "bg-white font-semibold shadow-sm" : "text-gray-600"}`}
            onClick={() => { setVista(v); setDiaSelecionado(null); }}>{v === "mensal" ? "Mensal" : "Anual"}</button>)}
        </div>
      </div>
      {erroLista && <div role="alert" className="flex flex-wrap items-center gap-2 rounded bg-red-50 p-3 text-red-800">{erroLista}<button className={secondary} onClick={() => setRevisao(r => r + 1)}>Tentar novamente</button></div>}
      {loading && <p role="status" className="text-sm text-gray-600">A carregar calendário…</p>}

      <div className="flex flex-wrap gap-3 text-xs">
        <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-emerald-200"/> Aprovado</span>
        <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-amber-200"/> Pendente</span>
        <span className="text-gray-500">Reprovados e cancelados aparecem apenas na lista.</span>
      </div>
      {vista === "mensal" ? <>
        <p className="text-sm text-gray-600">{gestor ? resumoPeriodo(mesAtivos) : `${mesAtivos.length} ${mesAtivos.length === 1 ? "período ativo" : "períodos ativos"}`}</p>
        <div className="grid grid-cols-7 overflow-hidden rounded-md border border-gray-200 text-center">
          {diasSemana.map(s => <div key={s} className="bg-gray-50 py-2 text-xs font-medium text-gray-600 sm:text-sm">{s}</div>)}
          {Array.from({ length: inicioSemana(ano, mes) }, (_, i) => <div key={`vazio-${i}`} className="min-h-16 border-r border-t border-gray-100 bg-gray-50 sm:min-h-24"/>)}
          {Array.from({ length: quantidadeDias(ano, mes) }, (_, i) => {
            const dia = i + 1;
            const data = dataIso(ano, mes, dia);
            const marcados = mesAtivos.filter(p => sobrepoe(p, data, data));
            const selecionado = data === diaSelecionado;
            const diaAtual = data === hojeIso;
            return <button key={data} type="button" onClick={() => setDiaSelecionado(selecionado ? null : data)}
              title={detalheDia(data, marcados)} aria-label={detalheDia(data, marcados)} aria-pressed={selecionado}
              className={`min-h-16 min-w-0 overflow-hidden border-r border-t border-gray-200 p-1 text-left align-top hover:bg-indigo-50 sm:min-h-24 sm:p-2 ${selecionado ? "bg-indigo-50 ring-2 ring-inset ring-indigo-500" : "bg-white"}`}>
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-sm ${diaAtual ? "bg-indigo-700 font-semibold text-white" : "text-gray-800"}`}>{dia}</span>
              {!!marcados.length && <>
                <span className="mt-1 flex flex-wrap gap-0.5 md:hidden">{(["aprovada", "pendente"] as const).map(estado => {
                  const n = marcados.filter(p => p.estado === estado).length;
                  return n > 0 && <span key={estado} className={`rounded px-1 py-0.5 text-xs font-semibold ${estados[estado].cor}`}>{n}</span>;
                })}</span>
                <span className="mt-1 hidden space-y-1 md:block">
                  {marcados.slice(0, 2).map(p => <span key={p.id} className={`block truncate rounded px-1 py-0.5 text-xs ${estados[p.estado].cor}`}>{gestor ? p.nome : estados[p.estado].label}</span>)}
                  {marcados.length > 2 && <span className="block text-xs text-gray-600">+{marcados.length - 2}</span>}
                </span>
              </>}
            </button>;
          })}
          {Array.from({ length: (7 - (inicioSemana(ano, mes) + quantidadeDias(ano, mes)) % 7) % 7 }, (_, i) =>
            <div key={`fim-${i}`} className="min-h-16 border-r border-t border-gray-100 bg-gray-50 sm:min-h-24"/>)}
        </div>
        <p className="text-xs text-gray-500">Passe o rato sobre um dia ou selecione-o para ver todos os funcionários e os estados dos pedidos. O calendário inclui sábados, domingos e feriados; não calcula o saldo de férias.</p>
      </> : <>
        <p className="text-sm text-gray-600">{gestor ? resumoPeriodo(ativos) : `${ativos.length} ${ativos.length === 1 ? "período ativo" : "períodos ativos"}`}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 12 }, (_, indice) => {
            const pMes = ativos.filter(p => sobrepoe(p, dataIso(ano, indice, 1), dataIso(ano, indice, quantidadeDias(ano, indice))));
            return <div key={indice} className="rounded-lg border border-gray-200 p-3 text-left">
              <button type="button" onClick={() => abrirMes(indice)} className="flex w-full items-center justify-between gap-1 rounded px-1 hover:bg-indigo-50">
                <span className="font-semibold">{nomeMes(ano, indice)}</span>
                <span className="flex items-center gap-1 rounded bg-indigo-100 px-2 py-0.5 text-xs text-indigo-900">{pMes.length}<ChevronRight size={14}/></span>
              </button>
              <div className="mt-2 grid grid-cols-7 gap-0.5 text-center text-xs">
                {diasSemana.map(s => <span key={s} className="text-gray-500">{s[0]}</span>)}
                {Array.from({ length: inicioSemana(ano, indice) }, (_, i) => <span key={`v-${i}`}/>)}
                {Array.from({ length: quantidadeDias(ano, indice) }, (_, i) => {
                  const data = dataIso(ano, indice, i + 1);
                  const marcados = pMes.filter(p => sobrepoe(p, data, data));
                  const apr = marcados.some(p => p.estado === "aprovada");
                  const pend = marcados.some(p => p.estado === "pendente");
                  const coresDia = apr && pend ? "bg-gradient-to-r from-emerald-100 to-amber-100 font-semibold" : apr ? "bg-emerald-100 font-semibold" : pend ? "bg-amber-100 font-semibold" : "text-gray-600";
                  return <button type="button" key={data} title={detalheDia(data, marcados)} aria-label={detalheDia(data, marcados)} onClick={() => { abrirMes(indice); setDiaSelecionado(data); }} className={`rounded py-1 hover:ring-1 hover:ring-indigo-600 ${coresDia}`}>{i + 1}</button>;
                })}
              </div>
            </div>;
          })}
        </div>
        <p className="text-xs text-gray-500">Selecione o mês para abrir o calendário mensal ou um dia para consultar as férias desse dia.</p>
      </>}
    </section>

    <section ref={detalhesRef} className="scroll-mt-20 space-y-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarDays size={20}/> {vista === "anual" ? `Períodos de ${ano}` : diaSelecionado ? `Férias em ${formatarData(diaSelecionado)}` : `Férias em ${nomeMes(ano, mes)}`}</h2>
        {diaSelecionado && <button className={secondary} onClick={() => setDiaSelecionado(null)}>Ver mês completo</button>}
      </div>
      {!loading && !erroLista && !lista.length && <p className="text-sm text-gray-600">Não existem períodos de férias para esta seleção.</p>}
      {!erroLista && !loading && <div className="divide-y divide-gray-100">
        {lista.map(p => <article key={p.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            {gestor && <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{p.nome}</h3>
              <span className={`rounded px-2 py-0.5 text-xs ${corEmpresa(p.empresa)}`}>{p.empresa}</span>
              {!p.funcionario_ativo && <span className="text-xs text-gray-500">(Inativo)</span>}
            </div>}
            <p className="mt-1 font-medium text-gray-700">{formatarData(p.data_inicio)} — {formatarData(p.data_fim)}</p>
            {p.observacao && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-600">{p.observacao}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className={`rounded px-2 py-0.5 text-xs font-semibold ${estados[p.estado].cor}`}>{estados[p.estado].label}</span>
              {p.criado_por_nome && <span className="text-xs text-gray-600">Registado por {p.criado_por_nome}</span>}
              {p.decidido_por_nome && <span className="text-xs text-gray-600">Decidido por {p.decidido_por_nome}</span>}
            </div>
            {p.motivo_decisao && <p className="mt-1 break-words text-sm text-gray-700">Motivo: {p.motivo_decisao}</p>}
            {admin && rejeitar === p.id && <form className="mt-3 space-y-2 rounded border border-red-200 bg-red-50 p-3" onSubmit={e => { e.preventDefault(); void decidir(p, "reprovada"); }}>
              <label className="block text-sm font-medium">Motivo da recusa<textarea required maxLength={1000} rows={2} className={input} value={motivo} onChange={e => setMotivo(e.target.value)}/></label>
              <div className="flex flex-wrap gap-2"><button className="rounded bg-red-700 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={busy}>Confirmar reprovação</button><button type="button" className={secondary} disabled={busy} onClick={() => { setRejeitar(null); setMotivo(""); }}>Voltar</button></div>
            </form>}
          </div>
          <div className="flex flex-wrap gap-2">
            {admin && p.estado === "pendente" && <>
              <button type="button" className="rounded bg-emerald-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={busy} onClick={() => void decidir(p, "aprovada")}>Aprovar</button>
              <button type="button" className={`${secondary} text-red-700`} disabled={busy} onClick={() => { setRejeitar(p.id); setMotivo(""); }}>Reprovar</button>
            </>}
            {p.pode_editar && <button type="button" className={secondary} disabled={busy} onClick={() => editar(p)}>Editar</button>}
            {p.pode_cancelar && <button type="button" className={`${secondary} text-red-700`} disabled={busy} onClick={() => void cancelar(p)}>Cancelar pedido</button>}
          </div>
        </article>)}
      </div>}
    </section>
  </div>;
}
