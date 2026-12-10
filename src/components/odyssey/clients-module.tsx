import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  Eye,
  FileSpreadsheet,
  Handshake,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Tickets,
  UserCheck,
  UserRound,
  Users,
} from 'lucide-react';
import { moneyExact, type SectionPath } from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ClienteRegistro,
  PassageiroRegistro,
  PessoaCentralDetalheResponse,
  SalvarClientePayload,
  SalvarPassageiroPayload,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { CityAutocomplete } from '../ui/city-autocomplete';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';

interface ClientsModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
  onNavigateSection?: (path: SectionPath) => void;
}

const DEFAULT_CLIENT_FORM: SalvarClientePayload = {
  nome_completo: '',
  cpf_numero: '',
  data_nascimento: '',
  telefone_whatsapp: '',
  email: '',
  cidade_uf: '',
  origem_contato: 'WHATSAPP',
  base_legal_tratamento: 'EXECUCAO_CONTRATO',
  consentimento_marketing: false,
  observacoes: '',
  status: 'ATIVO',
};

const DEFAULT_PAX_FORM: SalvarPassageiroPayload = {
  nome_completo: '',
  documento_tipo: 'RG',
  documento_numero: '',
  orgao_emissor: '',
  data_nascimento: '',
  telefone_contato: '',
  contato_emergencia_nome: '',
  contato_emergencia_telefone: '',
  observacao_sensivel_restrita: '',
  status: 'ATIVO',
};

