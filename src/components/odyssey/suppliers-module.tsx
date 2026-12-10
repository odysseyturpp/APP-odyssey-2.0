import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Bus,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  FornecedorRegistro,
  PontoEmbarqueRegistro,
  SalvarFornecedorPayload,
  SalvarPontoEmbarquePayload,
  SalvarVeiculoPayload,
  VeiculoRegistro,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { CityAutocomplete } from '../ui/city-autocomplete';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';

interface SuppliersModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
}

const DEFAULT_FORN: SalvarFornecedorPayload = {
  razao_social_ou_nome: '',
  nome_fantasia: '',
  tipo_pessoa: 'PJ',
  documento_numero: '',
  categoria: 'OPERADORA',
  telefone_principal: '',
  email: '',
  cidade_uf: '',
  dados_bancarios_pix: '',
  observacoes: '',
  status: 'ATIVO',
};

const DEFAULT_VEIC: SalvarVeiculoPayload = {
  id_fornecedor: '',
  codigo_modelo: '',
  nome_identificacao: '',
  tipo_transporte: 'ONIBUS_EXECUTIVO',
  capacidade_legal_passageiros: 44,
  qtd_assentos_fisicos_passageiros: 44,
  qtd_assentos_tripulacao_cabine: 2,
  qtd_andares: 1,
  possui_ar_condicionado: true,
  possui_sanitario: true,
  possui_wifi: true,
  status: 'ATIVO',
};

const DEFAULT_PONTO: SalvarPontoEmbarquePayload = {
  nome_ponto: '',
  cidade: '',
  uf: 'SP',
  endereco_completo: '',
  ponto_referencia: '',
  link_mapa: '',
  status: 'ATIVO',
};

