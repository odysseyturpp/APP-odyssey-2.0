import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  PackageSearch,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Tags,
  Trash2,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ExcluirProdutoResult,
  FornecedorRegistro,
  PasseioCatalogoRegistro,
  PasseioInclusoRef,
  ProdutoPacoteRegistro,
  SalvarProdutoFornecedorTarifaPayload,
  SalvarProdutoPayload,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { CityAutocomplete } from '../ui/city-autocomplete';
import { CurrencyInput } from '../ui/currency-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';

interface ProductsModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
}

const DEFAULT_PROD: SalvarProdutoPayload = {
  titulo: '',
  categoria: 'PACOTE_NACIONAL',
  destino: '',
  uf_destino: '',
  pais_destino: 'Brasil',
  duracao_dias: 5,
  duracao_noites: 4,
  regime_hospedagem: 'SOMENTE_CAFE',
  descricao_resumida: '',
  inclusos_texto: '',
  nao_inclusos_texto: '',
  texto_divulgacao_whatsapp: '',
  preco_referencia_venda: 0,
  custo_referencia_fornecedor: 0,
  id_fornecedor_principal: '',
  passeios_inclusos: [],
  status: 'ATIVO',
};

export function ProductsModule({ user, onBackToDashboard }: ProductsModuleProps) {
  const canWrite = hasPermission(user, 'produtos:escrever');
  const canViewFin = hasPermission(user, 'financeiro:ler');

  const [produtos, setProdutos] = useState<ProdutoPacoteRegistro[]>([]);
  const [fornecedores, setFornecedores] = useState<FornecedorRegistro[]>([]);
  const [passeiosCatalogo, setPasseiosCatalogo] = useState<PasseioCatalogoRegistro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modal Produto
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<SalvarProdutoPayload>(DEFAULT_PROD);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  // Modal Tarifas de Fornecedores
  const [tarifaProd, setTarifaProd] = useState<ProdutoPacoteRegistro | null>(null);
  const [tarifaForm, setTarifaForm] = useState<SalvarProdutoFornecedorTarifaPayload>({
    id_produto: '',
    id_fornecedor: '',
    titulo_tarifa: '',
    custo_neto: 0,
    preco_sugerido: 0,
    eh_principal: false,
  });

  // Modal Exclusão Segura de Pacote
  const [deleteTargetProd, setDeleteTargetProd] = useState<ProdutoPacoteRegistro | null>(null);
  const [deleteConfirmTitle, setDeleteConfirmTitle] = useState('');
  const [deletingProd, setDeletingProd] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);
  const [deleteBlockInfo, setDeleteBlockInfo] = useState<ExcluirProdutoResult | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prods, forns, passeios] = await Promise.all([
        odysseyClient.listarProdutos(),
        hasPermission(user, 'cadastros:ler')
          ? odysseyClient.listarFornecedores()
          : Promise.resolve([]),
        hasPermission(user, 'produtos:ler') || hasPermission(user, 'excursoes:ler')
          ? odysseyClient.listarPasseios().catch(() => [])
          : Promise.resolve([]),
      ]);
      setProdutos(Array.isArray(prods) ? prods : []);
      setFornecedores(Array.isArray(forns) ? forns : []);
      setPasseiosCatalogo(
        Array.isArray(passeios) ? passeios.filter((p) => p.status === 'ATIVO') : []
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar catálogo de produtos.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return produtos;
    return produtos.filter((p) =>
      `${p.codigo_produto} ${p.titulo} ${p.destino} ${p.categoria}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [produtos, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setSaving(true);
    try {
      await odysseyClient.salvarProduto(form);
      setModalOpen(false);
      setFeedback('Produto / pacote salvo no catálogo.');
      await loadData();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Erro ao salvar produto.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTarifa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tarifaProd) return;
    setSaving(true);
    setFormErr(null);
    try {
      await odysseyClient.salvarFornecedorTarifaProduto({
        ...tarifaForm,
        id_produto: tarifaProd.id,
      });
      const updatedProd = await odysseyClient.detalharProduto(tarifaProd.id);
      setTarifaProd(updatedProd);
      setTarifaForm({
        id_produto: tarifaProd.id,
        id_fornecedor: '',
        titulo_tarifa: '',
        custo_neto: 0,
        preco_sugerido: 0,
        eh_principal: false,
      });
      setFeedback('Tarifa de fornecedor vinculada.');
      await loadData();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Erro ao vincular tarifa.');
    } finally {
      setSaving(false);
    }
  };

  const copyWhatsApp = async (p: ProdutoPacoteRegistro) => {
    const text =
      p.texto_divulgacao_whatsapp?.trim() ||
      `✈️ *${p.titulo}*\n📍 Destino: ${p.destino}\n🗓️ Duração: ${p.duracao_dias} dias / ${p.duracao_noites} noites\n💰 A partir de ${moneyExact(p.preco_referencia_venda)}\n✅ Inclui: ${p.inclusos_texto || 'Consulte condições.'}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(p.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setFeedback('Copie manualmente o texto dentro do cadastro do produto.');
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!deleteTargetProd || !canWrite) return;
    if (deleteConfirmTitle.trim() !== deleteTargetProd.titulo.trim()) {
      setDeleteErr('Digite exatamente o nome do pacote para confirmar a exclusão.');
      return;
    }
    setDeletingProd(true);
    setDeleteErr(null);
    setDeleteBlockInfo(null);
    try {
      const res = await odysseyClient.excluirProdutoSeguro(deleteTargetProd.id);
      if (res.excluido) {
        setDeleteTargetProd(null);
        setDeleteConfirmTitle('');
        setFeedback(`Pacote "${deleteTargetProd.titulo}" excluído definitivamente.`);
        await loadData();
      } else {
        setDeleteBlockInfo(res);
      }
    } catch (err) {
      setDeleteErr(err instanceof Error ? err.message : 'Não foi possível excluir o pacote.');
    } finally {
      setDeletingProd(false);
    }
  };

  const handleInactivateBlockedProd = async () => {
    if (!deleteTargetProd || !canWrite) return;
    setDeletingProd(true);
    setDeleteErr(null);
    try {
      await odysseyClient.salvarProduto({
        id: deleteTargetProd.id,
        codigo_produto: deleteTargetProd.codigo_produto,
        titulo: deleteTargetProd.titulo,
        categoria: deleteTargetProd.categoria,
        destino: deleteTargetProd.destino,
        uf_destino: deleteTargetProd.uf_destino || '',
        pais_destino: deleteTargetProd.pais_destino || 'Brasil',
        duracao_dias: deleteTargetProd.duracao_dias,
        duracao_noites: deleteTargetProd.duracao_noites,
        regime_hospedagem: deleteTargetProd.regime_hospedagem || 'SOMENTE_CAFE',
        descricao_resumida: deleteTargetProd.descricao_resumida || '',
        inclusos_texto: deleteTargetProd.inclusos_texto || '',
        nao_inclusos_texto: deleteTargetProd.nao_inclusos_texto || '',
        texto_divulgacao_whatsapp: deleteTargetProd.texto_divulgacao_whatsapp || '',
        preco_referencia_venda: deleteTargetProd.preco_referencia_venda,
        custo_referencia_fornecedor: deleteTargetProd.custo_referencia_fornecedor,
        id_fornecedor_principal: deleteTargetProd.id_fornecedor_principal || '',
        passeios_inclusos: deleteTargetProd.passeios_inclusos || [],
        status: 'INATIVO',
      });
      setDeleteTargetProd(null);
      setDeleteBlockInfo(null);
      setDeleteConfirmTitle('');
      setFeedback(`Pacote "${deleteTargetProd.titulo}" inativado com histórico preservado.`);
      await loadData();
    } catch (err) {
      setDeleteErr(err instanceof Error ? err.message : 'Erro ao inativar pacote.');
    } finally {
      setDeletingProd(false);
    }
  };

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">CATÁLOGO COMERCIAL</div>
          <h1>Produtos e Pacotes</h1>
          <p>
            Pacotes nacionais e internacionais, serviços avulsos, múltiplas
            tarifas por operadora e textos prontos de divulgação.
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
                setForm(DEFAULT_PROD);
                setFormErr(null);
                setModalOpen(true);
              }}
            >
              <Plus size={15} />
              Novo produto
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
            placeholder="Buscar pacote, destino ou código..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <section className="content-band">
        {loading ? (
          <div className="py-10 flex justify-center gap-2 text-xs text-slate-400">
            <Loader2 size={15} className="animate-spin" />
            Carregando catálogo...
          </div>
        ) : filtered.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2 text-[11px] text-slate-400">
                    <span>{p.codigo_produto} · {p.categoria.replace(/_/g, ' ')}</span>
                    <span className={p.status === 'ATIVO' ? 'text-emerald-300' : 'text-amber-300'}>
                      {p.status}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100">{p.titulo}</h3>
                  <p className="text-xs text-slate-300">
                    {p.destino}
                    {p.uf_destino ? `/${p.uf_destino}` : ''} · {p.duracao_dias}d/{p.duracao_noites}n
                  </p>
                  {p.fornecedor_principal_nome && (
                    <p className="text-[11px] text-slate-400">
                      Operadora principal: {p.fornecedor_principal_nome}
                    </p>
                  )}
                  {p.passeios_inclusos && p.passeios_inclusos.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {p.passeios_inclusos.map((ps) => (
                        <span
                          key={ps.id}
                          className="rounded border border-sky-400/25 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-200"
                        >
                          {ps.titulo}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`rounded-lg bg-slate-950/50 border border-white/5 p-2.5 grid ${canViewFin ? 'grid-cols-3' : 'grid-cols-1'} gap-2 text-[11px]`}>
                  <div>
                    <span className="text-slate-400 block">Venda ref.</span>
                    <strong className="tabular-nums text-slate-100">
                      {moneyExact(p.preco_referencia_venda)}
                    </strong>
                  </div>
                  {canViewFin && (
                    <>
                      <div>
                        <span className="text-slate-400 block">Custo net</span>
                        <strong className="tabular-nums text-slate-300">
                          {moneyExact(Number(p.custo_referencia_fornecedor ?? 0))}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Margem</span>
                        <strong className="tabular-nums text-emerald-300">
                          {Math.round(Number(p.margem_referencia_percentual || 0))}%
                        </strong>
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setTarifaProd(p);
                      setTarifaForm({
                        id_produto: p.id,
                        id_fornecedor: '',
                        titulo_tarifa: '',
                        custo_neto: p.custo_referencia_fornecedor || 0,
                        preco_sugerido: p.preco_referencia_venda || 0,
                        eh_principal: false,
                      });
                      setFormErr(null);
                    }}
                    className="h-7 px-2.5 text-[11px]"
                  >
                    <Tags size={12} />
                    Tarifas ({p.tarifas_fornecedores?.length ?? 0})
                  </Button>

                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void copyWhatsApp(p)}
                      className="h-7 px-2 text-[11px]"
                      title="Copiar divulgação para WhatsApp"
                    >
                      {copiedId === p.id ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                    </Button>
                    {canWrite && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Editar produto"
                          onClick={() => {
                            setForm({
                              id: p.id,
                              codigo_produto: p.codigo_produto,
                              titulo: p.titulo,
                              categoria: p.categoria,
                              destino: p.destino,
                              uf_destino: p.uf_destino || '',
                              pais_destino: p.pais_destino || 'Brasil',
                              duracao_dias: p.duracao_dias,
                              duracao_noites: p.duracao_noites,
                              regime_hospedagem: p.regime_hospedagem || 'SOMENTE_CAFE',
                              descricao_resumida: p.descricao_resumida || '',
                              inclusos_texto: p.inclusos_texto || '',
                              nao_inclusos_texto: p.nao_inclusos_texto || '',
                              texto_divulgacao_whatsapp: p.texto_divulgacao_whatsapp || '',
                              preco_referencia_venda: p.preco_referencia_venda,
                              custo_referencia_fornecedor: p.custo_referencia_fornecedor,
                              id_fornecedor_principal: p.id_fornecedor_principal || '',
                              passeios_inclusos: p.passeios_inclusos || [],
                              status: p.status === 'INATIVO' ? 'INATIVO' : 'ATIVO',
                            });
                            setFormErr(null);
                            setModalOpen(true);
                          }}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Pencil size={12} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Excluir pacote com verificação"
                          onClick={() => {
                            setDeleteTargetProd(p);
                            setDeleteConfirmTitle('');
                            setDeleteBlockInfo(null);
                            setDeleteErr(null);
                          }}
                          className="h-7 px-2 text-[11px] text-rose-300 hover:text-rose-200"
                        >
                          <Trash2 size={12} />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <PackageSearch />
            <h3>Nenhum produto cadastrado.</h3>
            <p>Cadastre pacotes, passeios ou seguros para acelerar cotações e vendas.</p>
          </div>
        )}
      </section>

      {/* Modal Criar/Editar Produto */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogTitle>{form.id ? 'Editar produto / pacote' : 'Novo produto ou pacote'}</DialogTitle>
          <DialogDescription>Cadastre especificações, custos de referência e roteiro de divulgação.</DialogDescription>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
            {formErr && <div className="text-xs text-rose-300 bg-rose-500/10 p-2 rounded">{formErr}</div>}
            <fieldset className="fieldset-card">
              <legend>Identificação e destino</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                  <span>Título do produto / pacote *</span>
                  <input
                    required
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.titulo}
                    onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Categoria</span>
                  <select
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.categoria}
                    onChange={(e) => setForm({ ...form, categoria: e.target.value })}
                  >
                    <option value="PACOTE_NACIONAL">Pacote Nacional</option>
                    <option value="PACOTE_INTERNACIONAL">Pacote Internacional</option>
                    <option value="CRUZEIRO">Cruzeiro</option>
                    <option value="EXCURSAO_PROPRIA">Excursão Própria</option>
                    <option value="AEREO">Aéreo</option>
                    <option value="HOTELARIA">Hotelaria</option>
                    <option value="SEGURO_SERVICO">Seguro / Serviço</option>
                  </select>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1 text-xs text-slate-300 col-span-2">
                    <span>Destino *</span>
                    <CityAutocomplete
                      required
                      placeholder="Ex.: Gramado"
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                      value={form.destino}
                      ufValue={form.uf_destino || ''}
                      onChange={(val) => setForm({ ...form, destino: val })}
                      onSelectCity={(city) =>
                        setForm({ ...form, destino: city.nome, uf_destino: city.uf })
                      }
                    />
                  </label>
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>UF</span>
                    <input
                      maxLength={2}
                      placeholder="RS"
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-xs text-slate-100 uppercase"
                      value={form.uf_destino || ''}
                      onChange={(e) =>
                        setForm({ ...form, uf_destino: e.target.value.toUpperCase() })
                      }
                    />
                  </label>
                </div>
              </div>
            </fieldset>

            <fieldset className="fieldset-card">
              <legend>Duração e valores (BRL)</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Duração (dias)</span>
                  <input
                    type="number"
                    min={1}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 tabular-nums"
                    value={form.duracao_dias}
                    onChange={(e) => setForm({ ...form, duracao_dias: Number(e.target.value) })}
                  />
                </label>
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Noites</span>
                  <input
                    type="number"
                    min={0}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 tabular-nums"
                    value={form.duracao_noites}
                    onChange={(e) => setForm({ ...form, duracao_noites: Number(e.target.value) })}
                  />
                </label>
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Preço venda referência (R$)</span>
                  <CurrencyInput
                    allowEmpty
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.preco_referencia_venda || ''}
                    onValueChange={(reais) => setForm({ ...form, preco_referencia_venda: reais })}
                  />
                </label>
                {canViewFin && (
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>Custo fornecedor ref. (R$)</span>
                    <CurrencyInput
                      allowEmpty
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                      value={form.custo_referencia_fornecedor || ''}
                      onValueChange={(reais) => setForm({ ...form, custo_referencia_fornecedor: reais })}
                    />
                  </label>
                )}
              </div>
            </fieldset>

            <fieldset className="fieldset-card">
              <legend>Operadora, inclusão e divulgação</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                  <span>Fornecedor / Operadora principal</span>
                  <select
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.id_fornecedor_principal || ''}
                    onChange={(e) => setForm({ ...form, id_fornecedor_principal: e.target.value })}
                  >
                    <option value="">Sem operadora fixa</option>
                    {fornecedores.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome_fantasia || f.razao_social_ou_nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                  <span>Itens inclusos</span>
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.inclusos_texto || ''}
                    onChange={(e) => setForm({ ...form, inclusos_texto: e.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                  <span>Texto pronto de divulgação (WhatsApp)</span>
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.texto_divulgacao_whatsapp || ''}
                    onChange={(e) => setForm({ ...form, texto_divulgacao_whatsapp: e.target.value })}
                  />
                </label>
                <div className="space-y-1.5 text-xs text-slate-300 sm:col-span-2">
                  <span>Passeios inclusos do catálogo ({(form.passeios_inclusos || []).length})</span>
                  {passeiosCatalogo.length > 0 ? (
                    <div className="grid gap-1.5 sm:grid-cols-2 max-h-36 overflow-y-auto rounded-lg border border-white/10 bg-slate-900/70 p-2">
                      {passeiosCatalogo.map((ps) => {
                        const selected = (form.passeios_inclusos || []).some((it) => it.id === ps.id);
                        return (
                          <label
                            key={ps.id}
                            className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-white/5 cursor-pointer text-[11px] text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={(e) => {
                                const current: PasseioInclusoRef[] = form.passeios_inclusos || [];
                                const next = e.target.checked
                                  ? [...current.filter((it) => it.id !== ps.id), { id: ps.id, titulo: ps.titulo }]
                                  : current.filter((it) => it.id !== ps.id);
                                setForm({ ...form, passeios_inclusos: next });
                              }}
                            />
                            <span className="truncate">
                              {ps.titulo}
                              {ps.destino ? ` (${ps.destino})` : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Nenhum passeio ativo cadastrado no módulo Passeios.
                    </p>
                  )}
                </div>
              </div>
            </fieldset>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 size={13} className="animate-spin" />}
                Salvar produto
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Tarifas Comparativas de Fornecedores */}
      <Dialog open={Boolean(tarifaProd)} onOpenChange={(open) => !open && setTarifaProd(null)}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>Tarifas por Fornecedor — {tarifaProd?.titulo}</DialogTitle>
          <DialogDescription>Compare custos net e comissões de múltiplas operadoras para este pacote.</DialogDescription>

          <div className="space-y-4">
            <div className="space-y-2">
              {tarifaProd?.tarifas_fornecedores && tarifaProd.tarifas_fornecedores.length > 0 ? (
                tarifaProd.tarifas_fornecedores.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-lg border border-white/10 bg-white/[0.02] p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <strong className="text-slate-100">{t.titulo_tarifa}</strong>
                      <div className="text-slate-400">
                        {t.fornecedor_nome || 'Operadora'} · {t.condicoes_pagamento || 'À combinar'}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-slate-200">
                        {canViewFin
                          ? `Net ${moneyExact(Number(t.custo_neto ?? 0))} · `
                          : ''}
                        Venda {moneyExact(t.preco_sugerido)}
                      </div>
                      {canViewFin && (
                        <div className="text-emerald-300">
                          Comissão {Math.round(Number(t.comissao_percentual || 0))}%
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400">Nenhuma tarifa vinculada ainda.</p>
              )}
            </div>

            {canWrite && tarifaProd && (
              <form onSubmit={(e) => void handleAddTarifa(e)} className="rounded-xl border border-white/10 p-3 space-y-2.5">
                <div className="text-xs font-medium text-slate-200">Adicionar tarifa de operadora</div>
                {formErr && <div className="text-xs text-rose-300">{formErr}</div>}
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    required
                    className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                    value={tarifaForm.id_fornecedor}
                    onChange={(e) => setTarifaForm({ ...tarifaForm, id_fornecedor: e.target.value })}
                  >
                    <option value="">Selecione a operadora *</option>
                    {fornecedores.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome_fantasia || f.razao_social_ou_nome}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Nome da tarifa (ex: Baixa Temp.) *"
                    className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                    value={tarifaForm.titulo_tarifa}
                    onChange={(e) => setTarifaForm({ ...tarifaForm, titulo_tarifa: e.target.value })}
                  />
                  {canViewFin && (
                    <CurrencyInput
                      allowEmpty
                      placeholder="Custo net (R$)"
                      className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                      value={tarifaForm.custo_neto || ''}
                      onValueChange={(reais) => setTarifaForm({ ...tarifaForm, custo_neto: reais })}
                    />
                  )}
                  <CurrencyInput
                    allowEmpty
                    placeholder="Preço sugerido (R$)"
                    className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                    value={tarifaForm.preco_sugerido || ''}
                    onValueChange={(reais) => setTarifaForm({ ...tarifaForm, preco_sugerido: reais })}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={saving}>
                    {saving && <Loader2 size={12} className="animate-spin" />}
                    Adicionar tarifa
                  </Button>
                </div>
              </form>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {/* Modal Exclusão Segura de Pacote */}
      <Dialog
        open={Boolean(deleteTargetProd)}
        onOpenChange={(open) => {
          if (!open && !deletingProd) {
            setDeleteTargetProd(null);
            setDeleteConfirmTitle('');
            setDeleteBlockInfo(null);
            setDeleteErr(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>Excluir pacote do catálogo</DialogTitle>
          <DialogDescription>
            {deleteTargetProd
              ? `Exclusão física de "${deleteTargetProd.titulo}" (${deleteTargetProd.codigo_produto}).`
              : ''}
          </DialogDescription>

          {deleteTargetProd && (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-amber-100">
                Pacotes vinculados a vendas, tarifas, cotações ou leads de CRM são
                protegidos contra remoção física. Caso não possua vínculos, a exclusão é
                definitiva e registrada em auditoria.
              </div>

              {deleteErr && (
                <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2.5 text-rose-200">
                  {deleteErr}
                </div>
              )}

              {deleteBlockInfo && !deleteBlockInfo.excluido && (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 space-y-2 text-amber-100">
                  <p className="font-medium">Exclusão bloqueada por vínculos ativos:</p>
                  <p>{deleteBlockInfo.motivo_bloqueio}</p>
                  {deleteBlockInfo.dependencias && (
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-1">
                      <span>Vendas: {deleteBlockInfo.dependencias.vendas}</span>
                      <span>Tarifas: {deleteBlockInfo.dependencias.tarifas}</span>
                      <span>Cotações: {deleteBlockInfo.dependencias.cotacoes}</span>
                      <span>Leads CRM: {deleteBlockInfo.dependencias.leads}</span>
                    </div>
                  )}
                  {deleteTargetProd.status === 'ATIVO' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={deletingProd}
                      onClick={() => void handleInactivateBlockedProd()}
                    >
                      {deletingProd && <Loader2 size={12} className="animate-spin" />}
                      Inativar pacote agora
                    </Button>
                  )}
                </div>
              )}

              <label className="block space-y-1 text-slate-300">
                <span>
                  Digite exatamente <strong>{deleteTargetProd.titulo}</strong> para confirmar:
                </span>
                <input
                  type="text"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  placeholder={deleteTargetProd.titulo}
                  value={deleteConfirmTitle}
                  onChange={(e) => {
                    setDeleteConfirmTitle(e.target.value);
                    setDeleteErr(null);
                  }}
                />
              </label>

              <div className="form-footer">
                <Button
                  type="button"
                  variant="outline"
                  disabled={deletingProd}
                  onClick={() => setDeleteTargetProd(null)}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={
                    deletingProd ||
                    deleteConfirmTitle.trim() !== deleteTargetProd.titulo.trim()
                  }
                  onClick={() => void handleConfirmSafeDelete()}
                >
                  {deletingProd && <Loader2 size={13} className="animate-spin" />}
                  Excluir definitivamente
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