export function ClientsModule({
  user,
  onBackToDashboard,
  onNavigateSection,
}: ClientsModuleProps) {
  const canReadCli = hasPermission(user, 'clientes:ler');
  const canWriteCli = hasPermission(user, 'clientes:escrever');
  const canReadPax = hasPermission(user, 'passageiros:ler');
  const canWritePax = hasPermission(user, 'passageiros:escrever');
  const canViewFin = hasPermission(user, 'financeiro:ler');

  const [tab, setTab] = useState<'clientes' | 'passageiros'>('clientes');
  const [clientes, setClientes] = useState<ClienteRegistro[]>([]);
  const [passageiros, setPassageiros] = useState<PassageiroRegistro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Form Cliente
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [clientForm, setClientForm] = useState<SalvarClientePayload>(DEFAULT_CLIENT_FORM);
  const [savingClient, setSavingClient] = useState(false);
  const [clientFormError, setClientFormError] = useState<string | null>(null);

  // Form Passageiro
  const [paxModalOpen, setPaxModalOpen] = useState(false);
  const [paxForm, setPaxForm] = useState<SalvarPassageiroPayload>(DEFAULT_PAX_FORM);
  const [savingPax, setSavingPax] = useState(false);
  const [paxFormError, setPaxFormError] = useState<string | null>(null);

  // Detalhe Pessoa 360
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<PessoaCentralDetalheResponse | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [linkingPax, setLinkingPax] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cliRows, paxRows] = await Promise.all([
        canReadCli ? odysseyClient.listarClientesDetalhado() : Promise.resolve([]),
        canReadPax ? odysseyClient.listarPassageirosDetalhado() : Promise.resolve([]),
      ]);
      setClientes(Array.isArray(cliRows) ? cliRows : []);
      setPassageiros(Array.isArray(paxRows) ? paxRows : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar cadastro central.');
    } finally {
      setLoading(false);
    }
  }, [canReadCli, canReadPax]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredClientes = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return clientes;
    return clientes.filter((c) =>
      `${c.nome_completo} ${c.telefone_whatsapp} ${c.cpf_mascarado || ''} ${c.cpf_numero || ''} ${c.email || ''} ${c.cidade_uf || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [clientes, search]);

  const filteredPassageiros = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return passageiros;
    return passageiros.filter((p) =>
      `${p.nome_completo} ${p.documento_mascarado || ''} ${p.documento_numero || ''} ${p.telefone_contato || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [passageiros, search]);

  const openPerson360 = async (idCliente: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await odysseyClient.detalharPessoaCentral(idCliente);
      setDetailData(res);
    } catch (e) {
      setDetailError(e instanceof Error ? e.message : 'Erro ao carregar histórico 360 da pessoa.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setClientFormError(null);
    const nomeCompleto = clientForm.nome_completo.trim();
    const whatsapp = clientForm.telefone_whatsapp.trim();
    const email = String(clientForm.email || '').trim().toLowerCase();

    const camposObrigatoriosAusentes = [
      !nomeCompleto ? 'Nome completo' : '',
      !whatsapp ? 'WhatsApp' : '',
    ].filter(Boolean);

    if (camposObrigatoriosAusentes.length > 0) {
      setClientFormError(
        `Preencha os campos obrigatórios: ${camposObrigatoriosAusentes.join(' e ')}.`
      );
      return;
    }

    if (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      setClientFormError('Informe um e-mail válido ou deixe o campo em branco.');
      return;
    }

    setSavingClient(true);
    try {
      await odysseyClient.salvarCliente({
        ...clientForm,
        nome_completo: nomeCompleto,
        telefone_whatsapp: whatsapp,
        email,
      });
      setClientModalOpen(false);
      setFeedback(clientForm.id ? 'Pessoa atualizada no cadastro central.' : 'Pessoa cadastrada na base central.');
      await loadData();
    } catch (err) {
      setClientFormError(err instanceof Error ? err.message : 'Falha ao salvar pessoa.');
    } finally {
      setSavingClient(false);
    }
  };

  const handleSavePax = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaxFormError(null);
    const docObrigatorio =
      paxForm.documento_tipo !== 'SEM_DOCUMENTO' &&
      paxForm.documento_tipo !== 'CERTIDAO_NASCIMENTO';
    if (!paxForm.nome_completo.trim() || (docObrigatorio && !String(paxForm.documento_numero || '').trim())) {
      setPaxFormError(
        docObrigatorio
          ? 'Nome completo e número do documento são obrigatórios.'
          : 'Nome completo é obrigatório.'
      );
      return;
    }
    setSavingPax(true);
    try {
      await odysseyClient.salvarPassageiro({
        ...paxForm,
        documento_numero: String(paxForm.documento_numero || '').trim(),
      });
      setPaxModalOpen(false);
      setFeedback('Passageiro salvo com sucesso.');
      await loadData();
    } catch (err) {
      setPaxFormError(err instanceof Error ? err.message : 'Falha ao salvar passageiro.');
    } finally {
      setSavingPax(false);
    }
  };

  const handleVincularPassageiro = async (idCliente: string) => {
    setLinkingPax(true);
    setDetailError(null);
    try {
      await odysseyClient.vincularOuCriarPassageiroDePessoa({ id_cliente: idCliente });
      await openPerson360(idCliente);
      await loadData();
      setFeedback('Perfil de passageiro habilitado sem duplicar o cadastro central.');
    } catch (err) {
      setDetailError(
        err instanceof Error
          ? err.message
          : 'Informe o CPF no cadastro da pessoa ou cadastre um documento em Passageiros.'
      );
    } finally {
      setLinkingPax(false);
    }
  };

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">CADASTRO ÚNICO DE PESSOAS</div>
          <h1>Clientes e Passageiros</h1>
          <p>
            Cadastre uma pessoa uma única vez e reutilize em excursões, pacotes,
            CRM, cotações e listas de embarque.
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
          {tab === 'clientes' && canWriteCli && (
            <Button
              onClick={() => {
                setClientForm(DEFAULT_CLIENT_FORM);
                setClientFormError(null);
                setClientModalOpen(true);
              }}
            >
              <Plus size={15} />
              Nova pessoa
            </Button>
          )}
          {tab === 'passageiros' && canWritePax && (
            <Button
              onClick={() => {
                setPaxForm(DEFAULT_PAX_FORM);
                setPaxFormError(null);
                setPaxModalOpen(true);
              }}
            >
              <Plus size={15} />
              Novo passageiro
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-emerald-300 hover:text-white">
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-white/10 bg-slate-900/60 p-1">
          <button
            type="button"
            onClick={() => setTab('clientes')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'clientes'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <UserRound size={13} className="inline mr-1.5" />
            Cadastro Central ({clientes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('passageiros')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === 'passageiros'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Users size={13} className="inline mr-1.5" />
            Passageiros ANTT ({passageiros.length})
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            className="w-full rounded-xl border border-white/10 bg-slate-900/70 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            placeholder="Buscar por nome, documento, WhatsApp ou cidade..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <section className="content-band">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 size={16} className="animate-spin" />
            Carregando base de pessoas...
          </div>
        ) : tab === 'clientes' ? (
          filteredClientes.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="occupancy-table">
                <thead>
                  <tr>
                    <th>Pessoa / Contratante</th>
                    <th>CPF</th>
                    <th>WhatsApp & E-mail</th>
                    <th>Cidade / Origem</th>
                    <th>Status</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClientes.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong className="text-slate-100 text-xs">{c.nome_completo}</strong>
                        <small>{c.base_legal_tratamento || 'EXECUCAO_CONTRATO'}</small>
                      </td>
                      <td className="tabular-nums text-xs text-slate-300">
                        {c.cpf_numero || c.cpf_mascarado || '—'}
                      </td>
                      <td className="text-xs text-slate-300">
                        <div>{c.telefone_whatsapp}</div>
                        <small>{c.email || 'Sem e-mail'}</small>
                      </td>
                      <td className="text-xs text-slate-300">
                        <div>{c.cidade_uf || '—'}</div>
                        <small>{c.origem_contato || '—'}</small>
                      </td>
                      <td className="text-xs">
                        <span className={c.status === 'ATIVO' ? 'text-emerald-300' : 'text-amber-300'}>
                          {c.status}
                        </span>
                      </td>
                      <td className="text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openPerson360(c.id)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Eye size={12} />
                          Ficha 360°
                        </Button>
                        {canWriteCli && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setClientForm({
                                id: c.id,
                                nome_completo: c.nome_completo,
                                cpf_numero: c.cpf_numero || '',
                                data_nascimento: String(c.data_nascimento || '').slice(0, 10),
                                telefone_whatsapp: c.telefone_whatsapp,
                                email: c.email || '',
                                cidade_uf: c.cidade_uf || '',
                                origem_contato: c.origem_contato || 'WHATSAPP',
                                base_legal_tratamento: c.base_legal_tratamento || 'EXECUCAO_CONTRATO',
                                consentimento_marketing: Boolean(c.consentimento_marketing),
                                observacoes: c.observacoes || '',
                                status: (c.status as SalvarClientePayload['status']) || 'ATIVO',
                              });
                              setClientFormError(null);
                              setClientModalOpen(true);
                            }}
                            className="h-7 px-2 text-[11px]"
                          >
                            <Pencil size={12} />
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
              <UserRound />
              <h3>Nenhuma pessoa encontrada.</h3>
              <p>Cadastre o primeiro cliente para reutilizar em excursões, cotações e vendas.</p>
            </div>
          )
        ) : filteredPassageiros.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="occupancy-table">
              <thead>
                <tr>
                  <th>Passageiro</th>
                  <th>Documento</th>
                  <th>Contato de emergência</th>
                  <th>Observação embarque</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredPassageiros.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong className="text-slate-100 text-xs">{p.nome_completo}</strong>
                      <small>{p.telefone_contato || 'Sem telefone'}</small>
                    </td>
                    <td className="text-xs tabular-nums text-slate-300">
                      {p.documento_tipo}: {p.documento_numero || p.documento_mascarado || '—'}
                    </td>
                    <td className="text-xs text-slate-300">
                      {p.contato_emergencia_nome
                        ? `${p.contato_emergencia_nome} (${p.contato_emergencia_telefone || '—'})`
                        : '—'}
                    </td>
                    <td className="text-xs text-slate-300">
                      {p.observacao_sensivel_restrita || (p.possui_observacao_embarque ? 'Restrição protegida' : 'Nenhuma')}
                    </td>
                    <td className="text-right space-x-1.5 whitespace-nowrap">
                      {p.id_cliente_responsavel_padrao && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openPerson360(p.id_cliente_responsavel_padrao!)}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Eye size={12} />
                          Pessoa
                        </Button>
                      )}
                      {canWritePax && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setPaxForm({
                              id: p.id,
                              id_cliente_pessoa: p.id_cliente_pessoa || '',
                              id_cliente_responsavel_padrao: p.id_cliente_responsavel_padrao || '',
                              nome_completo: p.nome_completo,
                              documento_tipo: p.documento_tipo || 'RG',
                              documento_numero: p.documento_numero || '',
                              orgao_emissor: p.orgao_emissor || '',
                              data_nascimento: String(p.data_nascimento || '').slice(0, 10),
                              telefone_contato: p.telefone_contato || '',
                              contato_emergencia_nome: p.contato_emergencia_nome || '',
                              contato_emergencia_telefone: p.contato_emergencia_telefone || '',
                              observacao_sensivel_restrita: p.observacao_sensivel_restrita || '',
                              status: (p.status as SalvarPassageiroPayload['status']) || 'ATIVO',
                            });
                            setPaxFormError(null);
                            setPaxModalOpen(true);
                          }}
                          className="h-7 px-2 text-[11px]"
                        >
                          <Pencil size={12} />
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
            <Users />
            <h3>Nenhum passageiro encontrado.</h3>
            <p>Vincule passageiros diretamente pela Ficha 360° ou cadastre para manifesto ANTT.</p>
          </div>
        )}
      </section>

      {/* Modal Cadastro Cliente Central */}
      <Dialog open={clientModalOpen} onOpenChange={setClientModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>{clientForm.id ? 'Editar pessoa' : 'Nova pessoa no cadastro central'}</DialogTitle>
          <DialogDescription>
            Registro único reutilizável como contratante, passageiro, lead CRM e comprador.
          </DialogDescription>
          <form noValidate onSubmit={(e) => void handleSaveClient(e)} className="space-y-3">
            {clientFormError && (
              <div
                role="alert"
                aria-live="polite"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                {clientFormError}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Nome completo *</span>
                <input
                  aria-required="true"
                  aria-invalid={Boolean(clientFormError && !clientForm.nome_completo.trim())}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.nome_completo}
                  onChange={(e) => setClientForm({ ...clientForm, nome_completo: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>WhatsApp *</span>
                <input
                  aria-required="true"
                  aria-invalid={Boolean(clientFormError && !clientForm.telefone_whatsapp.trim())}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.telefone_whatsapp}
                  onChange={(e) => setClientForm({ ...clientForm, telefone_whatsapp: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>CPF</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.cpf_numero || ''}
                  onChange={(e) => setClientForm({ ...clientForm, cpf_numero: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>E-mail</span>
                <input
                  type="email"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.email || ''}
                  onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Data de nascimento</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.data_nascimento || ''}
                  onChange={(e) => setClientForm({ ...clientForm, data_nascimento: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Cidade / UF</span>
                <CityAutocomplete
                  valueFormat="city_uf"
                  placeholder="Ex.: Presidente Prudente/SP"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.cidade_uf || ''}
                  onChange={(val) => setClientForm({ ...clientForm, cidade_uf: val })}
                  onSelectCity={(city) =>
                    setClientForm({ ...clientForm, cidade_uf: `${city.nome}/${city.uf}` })
                  }
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Origem do contato</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.origem_contato || 'WHATSAPP'}
                  onChange={(e) => setClientForm({ ...clientForm, origem_contato: e.target.value })}
                >
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="INSTAGRAM">Instagram</option>
                  <option value="INDICACAO">Indicação</option>
                  <option value="SITE">Site</option>
                  <option value="PRESENCIAL">Presencial</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Observações</span>
                <textarea
                  rows={2}
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={clientForm.observacoes || ''}
                  onChange={(e) => setClientForm({ ...clientForm, observacoes: e.target.value })}
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(clientForm.consentimento_marketing)}
                onChange={(e) =>
                  setClientForm({ ...clientForm, consentimento_marketing: e.target.checked })
                }
              />
              Consentimento LGPD para envio de ofertas e roteiros
            </label>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setClientModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingClient}>
                {savingClient && <Loader2 size={14} className="animate-spin" />}
                Salvar cadastro
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Cadastro Passageiro ANTT */}
      <Dialog open={paxModalOpen} onOpenChange={setPaxModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>{paxForm.id ? 'Editar passageiro' : 'Novo passageiro (ANTT)'}</DialogTitle>
          <DialogDescription>
            Dados documentais obrigatórios para lista de embarque e manifesto rodoviário.
          </DialogDescription>
          <form onSubmit={(e) => void handleSavePax(e)} className="space-y-3">
            {paxFormError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {paxFormError}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Nome completo *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.nome_completo}
                  onChange={(e) => setPaxForm({ ...paxForm, nome_completo: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Tipo de documento *</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.documento_tipo}
                  onChange={(e) => setPaxForm({ ...paxForm, documento_tipo: e.target.value })}
                >
                  <option value="RG">RG</option>
                  <option value="CPF">CPF</option>
                  <option value="PASSAPORTE">Passaporte</option>
                  <option value="CERTIDAO_NASCIMENTO">Certidão de Nascimento</option>
                  <option value="SEM_DOCUMENTO">Sem documento</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>
                  Número do documento
                  {paxForm.documento_tipo !== 'SEM_DOCUMENTO' &&
                  paxForm.documento_tipo !== 'CERTIDAO_NASCIMENTO'
                    ? ' *'
                    : ' (opcional)'}
                </span>
                <input
                  required={
                    paxForm.documento_tipo !== 'SEM_DOCUMENTO' &&
                    paxForm.documento_tipo !== 'CERTIDAO_NASCIMENTO'
                  }
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.documento_numero || ''}
                  onChange={(e) => setPaxForm({ ...paxForm, documento_numero: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Órgão emissor</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.orgao_emissor || ''}
                  onChange={(e) => setPaxForm({ ...paxForm, orgao_emissor: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Telefone</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.telefone_contato || ''}
                  onChange={(e) => setPaxForm({ ...paxForm, telefone_contato: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Contato emergência (nome)</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.contato_emergencia_nome || ''}
                  onChange={(e) => setPaxForm({ ...paxForm, contato_emergencia_nome: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300">
                <span>Contato emergência (telefone)</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.contato_emergencia_telefone || ''}
                  onChange={(e) => setPaxForm({ ...paxForm, contato_emergencia_telefone: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs text-slate-300 sm:col-span-2">
                <span>Observação restrita / médica (expurgada pós-viagem)</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={paxForm.observacao_sensivel_restrita || ''}
                  onChange={(e) =>
                    setPaxForm({ ...paxForm, observacao_sensivel_restrita: e.target.value })
                  }
                />
              </label>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setPaxModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingPax}>
                {savingPax && <Loader2 size={14} className="animate-spin" />}
                Salvar passageiro
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Ficha 360 da Pessoa */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogTitle>Ficha 360° da Pessoa</DialogTitle>
          <DialogDescription>
            Histórico unificado em excursões, vendas intermediadas, CRM, cotações e perfil de passageiro.
          </DialogDescription>

          {detailLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 size={16} className="animate-spin" />
              Consolidando histórico da pessoa...
            </div>
          ) : detailError ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {detailError}
            </div>
          ) : detailData ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-100">
                    {detailData.pessoa.nome_completo}
                  </h3>
                  <p className="text-slate-400 mt-0.5">
                    {detailData.pessoa.telefone_whatsapp}
                    {detailData.pessoa.email ? ` · ${detailData.pessoa.email}` : ''}
                    {detailData.pessoa.cidade_uf ? ` · ${detailData.pessoa.cidade_uf}` : ''}
                  </p>
                  <p className="text-slate-400 mt-1 flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-emerald-400" />
                    CPF: {detailData.pessoa.cpf_numero || detailData.pessoa.cpf_mascarado || 'Não informado'}
                  </p>
                </div>

                {canViewFin && detailData.resumo.pode_ver_financeiro !== false && detailData.resumo.total_gasto !== null && (
                  <div className="flex flex-wrap gap-3 text-right">
                    <div>
                      <span className="text-[11px] text-slate-400 block">Total comprado</span>
                      <strong className="text-sm tabular-nums text-emerald-300">
                        {moneyExact(detailData.resumo.total_gasto)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">Saldo pendente</span>
                      <strong className="text-sm tabular-nums text-amber-300">
                        {moneyExact(detailData.resumo.saldo_pendente ?? 0)}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-slate-100 inline-flex items-center gap-1.5">
                      <UserCheck size={14} className="text-sky-400" />
                      Perfil próprio de Passageiro:
                    </strong>{' '}
                    {detailData.passageiro_proprio ? (
                      <span className="text-emerald-300">
                        {detailData.passageiro_proprio.documento_tipo}{' '}
                        {detailData.passageiro_proprio.documento_numero ||
                          detailData.passageiro_proprio.documento_mascarado ||
                          'Vinculado'}
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        Responsável financeiro ainda não habilitado como passageiro próprio
                      </span>
                    )}
                  </div>
                  {!detailData.passageiro_proprio && canWritePax && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={linkingPax}
                      onClick={() => void handleVincularPassageiro(detailData.pessoa.id)}
                    >
                      {linkingPax && <Loader2 size={12} className="animate-spin" />}
                      Habilitar como passageiro
                    </Button>
                  )}
                </div>

                {detailData.dependentes_vinculados &&
                  detailData.dependentes_vinculados.length > 0 && (
                    <div className="border-t border-white/10 pt-2 text-[11px] text-slate-300">
                      <span className="text-slate-400 font-medium">
                        Dependentes vinculados ({detailData.dependentes_vinculados.length}):
                      </span>{' '}
                      {detailData.dependentes_vinculados
                        .map(
                          (d) =>
                            `${d.nome_completo} (${d.documento_tipo}${
                              d.documento_numero || d.documento_mascarado
                                ? ` ${d.documento_numero || d.documento_mascarado}`
                                : ''
                            })`
                        )
                        .join(', ')}
                    </div>
                  )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                  <div className="font-medium text-slate-200 flex items-center gap-1.5">
                    <Bus size={14} className="text-sky-400" />
                    Excursões ({detailData.reservas.length})
                  </div>
                  {detailData.reservas.length > 0 ? (
                    detailData.reservas.map((r) => (
                      <div key={r.id} className="border-t border-white/5 pt-2 flex justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-100">{r.excursao_titulo || r.codigo_reserva}</div>
                          <div className="text-[11px] text-slate-400">
                            {r.papel}
                            {r.inclui_dependentes ? ' · Com dependentes' : ''} · {r.status}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-slate-100">{moneyExact(r.valor_total_liquido)}</div>
                          {canViewFin && r.saldo_devedor !== undefined && (
                            <div className="text-[11px] text-slate-400">Saldo {moneyExact(r.saldo_devedor)}</div>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-slate-500">Nenhuma participação em excursões.</p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                  <div className="font-medium text-slate-200 flex items-center gap-1.5">
                    <Tickets size={14} className="text-amber-400" />
                    Vendas Intermediadas ({detailData.vendas_intermediadas.length})
                  </div>
                  {detailData.vendas_intermediadas.length > 0 ? (
                    detailData.vendas_intermediadas.map((v) => (
                      <div key={v.id} className="border-t border-white/5 pt-2 flex justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-100">{v.titulo_pacote}</div>
                          <div className="text-[11px] text-slate-400">
                            {v.codigo_venda} · {v.papel} · {v.status}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-slate-100">{moneyExact(v.valor_venda_liquido)}</div>
                          {canViewFin && v.saldo_receber_cliente !== undefined && (
                            <div className="text-[11px] text-slate-400">Saldo {moneyExact(v.saldo_receber_cliente)}</div>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-slate-500">Nenhuma venda intermediada registrada.</p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                  <div className="font-medium text-slate-200 flex items-center gap-1.5">
                    <Handshake size={14} className="text-emerald-400" />
                    Oportunidades CRM ({detailData.leads.length})
                  </div>
                  {detailData.leads.length > 0 ? (
                    detailData.leads.map((l) => (
                      <div key={l.id} className="border-t border-white/5 pt-2 flex justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-100">{l.titulo_oportunidade}</div>
                          <div className="text-[11px] text-slate-400">{l.etapa_funil}</div>
                        </div>
                        <span className="tabular-nums text-slate-200">{moneyExact(l.valor_estimado)}</span>
                      </div>
                    ))
                  ) : (
                    <p className="text-slate-500">Nenhuma oportunidade CRM vinculada.</p>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                  <div className="font-medium text-slate-200 flex items-center gap-1.5">
                    <FileSpreadsheet size={14} className="text-purple-400" />
                    Cotações ({detailData.cotacoes.length})
                  </div>
                  {detailData.cotacoes.length > 0 ? (
                    detailData.cotacoes.map((c) => (
                      <div key={c.id} className="border-t border-white/5 pt-2 flex justify-between gap-2">
                        <div>
                          <div className="font-medium text-slate-100">{c.titulo}</div>
                          <div className="text-[11px] text-slate-400">{c.codigo_cotacao} · {c.destino}</div>
                        </div>
                        <span className="text-slate-200">{c.status}</span>
                      </div>
                    ))
                  ) : (
                    <p className="text-slate-500">Nenhuma cotação emitida.</p>
                  )}
                </div>
              </div>

              {onNavigateSection && (
                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-white/10">
                  <Button variant="outline" size="sm" onClick={() => onNavigateSection('/crm')}>
                    Abrir CRM
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => onNavigateSection('/cotacoes')}>
                    Nova cotação
                  </Button>
                  <Button size="sm" onClick={() => onNavigateSection('/vendas')}>
                    Ir para vendas e reservas
                  </Button>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  );
}
