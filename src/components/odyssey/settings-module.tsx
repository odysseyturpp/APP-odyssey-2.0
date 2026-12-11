import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { hasPermission, odysseyClient } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ConfiguracaoSistema,
  LegacyImportReport,
  LegacySheetTabName,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { UsersModule } from './users-module';

interface SettingsModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
  onRequestLogin?: () => void;
  onCurrentUserUpdated?: () => void | Promise<void>;
}

const AGENCY_KEYS = [
  'agencia_nome_fantasia',
  'agencia_razao_social',
  'agencia_cnpj',
  'agencia_whatsapp',
  'agencia_email',
  'agencia_cidade_uf',
] as const;

const PARAM_KEYS = [
  'prazo_validade_pre_reserva_horas',
  'percentual_sinal_padrao',
  'sessao_duracao_horas',
  'retencao_dados_pessoais_dias',
  'janela_acesso_sensivel_antes_dias',
  'expurgo_observacao_sensivel_apos_dias',
] as const;

const LEGACY_TABS: Array<{ value: LegacySheetTabName; label: string }> = [
  { value: 'CLIENTES', label: 'CLIENTES → clientes' },
  { value: 'PASSAGEIROS', label: 'PASSAGEIROS → passageiros' },
  { value: 'FORNECEDORES', label: 'FORNECEDORES → fornecedores' },
  { value: 'VEICULOS', label: 'VEICULOS → veiculos' },
  { value: 'PONTOS_EMBARQUE', label: 'PONTOS_EMBARQUE → pontos_embarque' },
  { value: 'EXCURSOES', label: 'EXCURSOES → excursoes' },
  { value: 'ASSENTOS', label: 'ASSENTOS → assentos' },
  { value: 'RESERVAS', label: 'RESERVAS → reservas' },
  { value: 'RESERVA_PASSAGEIROS', label: 'RESERVA_PASSAGEIROS → reserva_passageiros' },
  { value: 'PAGAMENTOS', label: 'PAGAMENTOS → pagamentos' },
  { value: 'PARCELAS', label: 'PARCELAS → parcelas' },
  { value: 'DESPESAS', label: 'DESPESAS → despesas' },
  { value: 'PRODUTOS', label: 'PRODUTOS → produtos' },
  { value: 'CRM_LEADS', label: 'CRM_LEADS → crm_leads' },
  { value: 'COTACOES', label: 'COTACOES → cotacoes' },
  { value: 'VENDAS_INTERMEDIADAS', label: 'VENDAS_INTERMEDIADAS → vendas' },
  { value: 'LANCAMENTOS_FINANCEIROS', label: 'LANCAMENTOS_FINANCEIROS → lancamentos_financeiros' },
  { value: 'USUARIOS', label: 'USUARIOS → usuarios' },
  { value: 'CONFIGURACOES', label: 'CONFIGURACOES → configuracoes' },
];