export function SuppliersModule({ user, onBackToDashboard }: SuppliersModuleProps) {
  const canWrite = hasPermission(user, 'cadastros:escrever');

  const [tab, setTab] = useState<'fornecedores' | 'veiculos' | 'embarques'>('fornecedores');
  const [fornecedores, setFornecedores] = useState<FornecedorRegistro[]>([]);
  const [veiculos, setVeiculos] = useState<VeiculoRegistro[]>([]);
  const [pontos, setPontos] = useState<PontoEmbarqueRegistro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Modais
  const [fornOpen, setFornOpen] = useState(false);
  const [fornForm, setFornForm] = useState<SalvarFornecedorPayload>(DEFAULT_FORN);
  const [veicOpen, setVeicOpen] = useState(false);
  const [veicForm, setVeicForm] = useState<SalvarVeiculoPayload>(DEFAULT_VEIC);
  const [ptOpen, setPtOpen] = useState(false);
  const [ptForm, setPtForm] = useState<SalvarPontoEmbarquePayload>(DEFAULT_PONTO);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [f, v, p] = await Promise.all([
        odysseyClient.listarFornecedores(),
        odysseyClient.listarVeiculos(),
        odysseyClient.listarPontosEmbarque(),
      ]);
      setFornecedores(Array.isArray(f) ? f : []);
      setVeiculos(Array.isArray(v) ? v : []);
      setPontos(Array.isArray(p) ? p : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar parceiros e frota.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredForn = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return fornecedores;
    return fornecedores.filter((f) =>
      `${f.razao_social_ou_nome} ${f.nome_fantasia || ''} ${f.categoria || ''} ${f.cidade_uf || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [fornecedores, search]);

  const filteredVeic = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return veiculos;
    return veiculos.filter((v) =>
      `${v.nome_identificacao} ${v.tipo_transporte} ${v.fornecedor_nome || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [veiculos, search]);

  const filteredPontos = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return pontos;
    return pontos.filter((p) =>
      `${p.nome_ponto} ${p.cidade} ${p.uf} ${p.ponto_referencia || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [pontos, search]);

  const submitForn = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setSaving(true);
    try {
      await odysseyClient.salvarFornecedor(fornForm);
      setFornOpen(false);
      setFeedback('Fornecedor salvo com sucesso.');
      await loadAll();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Erro ao salvar fornecedor.');
    } finally {
      setSaving(false);
    }
  };

  const submitVeic = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setSaving(true);
    try {
      await odysseyClient.salvarVeiculo(veicForm);
      setVeicOpen(false);
      setFeedback('Veículo salvo com sucesso.');
      await loadAll();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Erro ao salvar veículo.');
    } finally {
      setSaving(false);
    }
  };

  const submitPt = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setSaving(true);
    try {
      await odysseyClient.salvarPontoEmbarque(ptForm);
      setPtOpen(false);
      setFeedback('Ponto de embarque salvo com sucesso.');
      await loadAll();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Erro ao salvar ponto de embarque.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">PARCEIROS, OPERADORAS E LOGÍSTICA</div>
          <h1>Fornecedores e Frota</h1>
          <p>
            Operadoras, companhias aéreas, hotéis, transportadoras, veículos e
            terminais de embarque da Odyssey Tur.
          </p>
        </div>

        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft size={15} />
            Voltar
          </Button>
          <Button variant="outline" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Atualizar
          </Button>
          {canWrite && tab === 'fornecedores' && (
            <Button
              onClick={() => {
                setFornForm(DEFAULT_FORN);
                setFormErr(null);
                setFornOpen(true);
              }}
            >
              <Plus size={15} />
              Novo fornecedor
            </Button>
          )}
          {canWrite && tab === 'veiculos' && (
            <Button
              onClick={() => {
                setVeicForm(DEFAULT_VEIC);
                setFormErr(null);
                setVeicOpen(true);
              }}
            >
              <Plus size={15} />
              Novo veículo
            </Button>
          )}
          {canWrite && tab === 'embarques' && (
            <Button
              onClick={() => {
                setPtForm(DEFAULT_PONTO);
                setFormErr(null);
                setPtOpen(true);
              }}
            >
              <Plus size={15} />
              Novo ponto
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-white/10 bg-slate-900/60 p-1">
          <button
            type="button"
            onClick={() => setTab('fornecedores')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === 'fornecedores'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Building2 size={13} className="inline mr-1.5" />
            Fornecedores e operadoras ({fornecedores.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('veiculos')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === 'veiculos'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Bus size={13} className="inline mr-1.5" />
            Veículos ({veiculos.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('embarques')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === 'embarques'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <MapPin size={13} className="inline mr-1.5" />
            Pontos de embarque ({pontos.length})
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="w-full rounded-xl border border-white/10 bg-slate-900/70 pl-9 pr-3 py-2 text-xs text-slate-100"
            placeholder="Filtrar cadastros..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <section className="content-band">
        {loading ? (
          <div className="py-10 flex justify-center gap-2 text-xs text-slate-400">
            <Loader2 size={15} className="animate-spin" />
            Carregando cadastros...
          </div>
        ) : tab === 'fornecedores' ? (
          filteredForn.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="occupancy-table">
                <thead>
                  <tr>
                    <th>Fornecedor / Operadora</th>
                    <th>Categoria</th>
                    <th>Contato</th>
                    <th>Cidade</th>
                    <th>Status</th>
                    <th className="text-right">Editar</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredForn.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <strong className="text-xs text-slate-100">
                          {f.nome_fantasia || f.razao_social_ou_nome}
                        </strong>
                        <small>{f.razao_social_ou_nome} · {f.documento_mascarado || f.tipo_pessoa}</small>
                      </td>
                      <td className="text-xs text-slate-300">{f.categoria || '—'}</td>
                      <td className="text-xs text-slate-300">
                        <div>{f.telefone_principal || '—'}</div>
                        <small>{f.email || ''}</small>
                      </td>
                      <td className="text-xs text-slate-300">{f.cidade_uf || '—'}</td>
                      <td className="text-xs text-emerald-300">{f.status}</td>
                      <td className="text-right">
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setFornForm({
                                id: f.id,
                                razao_social_ou_nome: f.razao_social_ou_nome,
                                nome_fantasia: f.nome_fantasia || '',
                                tipo_pessoa: f.tipo_pessoa,
                                categoria: f.categoria || 'OPERADORA',
                                telefone_principal: f.telefone_principal || '',
                                email: f.email || '',
                                cidade_uf: f.cidade_uf || '',
                                observacoes: f.observacoes || '',
                                status: f.status === 'INATIVO' ? 'INATIVO' : 'ATIVO',
                              });
                              setFormErr(null);
                              setFornOpen(true);
                            }}
                          >
                            <Pencil size={13} />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <Building2 />
              <h3>Nenhum fornecedor cadastrado.</h3>
              <p>Cadastre transportadoras, operadoras, hotéis, companhias aéreas e guias.</p>
            </div>
          )
        ) : tab === 'veiculos' ? (
          filteredVeic.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="occupancy-table">
                <thead>
                  <tr>
                    <th>Veículo</th>
                    <th>Tipo</th>
                    <th>Capacidade / Assentos</th>
                    <th>Fornecedor</th>
                    <th>Status</th>
                    <th className="text-right">Editar</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVeic.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong className="text-xs text-slate-100">{v.nome_identificacao}</strong>
                        <small>{v.codigo_modelo || 'Sem código'}</small>
                      </td>
                      <td className="text-xs text-slate-300">{v.tipo_transporte}</td>
                      <td className="text-xs tabular-nums text-slate-300">
                        {v.capacidade_legal_passageiros} legais · {v.qtd_assentos_fisicos_passageiros} assentos
                      </td>
                      <td className="text-xs text-slate-300">{v.fornecedor_nome || 'Próprio / Avulso'}</td>
                      <td className="text-xs text-emerald-300">{v.status}</td>
                      <td className="text-right">
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setVeicForm({
                                id: v.id,
                                id_fornecedor: v.id_fornecedor || '',
                                codigo_modelo: v.codigo_modelo || '',
                                nome_identificacao: v.nome_identificacao,
                                tipo_transporte: v.tipo_transporte,
                                capacidade_legal_passageiros: v.capacidade_legal_passageiros,
                                qtd_assentos_fisicos_passageiros: v.qtd_assentos_fisicos_passageiros,
                                qtd_assentos_tripulacao_cabine: v.qtd_assentos_tripulacao_cabine ?? 1,
                                qtd_andares: v.qtd_andares ?? 1,
                                possui_ar_condicionado: Boolean(v.possui_ar_condicionado),
                                possui_sanitario: Boolean(v.possui_sanitario),
                                possui_wifi: Boolean(v.possui_wifi),
                                status: (v.status as SalvarVeiculoPayload['status']) || 'ATIVO',
                              });
                              setFormErr(null);
                              setVeicOpen(true);
                            }}
                          >
                            <Pencil size={13} />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <Bus />
              <h3>Nenhum veículo cadastrado.</h3>
              <p>Cadastre ônibus, vans ou micro-ônibus para vincular às excursões.</p>
            </div>
          )
        ) : filteredPontos.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="occupancy-table">
              <thead>
                <tr>
                  <th>Ponto de embarque</th>
                  <th>Cidade / UF</th>
                  <th>Endereço e referência</th>
                  <th>Status</th>
                  <th className="text-right">Editar</th>
                </tr>
              </thead>
              <tbody>
                {filteredPontos.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong className="text-xs text-slate-100">{p.nome_ponto}</strong>
                    </td>
                    <td className="text-xs text-slate-300">
                      {p.cidade} / {p.uf}
                    </td>
                    <td className="text-xs text-slate-300">
                      <div>{p.endereco_completo || '—'}</div>
                      <small>{p.ponto_referencia || ''}</small>
                    </td>
                    <td className="text-xs text-emerald-300">{p.status}</td>
                    <td className="text-right">
                      {canWrite && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setPtForm({
                              id: p.id,
                              nome_ponto: p.nome_ponto,
                              cidade: p.cidade,
                              uf: p.uf,
                              endereco_completo: p.endereco_completo || '',
                              ponto_referencia: p.ponto_referencia || '',
                              link_mapa: p.link_mapa || '',
                              status: p.status === 'INATIVO' ? 'INATIVO' : 'ATIVO',
                            });
                            setFormErr(null);
                            setPtOpen(true);
                          }}
                        >
                          <Pencil size={13} />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <MapPin />
            <h3>Nenhum ponto de embarque cadastrado.</h3>
            <p>Cadastre terminais e pontos de encontro para montar roteiros rapidamente.</p>
          </div>
        )}
      </section>

      {/* Modal Fornecedor */}
      <Dialog open={fornOpen} onOpenChange={setFornOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>{fornForm.id ? 'Editar fornecedor' : 'Novo fornecedor / operadora'}</DialogTitle>
          <DialogDescription>Parceiros comerciais de transporte, hospedagem, aéreo ou receptivo.</DialogDescription>
          <form onSubmit={(e) => void submitForn(e)} className="space-y-3">
            {formErr && <div className="text-xs text-rose-300 bg-rose-500/10 p-2 rounded">{formErr}</div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Razão social ou nome *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={fornForm.razao_social_ou_nome}
                  onChange={(e) => setFornForm({ ...fornForm, razao_social_ou_nome: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Nome fantasia</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={fornForm.nome_fantasia || ''}
                  onChange={(e) => setFornForm({ ...fornForm, nome_fantasia: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Categoria</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={fornForm.categoria || 'OPERADORA'}
                  onChange={(e) => setFornForm({ ...fornForm, categoria: e.target.value })}
                >
                  <option value="OPERADORA">Operadora</option>
                  <option value="TRANSPORTE">Transporte / Viação</option>
                  <option value="HOSPEDAGEM">Hotel / Pousada / Resort</option>
                  <option value="AEREO">Companhia / Consolidadora Aérea</option>
                  <option value="RECEPTIVO">Receptivo / Guia / Passeios</option>
                  <option value="SEGURO">Seguro Viagem</option>
                  <option value="OUTRO">Outro</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Telefone / WhatsApp</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={fornForm.telefone_principal || ''}
                  onChange={(e) => setFornForm({ ...fornForm, telefone_principal: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Cidade / UF</span>
                <CityAutocomplete
                  valueFormat="city_uf"
                  placeholder="Ex.: São Paulo/SP"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={fornForm.cidade_uf || ''}
                  onChange={(val) => setFornForm({ ...fornForm, cidade_uf: val })}
                  onSelectCity={(city) =>
                    setFornForm({ ...fornForm, cidade_uf: `${city.nome}/${city.uf}` })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Dados bancários / PIX</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={fornForm.dados_bancarios_pix || ''}
                  onChange={(e) => setFornForm({ ...fornForm, dados_bancarios_pix: e.target.value })}
                />
              </label>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setFornOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 size={13} className="animate-spin" />}
                Salvar fornecedor
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Veículo */}
      <Dialog open={veicOpen} onOpenChange={setVeicOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>{veicForm.id ? 'Editar veículo' : 'Novo veículo'}</DialogTitle>
          <DialogDescription>Defina capacidade legal e quantidade física de poltronas.</DialogDescription>
          <form onSubmit={(e) => void submitVeic(e)} className="space-y-3">
            {formErr && <div className="text-xs text-rose-300 bg-rose-500/10 p-2 rounded">{formErr}</div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Identificação do veículo *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={veicForm.nome_identificacao}
                  onChange={(e) => setVeicForm({ ...veicForm, nome_identificacao: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Tipo de transporte</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={veicForm.tipo_transporte}
                  onChange={(e) => setVeicForm({ ...veicForm, tipo_transporte: e.target.value })}
                >
                  <option value="ONIBUS_EXECUTIVO">Ônibus Executivo</option>
                  <option value="ONIBUS_SEMI_LEITO">Ônibus Semi-Leito</option>
                  <option value="ONIBUS_LEITO">Ônibus Leito</option>
                  <option value="DOUBLE_DECKER">Double Decker</option>
                  <option value="MICRO_ONIBUS">Micro-ônibus</option>
                  <option value="VAN">Van</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Fornecedor / Viação</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={veicForm.id_fornecedor || ''}
                  onChange={(e) => setVeicForm({ ...veicForm, id_fornecedor: e.target.value })}
                >
                  <option value="">Frota própria / não vinculado</option>
                  {fornecedores.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome_fantasia || f.razao_social_ou_nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Capacidade legal</span>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={veicForm.capacidade_legal_passageiros}
                  onChange={(e) =>
                    setVeicForm({ ...veicForm, capacidade_legal_passageiros: Number(e.target.value) })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Assentos físicos</span>
                <input
                  type="number"
                  min={1}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={veicForm.qtd_assentos_fisicos_passageiros}
                  onChange={(e) =>
                    setVeicForm({ ...veicForm, qtd_assentos_fisicos_passageiros: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setVeicOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 size={13} className="animate-spin" />}
                Salvar veículo
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Ponto de Embarque */}
      <Dialog open={ptOpen} onOpenChange={setPtOpen}>
        <DialogContent className="max-w-lg">
          <DialogTitle>{ptForm.id ? 'Editar ponto' : 'Novo ponto de embarque'}</DialogTitle>
          <DialogDescription>Terminal rodoviário, praça ou local fixo de embarque.</DialogDescription>
          <form onSubmit={(e) => void submitPt(e)} className="space-y-3">
            {formErr && <div className="text-xs text-rose-300 bg-rose-500/10 p-2 rounded">{formErr}</div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Nome do ponto *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={ptForm.nome_ponto}
                  onChange={(e) => setPtForm({ ...ptForm, nome_ponto: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Cidade *</span>
                <CityAutocomplete
                  required
                  placeholder="Ex.: Presidente Prudente"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={ptForm.cidade}
                  ufValue={ptForm.uf}
                  onChange={(val) => setPtForm({ ...ptForm, cidade: val })}
                  onSelectCity={(city) =>
                    setPtForm({ ...ptForm, cidade: city.nome, uf: city.uf })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>UF *</span>
                <input
                  required
                  maxLength={2}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100 uppercase"
                  value={ptForm.uf}
                  onChange={(e) => setPtForm({ ...ptForm, uf: e.target.value.toUpperCase() })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Endereço completo</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={ptForm.endereco_completo || ''}
                  onChange={(e) => setPtForm({ ...ptForm, endereco_completo: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Ponto de referência</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={ptForm.ponto_referencia || ''}
                  onChange={(e) => setPtForm({ ...ptForm, ponto_referencia: e.target.value })}
                />
              </label>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setPtOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 size={13} className="animate-spin" />}
                Salvar ponto
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
