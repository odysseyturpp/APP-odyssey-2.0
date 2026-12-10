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
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  FornecedorRegistro,
  ProdutoPacoteRegistro,
  SalvarProdutoFornecedorTarifaPayload,
  SalvarProdutoPayload,
} from '../../types/odyssey';
import { Button } from '../ui/button';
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
  status: 'ATIVO',
};

export function ProductsModule({ user, onBackToDashboard }: ProductsModuleProps) {
  const canWrite = hasPermission(user, 'produtos:escrever');
  const canViewFin = hasPermission(user, 'financeiro:ler');

  const [produtos, setProdutos] = useState<ProdutoPacoteRegistro[]>([]);
  const [fornecedores, setFornecedores] = useState<FornecedorRegistro[]>([]);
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prods, forns] = await Promise.all([
        odysseyClient.listarProdutos(),
        hasPermission(user, 'cadastros:ler')
          ? odysseyClient.listarFornecedores()
          : Promise.resolve([]),
      ]);
      setProdutos(Array.isArray(prods) ? prods : []);
      setFornecedores(Array.isArray(forns) ? forns : []);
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
                          {Math.round(Number(p.margem_referencia_percentual || 0) * 100)}%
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
                      <Button
                        size="sm"
                        variant="ghost"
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
                            status: p.status === 'INATIVO' ? 'INATIVO' : 'ATIVO',
                          });
                          setFormErr(null);
                          setModalOpen(true);
                        }}
                        className="h-7 px-2 text-[11px]"
                      >
                        <Pencil size={12} />
                      </Button>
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
              <label className="space-y-1 text-xs text-slate-300">
                <span>Destino *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={form.destino}
                  onChange={(e) => setForm({ ...form, destino: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Duração (dias)</span>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={form.duracao_dias}
                  onChange={(e) => setForm({ ...form, duracao_dias: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Noites</span>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={form.duracao_noites}
                  onChange={(e) => setForm({ ...form, duracao_noites: Number(e.target.value) })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Preço venda referência (R$)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={form.preco_referencia_venda}
                  onChange={(e) => setForm({ ...form, preco_referencia_venda: Number(e.target.value) })}
                />
              </label>
              {canViewFin && (
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Custo fornecedor ref. (R$)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.custo_referencia_fornecedor ?? 0}
                    onChange={(e) => setForm({ ...form, custo_referencia_fornecedor: Number(e.target.value) })}
                  />
                </label>
              )}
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
            </div>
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
                          Comissão {Math.round(Number(t.comissao_percentual || 0) * 100)}%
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
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      placeholder="Custo net (R$)"
                      className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                      value={tarifaForm.custo_neto ?? 0}
                      onChange={(e) => setTarifaForm({ ...tarifaForm, custo_neto: Number(e.target.value) })}
                    />
                  )}
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder="Preço sugerido (R$)"
                    className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                    value={tarifaForm.preco_sugerido}
                    onChange={(e) => setTarifaForm({ ...tarifaForm, preco_sugerido: Number(e.target.value) })}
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
    </main>
  );
}
