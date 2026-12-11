import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  Clock3,
  Compass,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { hasPermission, odysseyClient } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  FornecedorRegistro,
  PasseioCatalogoRegistro,
  SalvarPasseioPayload,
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

interface ToursModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
}

const DEFAULT_PASSEIO: SalvarPasseioPayload = {
  titulo: '',
  categoria: 'PASSEIO',
  destino: '',
  uf: '',
  duracao_horas: 4,
  inclui_transporte: false,
  id_fornecedor: '',
  preco_venda: 0,
  custo_neto: 0,
  descricao: '',
  observacoes: '',
  status: 'ATIVO',
};

const CATEGORIA_LABELS: Record<string, string> = {
  PASSEIO: 'Passeio / City Tour',
  INGRESSO: 'Ingresso / Atração',
  TRANSFER: 'Transfer / Receptivo',
  EXPERIENCIA: 'Experiência / Gastronomia',
  GUIA: 'Guia / Acompanhamento',
};

export function ToursModule({ user, onBackToDashboard }: ToursModuleProps) {
  const canRead =
    hasPermission(user, 'produtos:ler') || hasPermission(user, 'excursoes:ler');
  const canWrite =
    hasPermission(user, 'produtos:escrever') ||
    hasPermission(user, 'excursoes:escrever');
  const canViewFin = hasPermission(user, 'financeiro:ler');

  const [passeios, setPasseios] = useState<PasseioCatalogoRegistro[]>([]);
  const [fornecedores, setFornecedores] = useState<FornecedorRegistro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | 'ATIVO' | 'INATIVO'>(
    'TODOS'
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<SalvarPasseioPayload>(DEFAULT_PASSEIO);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] =
    useState<PasseioCatalogoRegistro | null>(null);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [toursRows, fornRows] = await Promise.all([
        odysseyClient.listarPasseios(),
        hasPermission(user, 'cadastros:ler')
          ? odysseyClient.listarFornecedores()
          : Promise.resolve([]),
      ]);
      setPasseios(Array.isArray(toursRows) ? toursRows : []);
      setFornecedores(Array.isArray(fornRows) ? fornRows : []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao carregar catálogo de passeios.'
      );
    } finally {
      setLoading(false);
    }
  }, [canRead, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return passeios.filter((item) => {
      if (statusFilter !== 'TODOS' && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return `${item.titulo} ${item.destino || ''} ${item.uf || ''} ${item.categoria} ${item.fornecedor_nome || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q);
    });
  }, [passeios, search, statusFilter]);

  const ativosCount = useMemo(
    () => passeios.filter((p) => p.status === 'ATIVO').length,
    [passeios]
  );

  const ticketMedio = useMemo(() => {
    const ativos = passeios.filter((p) => p.status === 'ATIVO');
    if (ativos.length === 0) return 0;
    const sum = ativos.reduce((acc, p) => acc + Number(p.preco_venda || 0), 0);
    return sum / ativos.length;
  }, [passeios]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!form.titulo.trim()) {
      setFormErr('Informe o título do passeio ou atração.');
      return;
    }
    setSaving(true);
    try {
      await odysseyClient.salvarPasseio({
        ...form,
        titulo: form.titulo.trim(),
        destino: form.destino?.trim() || '',
        uf: form.uf?.trim().toUpperCase() || '',
      });
      setModalOpen(false);
      setFeedback('Passeio salvo no catálogo com sucesso.');
      await loadData();
    } catch (err) {
      setFormErr(
        err instanceof Error ? err.message : 'Erro ao salvar passeio.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteErr(null);
    try {
      await odysseyClient.excluirPasseio(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback('Passeio excluído permanentemente do catálogo.');
      await loadData();
    } catch (err) {
      setDeleteErr(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir o passeio.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleInactivateTarget = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteErr(null);
    try {
      await odysseyClient.salvarPasseio({
        id: deleteTarget.id,
        titulo: deleteTarget.titulo,
        categoria: deleteTarget.categoria,
        destino: deleteTarget.destino,
        uf: deleteTarget.uf,
        duracao_horas: deleteTarget.duracao_horas,
        inclui_transporte: deleteTarget.inclui_transporte,
        id_fornecedor: deleteTarget.id_fornecedor,
        preco_venda: deleteTarget.preco_venda,
        custo_neto: deleteTarget.custo_neto,
        descricao: deleteTarget.descricao,
        observacoes: deleteTarget.observacoes,
        status: 'INATIVO',
      });
      setDeleteTarget(null);
      setFeedback('Passeio marcado como INATIVO no catálogo.');
      await loadData();
    } catch (err) {
      setDeleteErr(
        err instanceof Error ? err.message : 'Erro ao inativar passeio.'
      );
    } finally {
      setDeleting(false);
    }
  };

  if (!canRead) {
    return (
      <main className="page-content">
        <div className="content-band py-10 text-center space-y-3">
          <AlertTriangle className="mx-auto text-amber-400" size={24} />
          <p className="text-xs text-slate-300">
            Seu perfil não possui permissão para visualizar o catálogo de passeios.
          </p>
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft size={15} />
            Voltar ao painel
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">EXPERIÊNCIAS & ATRAÇÕES</div>
          <h1>Passeios e Opcionais</h1>
          <p>
            Cadastre passeios, ingressos, city tours e receptivos para vincular
            rapidamente às excursões, pacotes e pré-reservas.
          </p>
        </div>

        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft size={15} />
            Voltar
          </Button>
          <Button
            variant="outline"
            onClick={() => void loadData()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Atualizar
          </Button>
          {canWrite && (
            <Button
              onClick={() => {
                setForm(DEFAULT_PASSEIO);
                setFormErr(null);
                setModalOpen(true);
              }}
            >
              <Plus size={15} />
              Novo passeio
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            Fechar
          </button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={15} />
          {error}
        </div>
      )}

      <section className="metrics-strip">
        <div className="metric">
          <span className="metric-label">Total no catálogo</span>
          <strong className="metric-value tabular-nums">{passeios.length}</strong>
        </div>
        <div className="metric">
          <span className="metric-label">Passeios ativos</span>
          <strong className="metric-value tabular-nums">{ativosCount}</strong>
        </div>
        <div className="metric">
          <span className="metric-label">Ticket médio (ativos)</span>
          <strong className="metric-value money-value tabular-nums">
            {moneyExact(ticketMedio)}
          </strong>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {(['TODOS', 'ATIVO', 'INATIVO'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                statusFilter === st
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {st === 'TODOS' ? 'Todos' : st === 'ATIVO' ? 'Ativos' : 'Inativos'}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            className="w-full rounded-xl border border-white/10 bg-slate-900/70 pl-9 pr-3 py-2 text-xs text-slate-100"
            placeholder="Buscar passeio, destino ou fornecedor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <section className="content-band">
        {loading ? (
          <div className="py-10 flex justify-center gap-2 text-xs text-slate-400">
            <Loader2 size={15} className="animate-spin" />
            Carregando passeios...
          </div>
        ) : filtered.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((item) => {
              const custo = Number(item.custo_neto ?? 0);
              const margem =
                item.preco_venda > 0
                  ? Math.round(((item.preco_venda - custo) / item.preco_venda) * 100)
                  : 0;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/10 bg-white/[0.02] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        {CATEGORIA_LABELS[item.categoria] || item.categoria}
                      </span>
                      <span
                        className={
                          item.status === 'ATIVO'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }
                      >
                        {item.status}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-slate-100">
                      {item.titulo}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                      {(item.destino || item.uf) && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} className="text-sky-400" />
                          {item.destino}
                          {item.uf ? `/${item.uf}` : ''}
                        </span>
                      )}
                      {Number(item.duracao_horas || 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Clock3 size={12} />
                          {item.duracao_horas}h
                        </span>
                      )}
                      {item.inclui_transporte && (
                        <span className="inline-flex items-center gap-1 text-emerald-300 text-[11px]">
                          <Bus size={12} />
                          Transporte incluso
                        </span>
                      )}
                    </div>

                    {item.fornecedor_nome && (
                      <p className="text-[11px] text-slate-400">
                        Operador: {item.fornecedor_nome}
                      </p>
                    )}

                    {item.descricao && (
                      <p className="text-xs text-slate-400 line-clamp-2">
                        {item.descricao}
                      </p>
                    )}
                  </div>

                  <div
                    className={`rounded-lg bg-slate-950/50 border border-white/5 p-2.5 grid ${canViewFin ? 'grid-cols-3' : 'grid-cols-1'} gap-2 text-[11px]`}
                  >
                    <div>
                      <span className="text-slate-400 block">Venda</span>
                      <strong className="tabular-nums text-slate-100">
                        {moneyExact(item.preco_venda)}
                      </strong>
                    </div>
                    {canViewFin && (
                      <>
                        <div>
                          <span className="text-slate-400 block">Custo net</span>
                          <strong className="tabular-nums text-slate-300">
                            {moneyExact(custo)}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Margem</span>
                          <strong className="tabular-nums text-emerald-300">
                            {margem}%
                          </strong>
                        </div>
                      </>
                    )}
                  </div>

                  {canWrite && (
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-white/5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setForm({
                            id: item.id,
                            titulo: item.titulo,
                            categoria: item.categoria || 'PASSEIO',
                            destino: item.destino || '',
                            uf: item.uf || '',
                            duracao_horas: item.duracao_horas ?? 4,
                            inclui_transporte: Boolean(item.inclui_transporte),
                            id_fornecedor: item.id_fornecedor || '',
                            preco_venda: item.preco_venda,
                            custo_neto: item.custo_neto ?? 0,
                            descricao: item.descricao || '',
                            observacoes: item.observacoes || '',
                            status: item.status,
                          });
                          setFormErr(null);
                          setModalOpen(true);
                        }}
                        className="h-7 px-2 text-[11px]"
                        title="Editar passeio"
                      >
                        <Pencil size={12} />
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setDeleteTarget(item);
                          setDeleteErr(null);
                        }}
                        className="h-7 px-2 text-[11px] text-rose-300 hover:text-rose-200"
                        title="Excluir passeio"
                      >
                        <Trash2 size={12} />
                        Excluir
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-state">
            <Compass />
            <h3>Nenhum passeio encontrado.</h3>
            <p>
              Cadastre passeios, ingressos e city tours para reutilizá-los em
              múltiplas excursões e pacotes.
            </p>
          </div>
        )}
      </section>

      {/* Modal Criar/Editar Passeio */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogTitle>
            {form.id ? 'Editar passeio / atração' : 'Novo passeio ou atração'}
          </DialogTitle>
          <DialogDescription>
            Defina destino, duração, fornecedor e valores em reais (R$).
          </DialogDescription>

          <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
            {formErr && (
              <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 p-2.5 rounded-lg">
                {formErr}
              </div>
            )}

            <fieldset className="fieldset-card">
              <legend>Identificação e localização</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                  <span>Título do passeio / atração *</span>
                  <input
                    required
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    placeholder="Ex.: Passeio de Escuna Ilha Grande"
                    value={form.titulo}
                    onChange={(e) =>
                      setForm({ ...form, titulo: e.target.value })
                    }
                  />
                </label>

                <label className="space-y-1 text-xs text-slate-300">
                  <span>Categoria</span>
                  <select
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.categoria || 'PASSEIO'}
                    onChange={(e) =>
                      setForm({ ...form, categoria: e.target.value })
                    }
                  >
                    {Object.entries(CATEGORIA_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs text-slate-300">
                  <span>Status</span>
                  <select
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.status || 'ATIVO'}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status:
                          e.target.value === 'INATIVO' ? 'INATIVO' : 'ATIVO',
                      })
                    }
                  >
                    <option value="ATIVO">Ativo</option>
                    <option value="INATIVO">Inativo</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs text-slate-300">
                  <span>Cidade / Destino</span>
                  <CityAutocomplete
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    placeholder="Ex.: Angra dos Reis"
                    value={form.destino || ''}
                    ufValue={form.uf || ''}
                    onChange={(val) => setForm({ ...form, destino: val })}
                    onSelectCity={(city) =>
                      setForm({ ...form, destino: city.nome, uf: city.uf })
                    }
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>UF</span>
                    <input
                      maxLength={2}
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 uppercase"
                      placeholder="RJ"
                      value={form.uf || ''}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          uf: e.target.value.toUpperCase(),
                        })
                      }
                    />
                  </label>
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>Duração (horas)</span>
                    <input
                      type="number"
                      min={0}
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 tabular-nums"
                      value={form.duracao_horas ?? 4}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          duracao_horas: Math.max(0, Number(e.target.value || 0)),
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            </fieldset>

            <fieldset className="fieldset-card">
              <legend>Valores e operador (BRL)</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-slate-300">
                  <span>Valor de venda (R$) *</span>
                  <CurrencyInput
                    allowEmpty
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.preco_venda || ''}
                    onValueChange={(reais) =>
                      setForm({ ...form, preco_venda: reais })
                    }
                  />
                </label>

                {canViewFin && (
                  <label className="space-y-1 text-xs text-slate-300">
                    <span>Custo neto fornecedor (R$)</span>
                    <CurrencyInput
                      allowEmpty
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                      value={form.custo_neto || ''}
                      onValueChange={(reais) =>
                        setForm({ ...form, custo_neto: reais })
                      }
                    />
                  </label>
                )}

                <label className="space-y-1 text-xs text-slate-300">
                  <span>Fornecedor / Receptivo</span>
                  <select
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={form.id_fornecedor || ''}
                    onChange={(e) =>
                      setForm({ ...form, id_fornecedor: e.target.value })
                    }
                  >
                    <option value="">Sem fornecedor fixo</option>
                    {fornecedores.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome_fantasia || f.razao_social_ou_nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-200 pt-5">
                  <input
                    type="checkbox"
                    checked={Boolean(form.inclui_transporte)}
                    onChange={(e) =>
                      setForm({ ...form, inclui_transporte: e.target.checked })
                    }
                  />
                  Inclui transporte / traslado local
                </label>
              </div>
            </fieldset>

            <fieldset className="fieldset-card">
              <legend>Descrição e observações operacionais</legend>
              <div className="space-y-2.5">
                <label className="space-y-1 text-xs text-slate-300 block">
                  <span>Descrição comercial</span>
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    placeholder="O que está incluído, roteiro e destaques do passeio..."
                    value={form.descricao || ''}
                    onChange={(e) =>
                      setForm({ ...form, descricao: e.target.value })
                    }
                  />
                </label>
                <label className="space-y-1 text-xs text-slate-300 block">
                  <span>Observações operacionais / regras</span>
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    placeholder="Política de cancelamento, idade mínima, ponto de encontro..."
                    value={form.observacoes || ''}
                    onChange={(e) =>
                      setForm({ ...form, observacoes: e.target.value })
                    }
                  />
                </label>
              </div>
            </fieldset>

            <div className="form-footer">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 size={13} className="animate-spin" />}
                Salvar passeio
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Confirmar Exclusão Segura */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
            setDeleteErr(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>Excluir passeio do catálogo</DialogTitle>
          <DialogDescription>
            {deleteTarget
              ? `Deseja remover "${deleteTarget.titulo}"? Caso esteja vinculado a excursões ou pacotes, o sistema bloqueará a exclusão física.`
              : ''}
          </DialogDescription>

          {deleteErr && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-2">
              <p>{deleteErr}</p>
              {deleteTarget?.status === 'ATIVO' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={deleting}
                  onClick={() => void handleInactivateTarget()}
                >
                  Inativar passeio agora
                </Button>
              )}
            </div>
          )}

          <div className="form-footer">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {deleting && <Loader2 size={13} className="animate-spin" />}
              Excluir definitivamente
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
