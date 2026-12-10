import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightCircle,
  Check,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ClienteRegistro,
  CotacaoOpcaoRegistro,
  CotacaoRegistro,
  FornecedorRegistro,
  ProdutoPacoteRegistro,
  SalvarCotacaoPayload,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import type { QuotePrefillFromLead } from './crm-module';
import { PersonPicker } from './person-picker';

interface QuotesModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
  initialPrefill?: QuotePrefillFromLead | null;
  onPrefillConsumed?: () => void;
  onConvertedToSale?: () => void;
}

function createEmptyOption(index: number): CotacaoOpcaoRegistro {
  return {
    titulo_opcao: `Opção ${index + 1}`,
    id_produto: '',
    id_fornecedor: '',
    hospedagem_nome: '',
    regime_hospedagem: 'SOMENTE_CAFE',
    transporte_descricao: '',
    custo_fornecedor: 0,
    taxa_adicional: 0,
    valor_venda_total: 0,
    observacoes: '',
  };
}

export function QuotesModule({
  user,
  onBackToDashboard,
  initialPrefill,
  onPrefillConsumed,
  onConvertedToSale,
}: QuotesModuleProps) {
  const canWrite = hasPermission(user, 'cotacoes:escrever');
  const canConvert = hasPermission(user, 'cotacoes:escrever') && hasPermission(user, 'vendas:escrever');
  const canViewFin = hasPermission(user, 'financeiro:ler');

  const [cotacoes, setCotacoes] = useState<CotacaoRegistro[]>([]);
  const [clientes, setClientes] = useState<ClienteRegistro[]>([]);
  const [produtos, setProdutos] = useState<ProdutoPacoteRegistro[]>([]);
  const [fornecedores, setFornecedores] = useState<FornecedorRegistro[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal Criar / Editar Cotação
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<SalvarCotacaoPayload>({
    id_cliente: '',
    titulo: '',
    destino: '',
    data_ida: '',
    data_volta: '',
    qtd_passageiros: 2,
    observacoes_comerciais: '',
    validade_ate: '',
    status: 'ENVIADA',
    opcoes: [createEmptyOption(0)],
  });
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  // Modal Converter em Venda
  const [convertTarget, setConvertTarget] = useState<CotacaoRegistro | null>(null);
  const [convertOpcaoId, setConvertOpcaoId] = useState('');
  const [convertIdempKey, setConvertIdempKey] = useState('');
  const [convertLocalizador, setConvertLocalizador] = useState('');
  const [convertDesconto, setConvertDesconto] = useState(0);
  const [convertForma, setConvertForma] = useState('PIX');
  const [convertPaxIds, setConvertPaxIds] = useState<string[]>([]);
  const [addPaxPickerId, setAddPaxPickerId] = useState('');
  const [converting, setConverting] = useState(false);
  const [convertErr, setConvertErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cotRows, cliRows, prodRows, fornRows] = await Promise.all([
        odysseyClient.listarCotacoes(),
        hasPermission(user, 'clientes:ler')
          ? odysseyClient.listarClientesDetalhado()
          : Promise.resolve([]),
        hasPermission(user, 'produtos:ler')
          ? odysseyClient.listarProdutos()
          : Promise.resolve([]),
        hasPermission(user, 'cadastros:ler')
          ? odysseyClient.listarFornecedores()
          : Promise.resolve([]),
      ]);
      setCotacoes(Array.isArray(cotRows) ? cotRows : []);
      setClientes(Array.isArray(cliRows) ? cliRows : []);
      setProdutos(Array.isArray(prodRows) ? prodRows : []);
      setFornecedores(Array.isArray(fornRows) ? fornRows : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar cotações.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (initialPrefill && canWrite) {
      setForm({
        id_cliente: initialPrefill.id_cliente,
        id_lead: initialPrefill.id_lead,
        titulo: initialPrefill.titulo,
        destino: initialPrefill.destino,
        data_ida: initialPrefill.data_ida || '',
        data_volta: '',
        qtd_passageiros: initialPrefill.qtd_passageiros || 2,
        observacoes_comerciais: '',
        validade_ate: '',
        status: 'ENVIADA',
        opcoes: [createEmptyOption(0)],
      });
      setFormErr(null);
      setModalOpen(true);
      onPrefillConsumed?.();
    }
  }, [initialPrefill, canWrite, onPrefillConsumed]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return cotacoes;
    return cotacoes.filter((c) =>
      `${c.codigo_cotacao} ${c.titulo} ${c.destino} ${c.cliente_nome || ''} ${c.status}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [cotacoes, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!form.id_cliente) {
      setFormErr('Selecione o cliente no cadastro central.');
      return;
    }
    if (!form.titulo.trim() || !form.destino.trim()) {
      setFormErr('Informe título e destino da cotação.');
      return;
    }
    setSaving(true);
    try {
      await odysseyClient.salvarCotacao(form);
      setModalOpen(false);
      setFeedback(form.id ? 'Cotação atualizada.' : 'Cotação salva com sucesso.');
      await loadData();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Erro ao salvar cotação.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyProposal = async (c: CotacaoRegistro) => {
    const opsText = c.opcoes
      .map(
        (op, i) =>
          `\n*${i + 1}. ${op.titulo_opcao}*\n` +
          (op.hospedagem_nome ? `🏨 Hospedagem: ${op.hospedagem_nome}\n` : '') +
          (op.transporte_descricao ? `✈️ Transporte: ${op.transporte_descricao}\n` : '') +
          `💰 Investimento total: *${moneyExact(op.valor_venda_total)}*`
      )
      .join('\n');

    const text =
      `📋 *Cotação ${c.codigo_cotacao} — ${c.titulo}*\n` +
      `👤 Cliente: ${c.cliente_nome || 'Cliente'}\n` +
      `📍 Destino: ${c.destino} (${c.qtd_passageiros} pax)\n` +
      (c.data_ida ? `🗓️ Período: ${c.data_ida}${c.data_volta ? ` a ${c.data_volta}` : ''}\n` : '') +
      opsText +
      (c.validade_ate ? `\n\n⏳ Validade da proposta: ${c.validade_ate}` : '') +
      (c.observacoes_comerciais ? `\n📝 ${c.observacoes_comerciais}` : '');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(c.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setFeedback('Não foi possível copiar automaticamente. Verifique as permissões do navegador.');
    }
  };

  const handleConfirmConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget || !convertOpcaoId) return;
    setConvertErr(null);
    setConverting(true);
    try {
      const paxFinal =
        convertPaxIds.length > 0 ? convertPaxIds : [convertTarget.id_cliente];
      const chaveIdemp =
        convertIdempKey ||
        convertTarget.chave_idempotencia_conversao ||
        `COT-CONV-${convertTarget.id}-${convertOpcaoId}`;
      const res = await odysseyClient.converterCotacaoEmVenda({
        id_cotacao: convertTarget.id,
        id_opcao: convertOpcaoId,
        chave_idempotencia: chaveIdemp,
        localizador_fornecedor: convertLocalizador.trim() || undefined,
        desconto_valor: convertDesconto || 0,
        forma_recebimento_padrao: convertForma,
        passageiros_ids: paxFinal,
      });
      const cotCodigo = convertTarget.codigo_cotacao;
      setConvertTarget(null);
      setConvertIdempKey('');
      setFeedback(
        `Cotação ${cotCodigo} convertida na venda ${res.codigo_venda}! Títulos financeiros gerados automaticamente.`
      );
      await loadData();
      onConvertedToSale?.();
    } catch (err) {
      setConvertErr(err instanceof Error ? err.message : 'Erro ao converter cotação.');
    } finally {
      setConverting(false);
    }
  };

  const updateOptionField = <K extends keyof CotacaoOpcaoRegistro>(
    index: number,
    field: K,
    value: CotacaoOpcaoRegistro[K]
  ) => {
    setForm((prev) => {
      const list = [...(prev.opcoes || [])];
      list[index] = { ...list[index], [field]: value };
      return { ...prev, opcoes: list };
    });
  };

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">PROPOSTAS COMERCIAIS</div>
          <h1>Cotações e Orçamentos</h1>
          <p>
            Monte propostas com múltiplas opções, compare custo e margem em tempo
            real e converta a opção aprovada em venda com 1 clique.
          </p>
        </div>

        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft size={15} />
            Voltar
          </Button>
          <Button variant="outline" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Atualizar
          </Button>
          {canWrite && (
            <Button
              onClick={() => {
                setForm({
                  id_cliente: '',
                  titulo: '',
                  destino: '',
                  data_ida: '',
                  data_volta: '',
                  qtd_passageiros: 2,
                  observacoes_comerciais: '',
                  validade_ate: '',
                  status: 'ENVIADA',
                  opcoes: [createEmptyOption(0)],
                });
                setFormErr(null);
                setModalOpen(true);
              }}
            >
              <Plus size={15} />
              Nova cotação
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)}>Fechar</button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={15} />
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <div className="relative w-full sm:w-80">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="w-full rounded-xl border border-white/10 bg-slate-900/70 pl-9 pr-3 py-2 text-xs text-slate-100"
            placeholder="Buscar código, cliente ou destino..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <section className="content-band">
        {loading ? (
          <div className="py-12 flex justify-center gap-2 text-xs text-slate-400">
            <Loader2 size={15} className="animate-spin" />
            Carregando cotações...
          </div>
        ) : filtered.length > 0 ? (
          <div className="space-y-3">
            {filtered.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-slate-400">
                      {c.codigo_cotacao} · Status: <strong className="text-sky-300">{c.status}</strong>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100 mt-0.5">{c.titulo}</h3>
                    <div className="text-xs text-slate-300 mt-0.5">
                      {c.cliente_nome || 'Cliente'} · {c.destino} ({c.qtd_passageiros} pax)
                      {c.data_ida ? ` · Ida ${c.data_ida}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Button size="sm" variant="outline" onClick={() => void handleCopyProposal(c)}>
                      {copiedId === c.id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === c.id ? 'Copiada!' : 'Copiar proposta'}
                    </Button>
                    {canWrite && c.status !== 'CONVERTIDA' && c.status !== 'EM_CONVERSAO' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setForm({
                            id: c.id,
                            id_cliente: c.id_cliente,
                            id_lead: c.id_lead,
                            titulo: c.titulo,
                            destino: c.destino,
                            data_ida: c.data_ida || '',
                            data_volta: c.data_volta || '',
                            qtd_passageiros: c.qtd_passageiros,
                            observacoes_comerciais: c.observacoes_comerciais || '',
                            validade_ate: c.validade_ate || '',
                            status: c.status,
                            opcoes: c.opcoes.length > 0 ? c.opcoes : [createEmptyOption(0)],
                          });
                          setFormErr(null);
                          setModalOpen(true);
                        }}
                      >
                        <Pencil size={13} />
                        Editar
                      </Button>
                    )}
                    {canConvert && c.status !== 'CONVERTIDA' && c.opcoes.length > 0 && (
                      <Button
                        size="sm"
                        onClick={() => {
                          const defaultOpcao =
                            (c.status === 'EM_CONVERSAO' && c.id_opcao_escolhida) ||
                            c.opcoes[0]?.id ||
                            '';
                          const defaultIdemp =
                            (c.status === 'EM_CONVERSAO' && c.chave_idempotencia_conversao) ||
                            `COT-CONV-${c.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                          setConvertTarget(c);
                          setConvertOpcaoId(defaultOpcao);
                          setConvertIdempKey(defaultIdemp);
                          setConvertLocalizador('');
                          setConvertDesconto(0);
                          setConvertForma('PIX');
                          setConvertPaxIds([c.id_cliente]);
                          setAddPaxPickerId('');
                          setConvertErr(null);
                        }}
                      >
                        <ArrowRightCircle size={13} />
                        {c.status === 'EM_CONVERSAO' ? 'Retomar conversão' : 'Converter em venda'}
                      </Button>
                    )}
                  </div>
                </div>

                {c.opcoes.length > 0 && (
                  <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3 pt-2 border-t border-white/10">
                    {c.opcoes.map((op, i) => (
                      <div
                        key={op.id || i}
                        className={`rounded-lg border p-2.5 text-xs space-y-1 ${
                          op.selecionada
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-white/10 bg-slate-950/50'
                        }`}
                      >
                        <div className="flex justify-between font-medium text-slate-100">
                          <span>{op.titulo_opcao}</span>
                          <span className="text-sky-300 tabular-nums">
                            {moneyExact(op.valor_venda_total)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {op.hospedagem_nome || 'Hospedagem sob consulta'}
                          {op.fornecedor_nome ? ` · ${op.fornecedor_nome}` : ''}
                        </div>
                        {canViewFin && (
                          <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                            <span>Custo: {moneyExact(Number(op.custo_fornecedor || 0) + Number(op.taxa_adicional || 0))}</span>
                            <span className="text-emerald-300">
                              Comissão: {moneyExact(Number(op.comissao_agencia || 0))}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h3>Nenhuma cotação registrada</h3>
            <p>Crie cotações comparativas e converta em vendas com rastreabilidade financeira.</p>
          </div>
        )}
      </section>

      {/* Modal Criar / Editar Cotação */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogTitle>{form.id ? 'Editar cotação' : 'Nova cotação comercial'}</DialogTitle>
          <DialogDescription>
            Adicione uma ou mais opções de roteiro/hospedagem para comparação do cliente.
          </DialogDescription>

          <form onSubmit={handleSave} className="space-y-4 mt-2">
            {formErr && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                {formErr}
              </div>
            )}

            <PersonPicker
              clientes={clientes}
              value={form.id_cliente}
              label="Cliente (Cadastro Central) *"
              onChange={(cid) => setForm((f) => ({ ...f, id_cliente: cid }))}
              onClienteCreated={(novo) => setClientes((prev) => [novo, ...prev])}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-300 space-y-1">
                <span>Título da proposta *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  placeholder="Ex.: Porto de Galinhas 5 noites"
                  value={form.titulo}
                  onChange={(e) => setForm((f) => ({ ...f, titulo: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Destino *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={form.destino}
                  onChange={(e) => setForm((f) => ({ ...f, destino: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Data ida</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={form.data_ida || ''}
                  onChange={(e) => setForm((f) => ({ ...f, data_ida: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Data volta</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={form.data_volta || ''}
                  onChange={(e) => setForm((f) => ({ ...f, data_volta: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Qtd. passageiros</span>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={form.qtd_passageiros ?? 2}
                  onChange={(e) => setForm((f) => ({ ...f, qtd_passageiros: Number(e.target.value) }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Validade da cotação</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={form.validade_ate || ''}
                  onChange={(e) => setForm((f) => ({ ...f, validade_ate: e.target.value }))}
                />
              </label>
            </div>

            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Opções da proposta</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      opcoes: [...(f.opcoes || []), createEmptyOption((f.opcoes || []).length)],
                    }))
                  }
                >
                  <Plus size={13} />
                  Adicionar opção
                </Button>
              </div>

              {(form.opcoes || []).map((op, idx) => {
                const comissao =
                  Number(op.valor_venda_total || 0) -
                  Number(op.custo_fornecedor || 0) -
                  Number(op.taxa_adicional || 0);
                const margem =
                  Number(op.valor_venda_total || 0) > 0
                    ? Math.round((comissao / Number(op.valor_venda_total || 1)) * 100)
                    : 0;
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-sky-300">Opção {idx + 1}</span>
                      {(form.opcoes || []).length > 1 && (
                        <button
                          type="button"
                          className="text-xs text-rose-300 hover:text-rose-200 inline-flex items-center gap-1"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              opcoes: (f.opcoes || []).filter((_, i) => i !== idx),
                            }))
                          }
                        >
                          <Trash2 size={12} />
                          Remover
                        </button>
                      )}
                    </div>

                    <div className="grid gap-2 sm:grid-cols-3">
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <span>Título da opção *</span>
                        <input
                          required
                          className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                          value={op.titulo_opcao}
                          onChange={(e) => updateOptionField(idx, 'titulo_opcao', e.target.value)}
                        />
                      </label>
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <span>Puxar produto do catálogo</span>
                        <select
                          className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                          value={op.id_produto || ''}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const prod = produtos.find((p) => p.id === pid);
                            setForm((prev) => {
                              const list = [...(prev.opcoes || [])];
                              list[idx] = {
                                ...list[idx],
                                id_produto: pid,
                                ...(prod
                                  ? {
                                      titulo_opcao: prod.titulo,
                                      id_fornecedor: prod.id_fornecedor_principal || list[idx].id_fornecedor,
                                      ...(canViewFin
                                        ? { custo_fornecedor: prod.custo_referencia_fornecedor ?? 0 }
                                        : {}),
                                      valor_venda_total: prod.preco_referencia_venda,
                                    }
                                  : {}),
                              };
                              return { ...prev, opcoes: list };
                            });
                          }}
                        >
                          <option value="">Manual</option>
                          {produtos.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.titulo}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <span>Operadora / Fornecedor</span>
                        <select
                          className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                          value={op.id_fornecedor || ''}
                          onChange={(e) => updateOptionField(idx, 'id_fornecedor', e.target.value)}
                        >
                          <option value="">Selecionar...</option>
                          {fornecedores.map((fn) => (
                            <option key={fn.id} value={fn.id}>
                              {fn.nome_fantasia || fn.razao_social_ou_nome}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <span>Hotel / Hospedagem</span>
                        <input
                          className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                          value={op.hospedagem_nome || ''}
                          onChange={(e) => updateOptionField(idx, 'hospedagem_nome', e.target.value)}
                        />
                      </label>
                      <label className="text-[11px] text-slate-300 space-y-1 sm:col-span-2">
                        <span>Transporte / Aéreos</span>
                        <input
                          className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                          value={op.transporte_descricao || ''}
                          onChange={(e) => updateOptionField(idx, 'transporte_descricao', e.target.value)}
                        />
                      </label>
                      {canViewFin && (
                        <>
                          <label className="text-[11px] text-slate-300 space-y-1">
                            <span>Custo fornecedor (R$)</span>
                            <input
                              type="number"
                              step="0.01"
                              className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                              value={op.custo_fornecedor ?? 0}
                              onChange={(e) => updateOptionField(idx, 'custo_fornecedor', Number(e.target.value))}
                            />
                          </label>
                          <label className="text-[11px] text-slate-300 space-y-1">
                            <span>Taxas adicionais (R$)</span>
                            <input
                              type="number"
                              step="0.01"
                              className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                              value={op.taxa_adicional ?? 0}
                              onChange={(e) => updateOptionField(idx, 'taxa_adicional', Number(e.target.value))}
                            />
                          </label>
                        </>
                      )}
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <span>Preço de venda total (R$) *</span>
                        <input
                          type="number"
                          step="0.01"
                          required
                          className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                          value={op.valor_venda_total}
                          onChange={(e) => updateOptionField(idx, 'valor_venda_total', Number(e.target.value))}
                        />
                      </label>
                    </div>
                    {canViewFin && (
                      <div className="text-[11px] text-emerald-300 tabular-nums">
                        Comissão estimada: {moneyExact(comissao)} ({margem}%)
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 size={14} className="animate-spin" />}
                Salvar cotação
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Converter em Venda */}
      <Dialog open={Boolean(convertTarget)} onOpenChange={(o) => !o && setConvertTarget(null)}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>Converter cotação em venda</DialogTitle>
          <DialogDescription>
            {convertTarget
              ? `${convertTarget.codigo_cotacao} — ${convertTarget.cliente_nome}`
              : 'Selecione a opção aprovada pelo cliente.'}
          </DialogDescription>

          {convertTarget && (
            <form onSubmit={handleConfirmConvert} className="space-y-3 mt-2">
              {convertErr && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                  {convertErr}
                </div>
              )}

              <label className="text-xs text-slate-300 space-y-1 block">
                <span>Opção aprovada *</span>
                <select
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={convertOpcaoId}
                  onChange={(e) => setConvertOpcaoId(e.target.value)}
                >
                  {convertTarget.opcoes.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.titulo_opcao} — {moneyExact(op.valor_venda_total)}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs text-slate-300 space-y-1">
                  <span>Localizador / Reserva</span>
                  <input
                    className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                    value={convertLocalizador}
                    onChange={(e) => setConvertLocalizador(e.target.value)}
                  />
                </label>
                <label className="text-xs text-slate-300 space-y-1">
                  <span>Desconto (R$)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                    value={convertDesconto}
                    onChange={(e) => setConvertDesconto(Number(e.target.value))}
                  />
                </label>
                <label className="text-xs text-slate-300 space-y-1">
                  <span>Forma recebimento</span>
                  <select
                    className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                    value={convertForma}
                    onChange={(e) => setConvertForma(e.target.value)}
                  >
                    <option value="PIX">PIX</option>
                    <option value="CARTAO_CREDITO">Cartão de Crédito</option>
                    <option value="BOLETO">Boleto</option>
                    <option value="TRANSFERENCIA">Transferência</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2 border-t border-white/10 pt-2">
                <div className="text-xs font-medium text-slate-200">
                  Viajantes vinculados (Cadastro Central)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {convertPaxIds.map((pid) => {
                    const cli = clientes.find((item) => item.id === pid);
                    return (
                      <span
                        key={pid}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-200"
                      >
                        {cli?.nome_completo || pid}
                        {convertPaxIds.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setConvertPaxIds((prev) => prev.filter((id) => id !== pid))
                            }
                            className="text-rose-300 ml-1"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
                <PersonPicker
                  clientes={clientes}
                  value={addPaxPickerId}
                  label="Adicionar acompanhante"
                  onChange={(cid) => {
                    if (cid && !convertPaxIds.includes(cid)) {
                      setConvertPaxIds((prev) => [...prev, cid]);
                    }
                    setAddPaxPickerId('');
                  }}
                  onClienteCreated={(novo) => {
                    setClientes((prev) => [novo, ...prev]);
                    setConvertPaxIds((prev) =>
                      prev.includes(novo.id) ? prev : [...prev, novo.id]
                    );
                  }}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setConvertTarget(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={converting}>
                  {converting && <Loader2 size={14} className="animate-spin" />}
                  Confirmar e gerar venda
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