function downloadJsonFile(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SettingsModule({
  user,
  onBackToDashboard,
  onRequestLogin,
  onCurrentUserUpdated,
}: SettingsModuleProps) {
  const isAdmin = hasPermission(user, '*');
  const [tab, setTab] = useState<
    'agencia' | 'financeiro' | 'parametros' | 'usuarios' | 'auditoria' | 'importacao'
  >('agencia');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [configMap, setConfigMap] = useState<Record<string, ConfiguracaoSistema>>({});
  const [agencyValues, setAgencyValues] = useState<Record<string, string>>({});
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [categorias, setCategorias] = useState<string[]>([]);
  const [formasPagamento, setFormasPagamento] = useState<string[]>([]);
  const [newCategoria, setNewCategoria] = useState('');
  const [newForma, setNewForma] = useState('');

  // Maintenance / Audit / Backup output
  const [maintenanceOutput, setMaintenanceOutput] = useState<{
    titulo: string;
    payload: Record<string, unknown>;
  } | null>(null);
  const [lastBackupSnapshot, setLastBackupSnapshot] = useState<Record<string, unknown> | null>(null);
  const [runningMaint, setRunningMaint] = useState<string | null>(null);

  // Restore backup state
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoreConfirmProd, setRestoreConfirmProd] = useState(false);

  // Legacy Google Sheets Importer state
  const [importMode, setImportMode] = useState<'json' | 'csv'>('json');
  const [importCsvTab, setImportCsvTab] = useState<LegacySheetTabName>('CLIENTES');
  const [importContent, setImportContent] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importReport, setImportReport] = useState<LegacyImportReport | null>(null);
  const [runningImport, setRunningImport] = useState<'dryrun' | 'execute' | null>(null);

  // LGPD Anonymization form
  const [anonEntidade, setAnonEntidade] = useState<'CLIENTES' | 'PASSAGEIROS'>('CLIENTES');
  const [anonId, setAnonId] = useState('');
  const [anonMotivo, setAnonMotivo] = useState('');

  const loadConfigs = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await odysseyClient.listarConfiguracoes();
      const map: Record<string, ConfiguracaoSistema> = {};
      (Array.isArray(list) ? list : []).forEach((c) => {
        map[c.chave] = c;
      });
      setConfigMap(map);

      const nextAgency: Record<string, string> = {};
      AGENCY_KEYS.forEach((k) => {
        nextAgency[k] = map[k]?.valor ?? '';
      });
      setAgencyValues(nextAgency);

      const nextParams: Record<string, string> = {};
      PARAM_KEYS.forEach((k) => {
        nextParams[k] = map[k]?.valor ?? '';
      });
      setParamValues(nextParams);

      try {
        const cats = JSON.parse(map.categorias_financeiras_json?.valor || '[]');
        setCategorias(Array.isArray(cats) ? cats.map(String) : []);
      } catch {
        setCategorias([]);
      }
      try {
        const fps = JSON.parse(map.formas_pagamento_json?.valor || '[]');
        setFormasPagamento(Array.isArray(fps) ? fps.map(String) : []);
      } catch {
        setFormasPagamento([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar configurações.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadConfigs();
  }, [loadConfigs]);

  const handleSaveGroup = async (
    e: FormEvent,
    keys: readonly string[],
    values: Record<string, string>,
    successLabel: string
  ) => {
    e.preventDefault();
    if (!isAdmin || saving) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      for (const chave of keys) {
        const currentVal = configMap[chave]?.valor ?? '';
        const nextVal = values[chave] ?? '';
        if (nextVal !== currentVal) {
          await odysseyClient.atualizarConfiguracao({
            chave,
            valor: nextVal,
            motivo: 'Atualização via tela de Configurações',
          });
        }
      }
      await loadConfigs();
      setFeedback(successLabel);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar configurações.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveJsonConfig = async (
    chave: 'categorias_financeiras_json' | 'formas_pagamento_json',
    items: string[],
    label: string
  ) => {
    if (!isAdmin || saving) return;
    setSaving(true);
    setError(null);
    try {
      await odysseyClient.atualizarConfiguracao({
        chave,
        valor: JSON.stringify(items),
        motivo: `Atualização de ${label}`,
      });
      await loadConfigs();
      setFeedback(`${label} salvo com sucesso no Cloud Firestore.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar lista configurada.');
    } finally {
      setSaving(false);
    }
  };

  const runMaintenanceAction = async (
    key: string,
    titulo: string,
    fn: () => Promise<Record<string, unknown>>
  ) => {
    setRunningMaint(key);
    setError(null);
    setFeedback(null);
    try {
      const payload = await fn();
      setMaintenanceOutput({ titulo, payload });
      setFeedback(`${titulo} concluído com sucesso.`);
      return payload;
    } catch (err) {
      setError(err instanceof Error ? err.message : `Erro ao executar ${titulo}.`);
      return null;
    } finally {
      setRunningMaint(null);
    }
  };

  const handleBackupAndDownload = async () => {
    const snap = await runMaintenanceAction('backup', 'Backup completo do Cloud Firestore (JSON)', () =>
      odysseyClient.executarBackup()
    );
    if (snap) {
      setLastBackupSnapshot(snap);
      const today = new Date().toISOString().slice(0, 10);
      downloadJsonFile(`odyssey-backup-${today}.json`, snap);
    }
  };

  const handleBackupFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreFileName(file.name);
    const text = await file.text();
    setRestoreJsonText(text);
  };

  const handleRestoreBackup = async (modo: 'ISOLADO' | 'PRODUCAO') => {
    if (!restoreJsonText.trim()) {
      setError('Selecione ou cole o arquivo JSON de snapshot antes de restaurar.');
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(restoreJsonText) as Record<string, unknown>;
    } catch {
      setError('Conteúdo JSON do snapshot inválido.');
      return;
    }
    await runMaintenanceAction(
      modo === 'PRODUCAO' ? 'restore_prod' : 'restore_dry',
      modo === 'PRODUCAO'
        ? 'Restauração de snapshot no Cloud Firestore'
        : 'Validação (Dry-Run) de snapshot JSON',
      () =>
        odysseyClient.restaurarBackup({
          backup_json: parsed,
          modo,
          confirmar_sobrescrita_producao: modo === 'PRODUCAO' ? restoreConfirmProd : false,
          motivo: `Restauração via painel (${restoreFileName || 'JSON manual'})`,
        })
    );
  };

  const handleLegacyFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    setImportReport(null);
    const text = await file.text();
    setImportContent(text);
    if (file.name.toLowerCase().endsWith('.csv')) {
      setImportMode('csv');
    } else if (file.name.toLowerCase().endsWith('.json')) {
      setImportMode('json');
    }
  };

  const buildLegacyPayload = () => {
    if (!importContent.trim()) {
      throw new Error('Selecione um arquivo JSON/CSV ou cole o conteúdo exportado da planilha.');
    }
    if (importMode === 'csv') {
      return {
        csvTab: importCsvTab,
        csvText: importContent,
      };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(importContent);
    } catch {
      throw new Error('O conteúdo informado não é um JSON válido.');
    }
    return {
      jsonData: parsed,
    };
  };

  const handleLegacyDryRun = async () => {
    setError(null);
    setFeedback(null);
    setRunningImport('dryrun');
    try {
      const payload = buildLegacyPayload();
      const report = await odysseyClient.previewImportacaoPlanilhaLegada(payload);
      setImportReport(report);
      setFeedback(
        report.erros.length === 0
          ? `Dry-Run aprovado: ${report.total_registros_lidos} registro(s) prontos para importação.`
          : `Dry-Run concluído com ${report.erros.length} erro(s) de validação.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao validar arquivo legado.');
    } finally {
      setRunningImport(null);
    }
  };

  const handleLegacyExecute = async () => {
    setError(null);
    setFeedback(null);
    setRunningImport('execute');
    try {
      const payload = buildLegacyPayload();
      const report = await odysseyClient.importarPlanilhaLegada(payload);
      setImportReport(report);
      setFeedback(
        `Importação concluída: ${report.total_gravados} registro(s) gravados no Cloud Firestore.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar dados para o Firestore.');
    } finally {
      setRunningImport(null);
    }
  };

  const handleAnonimizar = async (e: FormEvent) => {
    e.preventDefault();
    if (!anonId.trim()) return;
    await runMaintenanceAction('anon', 'Anonimização LGPD', () =>
      odysseyClient.anonimizarTitular({
        tipo_entidade: anonEntidade,
        id_registro: anonId.trim(),
        motivo: anonMotivo.trim() || 'Solicitação do titular (LGPD)',
      })
    );
    setAnonId('');
    setAnonMotivo('');
  };

  if (!isAdmin) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">
              <Lock size={14} />
              ADMINISTRAÇÃO DO SISTEMA
            </div>
            <h1>Configurações</h1>
          </div>
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
        </div>
        <section className="content-band">
          <div className="empty-state">
            <Lock size={28} />
            <h3>Acesso restrito a Administradores</h3>
            <p>
              Somente Proprietário Master e Administradores podem alterar parâmetros institucionais, gerenciar usuários e executar auditoria/backup.
            </p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <Settings2 size={14} />
            PARÂMETROS INSTITUCIONAIS E GOVERNANÇA
          </div>
          <h1>Configurações</h1>
          <p>
            Configure dados da agência, categorias financeiras, regras operacionais, LGPD, usuários, auditoria e backup.
          </p>
        </div>
        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
          <Button variant="outline" onClick={() => void loadConfigs()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} />
            Recarregar
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100"
        >
          <span>{feedback}</span>
          <button
            type="button"
            className="text-xs underline text-emerald-300 cursor-pointer"
            onClick={() => setFeedback(null)}
          >
            Dispensar
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        <Button
          type="button"
          size="sm"
          variant={tab === 'agencia' ? 'default' : 'outline'}
          onClick={() => setTab('agencia')}
        >
          <Building2 size={14} />
          Dados da Agência
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'financeiro' ? 'default' : 'outline'}
          onClick={() => setTab('financeiro')}
        >
          <Tag size={14} />
          Categorias & Pagamentos
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'parametros' ? 'default' : 'outline'}
          onClick={() => setTab('parametros')}
        >
          <ShieldAlert size={14} />
          Parâmetros & LGPD
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'usuarios' ? 'default' : 'outline'}
          onClick={() => setTab('usuarios')}
        >
          <Users size={14} />
          Usuários & Permissões
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'auditoria' ? 'default' : 'outline'}
          onClick={() => setTab('auditoria')}
        >
          <DatabaseBackup size={14} />
          Auditoria & Backup
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'importacao' ? 'default' : 'outline'}
          onClick={() => setTab('importacao')}
        >
          <FileSpreadsheet size={14} />
          Importar Planilha Legada
        </Button>
      </div>

      {loading && tab !== 'usuarios' && tab !== 'importacao' ? (
        <section className="content-band">
          <div className="empty-state">
            <Loader2 size={28} className="animate-spin" />
            <h3>Carregando parâmetros...</h3>
          </div>
        </section>
      ) : (
        <>
          {tab === 'agencia' && (
            <section className="content-band">
              <form
                onSubmit={(e) =>
                  void handleSaveGroup(
                    e,
                    AGENCY_KEYS,
                    agencyValues,
                    'Dados institucionais da agência salvos com sucesso.'
                  )
                }
                className="space-y-4 max-w-2xl"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {AGENCY_KEYS.map((chave) => (
                    <div key={chave}>
                      <label className="block text-xs font-medium text-slate-200 mb-1">
                        {chave.replace('agencia_', '').replace(/_/g, ' ').toUpperCase()}
                      </label>
                      <input
                        type="text"
                        value={agencyValues[chave] ?? ''}
                        onChange={(e) =>
                          setAgencyValues((v) => ({ ...v, [chave]: e.target.value }))
                        }
                        placeholder={configMap[chave]?.descricao || ''}
                        className="w-full min-h-10 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                      />
                    </div>
                  ))}
                </div>
                <Button type="submit" disabled={saving}>
                  <Save size={14} />
                  {saving ? 'Salvando...' : 'Salvar dados da agência'}
                </Button>
              </form>
            </section>
          )}

          {tab === 'financeiro' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="content-band space-y-3">
                <h2 className="text-sm font-semibold text-slate-100">
                  Categorias financeiras
                </h2>
                <ul className="divide-y divide-white/10 text-xs">
                  {categorias.map((cat) => (
                    <li key={cat} className="py-2 flex items-center justify-between">
                      <span>{cat}</span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          setCategorias((prev) => prev.filter((item) => item !== cat))
                        }
                        aria-label={`Remover ${cat}`}
                      >
                        <Trash2 size={13} className="text-red-400" />
                      </Button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCategoria}
                    onChange={(e) => setNewCategoria(e.target.value)}
                    placeholder="Nova categoria..."
                    className="flex-1 min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const clean = newCategoria.trim();
                      if (clean && !categorias.includes(clean)) {
                        setCategorias((prev) => [...prev, clean]);
                        setNewCategoria('');
                      }
                    }}
                  >
                    <Plus size={13} />
                    Adicionar
                  </Button>
                </div>
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void handleSaveJsonConfig(
                      'categorias_financeiras_json',
                      categorias,
                      'Categorias financeiras'
                    )
                  }
                >
                  <Save size={14} />
                  Salvar categorias
                </Button>
              </section>

              <section className="content-band space-y-3">
                <h2 className="text-sm font-semibold text-slate-100">
                  Formas de pagamento habilitadas
                </h2>
                <ul className="divide-y divide-white/10 text-xs">
                  {formasPagamento.map((fp) => (
                    <li key={fp} className="py-2 flex items-center justify-between">
                      <span>{fp}</span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          setFormasPagamento((prev) => prev.filter((item) => item !== fp))
                        }
                        aria-label={`Remover ${fp}`}
                      >
                        <Trash2 size={13} className="text-red-400" />
                      </Button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newForma}
                    onChange={(e) => setNewForma(e.target.value)}
                    placeholder="Nova forma (ex.: LINK_PAGAMENTO)"
                    className="flex-1 min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const clean = newForma.trim().toUpperCase();
                      if (clean && !formasPagamento.includes(clean)) {
                        setFormasPagamento((prev) => [...prev, clean]);
                        setNewForma('');
                      }
                    }}
                  >
                    <Plus size={13} />
                    Adicionar
                  </Button>
                </div>
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void handleSaveJsonConfig(
                      'formas_pagamento_json',
                      formasPagamento,
                      'Formas de pagamento'
                    )
                  }
                >
                  <Save size={14} />
                  Salvar formas de pagamento
                </Button>
              </section>
            </div>
          )}

          {tab === 'parametros' && (
            <div className="space-y-4">
              <section className="content-band">
                <form
                  onSubmit={(e) =>
                    void handleSaveGroup(
                      e,
                      PARAM_KEYS,
                      paramValues,
                      'Parâmetros operacionais e LGPD salvos.'
                    )
                  }
                  className="space-y-4 max-w-3xl"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {PARAM_KEYS.map((chave) => (
                      <div key={chave}>
                        <label className="block text-xs font-medium text-slate-200 mb-1">
                          {chave.replace(/_/g, ' ')}
                        </label>
                        <input
                          type="number"
                          value={paramValues[chave] ?? ''}
                          onChange={(e) =>
                            setParamValues((v) => ({ ...v, [chave]: e.target.value }))
                          }
                          className="w-full min-h-10 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100 tabular-nums"
                        />
                        {configMap[chave]?.descricao && (
                          <small className="text-[11px] text-slate-400">
                            {configMap[chave].descricao}
                          </small>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={saving}>
                      <Save size={14} />
                      {saving ? 'Salvando...' : 'Salvar parâmetros'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={runningMaint !== null}
                      onClick={() =>
                        void runMaintenanceAction('lgpd', 'Manutenção de expurgo LGPD', () =>
                          odysseyClient.executarManutencaoLgpd()
                        )
                      }
                    >
                      <ShieldCheck size={14} />
                      {runningMaint === 'lgpd' ? 'Executando...' : 'Executar manutenção LGPD'}
                    </Button>
                  </div>
                </form>
              </section>

              <section className="content-band space-y-3 max-w-2xl">
                <h2 className="text-sm font-semibold text-slate-100">
                  Anonimização de titular (LGPD)
                </h2>
                <p className="text-xs text-slate-400">
                  Anonimiza dados pessoais preservando a integridade contábil e fiscal dos contratos existentes.
                </p>
                <form onSubmit={handleAnonimizar} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={anonEntidade}
                    onChange={(e) =>
                      setAnonEntidade(e.target.value as 'CLIENTES' | 'PASSAGEIROS')
                    }
                    className="min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                  >
                    <option value="CLIENTES">Cliente (Cadastro Central)</option>
                    <option value="PASSAGEIROS">Passageiro</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={anonId}
                    onChange={(e) => setAnonId(e.target.value)}
                    placeholder="ID do registro *"
                    className="min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    value={anonMotivo}
                    onChange={(e) => setAnonMotivo(e.target.value)}
                    placeholder="Motivo / protocolo"
                    className="min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                  />
                  <Button type="submit" variant="outline" disabled={runningMaint !== null}>
                    Confirmar anonimização
                  </Button>
                </form>
              </section>
            </div>
          )}

          {tab === 'usuarios' && (
            <section className="content-band">
              <UsersModule
                embedded
                user={user}
                onBackToDashboard={onBackToDashboard}
                onRequestLogin={onRequestLogin}
                onCurrentUserUpdated={onCurrentUserUpdated}
              />
            </section>
          )}

          {tab === 'auditoria' && (
            <div className="space-y-4">
              <section className="content-band space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={runningMaint !== null}
                    onClick={() =>
                      void runMaintenanceAction('audit', 'Verificação de integridade da auditoria', () =>
                        odysseyClient.verificarIntegridadeAuditoria()
                      )
                    }
                  >
                    <ShieldCheck size={14} />
                    Verificar integridade da auditoria
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={runningMaint !== null}
                    onClick={() =>
                      void runMaintenanceAction('reconcile', 'Reconciliação do sistema', () =>
                        odysseyClient.reconciliarSistema()
                      )
                    }
                  >
                    <RefreshCw size={14} />
                    Reconciliar sistema
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={runningMaint !== null}
                    onClick={() =>
                      void runMaintenanceAction('recover', 'Recuperação de operações pendentes', () =>
                        odysseyClient.recuperarOperacoesPendentes()
                      )
                    }
                  >
                    Recuperar pendentes
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={runningMaint !== null}
                    onClick={() =>
                      void runMaintenanceAction('expire', 'Expiração de pré-reservas vencidas', () =>
                        odysseyClient.expirarPreReservasVencidas()
                      )
                    }
                  >
                    Expirar pré-reservas vencidas
                  </Button>
                  <Button
                    type="button"
                    disabled={runningMaint !== null}
                    onClick={() => void handleBackupAndDownload()}
                  >
                    <DatabaseBackup size={14} />
                    {runningMaint === 'backup' ? 'Gerando...' : 'Gerar & Baixar Backup (JSON)'}
                  </Button>
                  {lastBackupSnapshot && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        downloadJsonFile(
                          `odyssey-backup-${new Date().toISOString().slice(0, 10)}.json`,
                          lastBackupSnapshot
                        )
                      }
                    >
                      <Download size={14} />
                      Baixar último snapshot
                    </Button>
                  )}
                </div>

                {maintenanceOutput && (
                  <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
                    <h3 className="text-xs font-semibold text-slate-100">
                      Resultado: {maintenanceOutput.titulo}
                    </h3>
                    <pre className="text-[11px] text-slate-300 overflow-x-auto whitespace-pre-wrap max-h-80">
                      {JSON.stringify(maintenanceOutput.payload, null, 2)}
                    </pre>
                  </div>
                )}
              </section>

              <section className="content-band space-y-3">
                <h2 className="text-sm font-semibold text-slate-100">
                  Restaurar Snapshot de Backup (JSON)
                </h2>
                <p className="text-xs text-slate-400">
                  Valide o checksum SHA-256 em modo isolado antes de aplicar sobrescrita controlada no Cloud Firestore. A coleção de auditoria permanece imutável.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-slate-100 cursor-pointer hover:bg-black/45">
                    <Upload size={14} />
                    <span>{restoreFileName || 'Selecionar arquivo .json de backup'}</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handleBackupFileSelected(e)}
                      className="sr-only"
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={restoreConfirmProd}
                      onChange={(e) => setRestoreConfirmProd(e.target.checked)}
                      className="rounded border-white/20"
                    />
                    Confirmar sobrescrita controlada em produção
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={restoreJsonText}
                  onChange={(e) => setRestoreJsonText(e.target.value)}
                  placeholder='Cole o JSON do snapshot ou selecione o arquivo acima...'
                  className="w-full rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-slate-100 font-mono"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={runningMaint !== null}
                    onClick={() => void handleRestoreBackup('ISOLADO')}
                  >
                    <ShieldCheck size={14} />
                    Validar Snapshot (Dry-Run)
                  </Button>
                  <Button
                    type="button"
                    disabled={runningMaint !== null || !restoreConfirmProd}
                    onClick={() => void handleRestoreBackup('PRODUCAO')}
                  >
                    <DatabaseBackup size={14} />
                    Restaurar para Cloud Firestore
                  </Button>
                </div>
              </section>
            </div>
          )}

          {tab === 'importacao' && (
            <section className="content-band space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Importador Legado de Planilhas (JSON / CSV → Cloud Firestore)
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Migre os dados históricos exportados do Google Sheets mantendo os IDs originais, convertendo valores monetários para centavos inteiros e validando referências sem sobrescrever registros sem pré-visualização.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={importMode === 'json' ? 'default' : 'outline'}
                  onClick={() => setImportMode('json')}
                >
                  JSON Consolidado (múltiplas abas)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={importMode === 'csv' ? 'default' : 'outline'}
                  onClick={() => setImportMode('csv')}
                >
                  CSV de Aba Única
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    Arquivo exportado (.json ou .csv)
                  </label>
                  <label className="flex items-center gap-2 min-h-10 rounded-xl border border-white/15 bg-black/30 px-3 text-xs text-slate-100 cursor-pointer hover:bg-black/45">
                    <Upload size={14} />
                    <span className="truncate">
                      {importFileName || 'Selecionar arquivo .json ou .csv...'}
                    </span>
                    <input
                      type="file"
                      accept=".json,.csv,application/json,text/csv"
                      onChange={(e) => void handleLegacyFileSelected(e)}
                      className="sr-only"
                    />
                  </label>
                </div>

                {importMode === 'csv' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-200 mb-1">
                      Aba de destino do CSV
                    </label>
                    <select
                      value={importCsvTab}
                      onChange={(e) => setImportCsvTab(e.target.value as LegacySheetTabName)}
                      className="w-full min-h-10 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                    >
                      {LEGACY_TABS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1">
                  Conteúdo para importação ({importMode.toUpperCase()})
                </label>
                <textarea
                  rows={6}
                  value={importContent}
                  onChange={(e) => {
                    setImportContent(e.target.value);
                    setImportReport(null);
                  }}
                  placeholder={
                    importMode === 'json'
                      ? '{"abas": {"CLIENTES": [...], "EXCURSOES": [...], "RESERVAS": [...]}}'
                      : 'id;nome_completo;cpf;telefone_whatsapp\nCLI-001;Maria Silva;123.456.789-00;(11) 99999-0000'
                  }
                  className="w-full rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-slate-100 font-mono"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={runningImport !== null || !importContent.trim()}
                  onClick={() => void handleLegacyDryRun()}
                >
                  <ShieldCheck size={14} />
                  {runningImport === 'dryrun' ? 'Validando...' : 'Validar (Dry-Run)'}
                </Button>
                <Button
                  type="button"
                  disabled={
                    runningImport !== null ||
                    !importContent.trim() ||
                    (importReport !== null && importReport.erros.length > 0)
                  }
                  onClick={() => void handleLegacyExecute()}
                >
                  <FileSpreadsheet size={14} />
                  {runningImport === 'execute' ? 'Importando...' : 'Importar para Firestore'}
                </Button>
              </div>

              {importReport && (
                <div className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      {importReport.erros.length === 0 ? (
                        <CheckCircle2 size={16} className="text-emerald-400" />
                      ) : (
                        <AlertTriangle size={16} className="text-amber-400" />
                      )}
                      <span>
                        Modo: {importReport.modo === 'DRY_RUN' ? 'Pré-validação (Dry-Run)' : 'Importação Gravada'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-slate-300 tabular-nums">
                      <span>Lidos: {importReport.total_registros_lidos}</span>
                      <span>Gravados: {importReport.total_gravados}</span>
                      <span>Erros: {importReport.erros.length}</span>
                      <span>Avisos: {importReport.avisos.length}</span>
                    </div>
                  </div>

                  {importReport.resumo_por_aba.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-white/10 text-slate-400">
                            <th className="py-2 pr-3">Aba</th>
                            <th className="py-2 pr-3">Coleção Firestore</th>
                            <th className="py-2 pr-3 text-right">Total</th>
                            <th className="py-2 pr-3 text-right">Novos</th>
                            <th className="py-2 pr-3 text-right">Atualizados</th>
                            <th className="py-2 text-right">Ignorados</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 text-slate-200 tabular-nums">
                          {importReport.resumo_por_aba.map((item) => (
                            <tr key={item.aba}>
                              <td className="py-2 pr-3 font-medium">{item.aba}</td>
                              <td className="py-2 pr-3 font-mono text-[11px] text-slate-300">
                                {item.colecao_destino}
                              </td>
                              <td className="py-2 pr-3 text-right">{item.total_linhas}</td>
                              <td className="py-2 pr-3 text-right text-emerald-300">{item.novos}</td>
                              <td className="py-2 pr-3 text-right text-sky-300">
                                {item.existentes_atualizados}
                              </td>
                              <td className="py-2 text-right text-amber-300">{item.ignorados}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {importReport.erros.length > 0 && (
                    <div className="rounded-lg border border-red-400/25 bg-red-500/10 p-3 space-y-1">
                      <h3 className="text-xs font-semibold text-red-200">
                        Erros bloqueantes ({importReport.erros.length})
                      </h3>
                      <ul className="text-[11px] text-red-100 space-y-1 max-h-44 overflow-y-auto">
                        {importReport.erros.map((err, idx) => (
                          <li key={idx}>
                            [{err.aba} · linha {err.linha}
                            {err.campo ? ` · ${err.campo}` : ''}] {err.mensagem}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {importReport.avisos.length > 0 && (
                    <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 p-3 space-y-1">
                      <h3 className="text-xs font-semibold text-amber-200">
                        Avisos ({importReport.avisos.length})
                      </h3>
                      <ul className="text-[11px] text-amber-100 space-y-1 max-h-40 overflow-y-auto">
                        {importReport.avisos.map((av, idx) => (
                          <li key={idx}>
                            [{av.aba} · linha {av.linha}
                            {av.campo ? ` · ${av.campo}` : ''}] {av.mensagem}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}

      <footer className="page-footer">
        <span>Odyssey Tur · Configurações e governança</span>
        <span>Persistência em CONFIGURACOES e AUDITORIA no Cloud Firestore</span>
      </footer>
    </main>
  );
}
