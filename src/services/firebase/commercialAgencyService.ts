import {
  fromCentavos,
  roundPercent,
  toCentavos,
} from '../../lib/odyssey/money';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import {
  assertNonEmpty,
  cleanText,
  generateId,
  nextSequentialCode,
} from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyStore,
} from './storeAdapter';
import type {
  AlertaOperacional,
  AtualizarStatusVendaIntermediadaPayload,
  ConverterCotacaoEmVendaPayload,
  CotacaoOpcaoRegistro,
  CotacaoRegistro,
  CriarVendaIntermediadaPayload,
  CrmInteracaoRegistro,
  CrmLeadDetalheResponse,
  CrmLeadRegistro,
  CrmTarefaRegistro,
  DashboardResumoResponse,
  ExcluirProdutoResult,
  LancamentoFinanceiroRegistro,
  MoverEtapaLeadCrmPayload,
  PasseioInclusoRef,
  ProdutoFornecedorTarifaRegistro,
  ProdutoPacoteRegistro,
  RegistrarInteracaoCrmPayload,
  RelatorioConsolidadoResponse,
  SalvarCotacaoPayload,
  SalvarLeadCrmPayload,
  SalvarProdutoFornecedorTarifaPayload,
  SalvarProdutoPayload,
  SalvarTarefaCrmPayload,
  VendaIntermediadaDetalheResponse,
  VendaIntermediadaRegistro,
} from '../../types/odyssey';

interface ProdutoDoc {
  id: string;
  codigo_produto: string;
  titulo: string;
  categoria?: string;
  destino: string;
  uf_destino?: string;
  pais_destino?: string;
  duracao_dias?: number;
  duracao_noites?: number;
  regime_hospedagem?: string;
  descricao_resumida?: string;
  inclusos_texto?: string;
  nao_inclusos_texto?: string;
  texto_divulgacao_whatsapp?: string;
  preco_referencia_venda_centavos: number;
  custo_referencia_fornecedor_centavos?: number;
  id_fornecedor_principal?: string;
  passeios_inclusos?: PasseioInclusoRef[];
  status: 'ATIVO' | 'INATIVO';
  createdAt?: string;
  updatedAt?: string;
}

function sanitizePasseiosInclusos(
  list?: PasseioInclusoRef[]
): PasseioInclusoRef[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: PasseioInclusoRef[] = [];
  for (const item of list.slice(0, 50)) {
    const id = cleanText(item?.id, 128);
    const titulo = cleanText(item?.titulo, 180);
    if (!id || !titulo || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, titulo });
  }
  return out;
}

interface PacoteTarifaDoc {
  id: string;
  id_produto: string;
  id_fornecedor: string;
  titulo_tarifa: string;
  custo_neto_centavos?: number;
  preco_sugerido_centavos: number;
  condicoes_pagamento?: string;
  eh_principal?: boolean;
  updatedAt?: string;
}

interface CrmLeadDoc {
  id: string;
  codigo_oportunidade: string;
  id_cliente: string;
  titulo_oportunidade: string;
  tipo_interesse?: string;
  id_produto?: string;
  id_excursao?: string;
  destino_interesse?: string;
  data_prevista_viagem?: string;
  qtd_adultos?: number;
  qtd_criancas?: number;
  valor_estimado_centavos?: number;
  origem_lead?: string;
  etapa_funil: string;
  prioridade?: string;
  proximo_followup_em?: string;
  motivo_perda?: string;
  observacoes?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface CrmInteracaoDoc {
  id: string;
  id_lead: string;
  tipo_interacao: string;
  resumo: string;
  usuario_email?: string;
  data_hora?: string;
  createdAt?: string;
}

interface CrmTarefaDoc {
  id: string;
  id_lead?: string;
  id_cliente?: string;
  titulo: string;
  descricao?: string;
  data_vencimento?: string;
  prioridade?: string;
  concluida: boolean;
  concluida_em?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface CotacaoDoc {
  id: string;
  codigo_cotacao: string;
  id_cliente: string;
  id_lead?: string;
  titulo: string;
  destino: string;
  data_ida?: string;
  data_volta?: string;
  qtd_passageiros?: number;
  observacoes_comerciais?: string;
  validade_ate?: string;
  status: string;
  id_opcao_escolhida?: string;
  id_venda_convertida?: string;
  chave_idempotencia_conversao?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface CotacaoOpcaoDoc {
  id: string;
  id_cotacao: string;
  ordem?: number;
  titulo_opcao: string;
  id_produto?: string;
  id_fornecedor?: string;
  hospedagem_nome?: string;
  regime_hospedagem?: string;
  transporte_descricao?: string;
  custo_fornecedor_centavos?: number;
  taxa_adicional_centavos?: number;
  valor_venda_total_centavos: number;
  comissao_agencia_centavos?: number;
  margem_percentual?: number;
  selecionada?: boolean;
  observacoes?: string;
  updatedAt?: string;
}

interface VendaDoc {
  id: string;
  codigo_venda: string;
  id_cliente_comprador: string;
  id_fornecedor?: string;
  id_produto?: string;
  id_cotacao?: string;
  id_lead?: string;
  titulo_pacote: string;
  destino?: string;
  data_ida?: string;
  data_volta?: string;
  localizador_fornecedor?: string;
  qtd_passageiros?: number;
  valor_venda_bruto_centavos?: number;
  desconto_centavos?: number;
  valor_venda_liquido_centavos: number;
  custo_fornecedor_centavos?: number;
  comissao_agencia_centavos?: number;
  margem_percentual?: number;
  valor_recebido_cliente_centavos?: number;
  saldo_receber_cliente_centavos?: number;
  valor_repassado_fornecedor_centavos?: number;
  forma_recebimento_padrao?: string;
  status: 'AGUARDANDO_EMISSAO' | 'EMITIDA' | 'CONCLUIDA' | 'CANCELADA';
  chave_idempotencia?: string;
  observacoes?: string;
  createdAt?: string;
  updatedAt?: string;
}

function calcMarginPct(vendaCent: number, custoCent: number): number {
  if (vendaCent <= 0) return 0;
  return Math.max(0, roundPercent(((vendaCent - custoCent) / vendaCent) * 100));
}

function toTarifaDto(
  t: PacoteTarifaDoc,
  fornMap: Map<string, string>,
  canFinance: boolean
): ProdutoFornecedorTarifaRegistro {
  const preco = fromCentavos(t.preco_sugerido_centavos);
  const custo = fromCentavos(t.custo_neto_centavos ?? 0);
  const comissaoPct =
    t.preco_sugerido_centavos > 0
      ? roundPercent(
          ((t.preco_sugerido_centavos - (t.custo_neto_centavos ?? 0)) /
            t.preco_sugerido_centavos) *
            100
        )
      : 0;
  return {
    id: t.id,
    id_produto: t.id_produto,
    id_fornecedor: t.id_fornecedor,
    fornecedor_nome: fornMap.get(t.id_fornecedor) || '',
    titulo_tarifa: t.titulo_tarifa,
    custo_neto: canFinance ? custo : 0,
    preco_sugerido: preco,
    comissao_percentual: canFinance ? Math.max(0, comissaoPct) : 0,
    condicoes_pagamento: t.condicoes_pagamento || '',
    eh_principal: Boolean(t.eh_principal),
    status: 'ATIVO',
  };
}

function toProdutoDto(
  p: ProdutoDoc,
  fornMap: Map<string, string>,
  tarifas: PacoteTarifaDoc[],
  canFinance: boolean
): ProdutoPacoteRegistro {
  const venda = p.preco_referencia_venda_centavos;
  const custo = p.custo_referencia_fornecedor_centavos ?? 0;
  return {
    id: p.id,
    codigo_produto: p.codigo_produto,
    titulo: p.titulo,
    categoria: p.categoria || 'PACOTE',
    destino: p.destino,
    uf_destino: p.uf_destino || '',
    pais_destino: p.pais_destino || 'Brasil',
    duracao_dias: Number(p.duracao_dias ?? 1),
    duracao_noites: Number(p.duracao_noites ?? 0),
    regime_hospedagem: p.regime_hospedagem || 'NAO_APLICA',
    descricao_resumida: p.descricao_resumida || '',
    inclusos_texto: p.inclusos_texto || '',
    nao_inclusos_texto: p.nao_inclusos_texto || '',
    texto_divulgacao_whatsapp: p.texto_divulgacao_whatsapp || '',
    preco_referencia_venda: fromCentavos(venda),
    custo_referencia_fornecedor: canFinance ? fromCentavos(custo) : 0,
    margem_referencia_percentual: canFinance ? calcMarginPct(venda, custo) : 0,
    id_fornecedor_principal: p.id_fornecedor_principal || '',
    fornecedor_principal_nome: p.id_fornecedor_principal
      ? fornMap.get(p.id_fornecedor_principal) || ''
      : '',
    passeios_inclusos: Array.isArray(p.passeios_inclusos)
      ? p.passeios_inclusos
      : [],
    tarifas_fornecedores: tarifas.map((t) => toTarifaDto(t, fornMap, canFinance)),
    status: p.status,
  };
}

// ==================== PRODUTOS & TARIFAS ====================

export async function listarProdutos(
  store: OdysseyStore
): Promise<ProdutoPacoteRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'produtos:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const [produtos, pacotes, fornecedores] = await Promise.all([
    store.listDocs<ProdutoDoc>('produtos', { limitCount: 500 }),
    store.listDocs<PacoteTarifaDoc>('pacotes', { limitCount: 1000 }),
    store.listDocs<{ id: string; razao_social_ou_nome?: string; nome_fantasia?: string }>(
      'fornecedores',
      { limitCount: 500 }
    ),
  ]);

  const fornMap = new Map(
    fornecedores.map((f) => [
      f.id,
      f.nome_fantasia || f.razao_social_ou_nome || 'Fornecedor',
    ])
  );
  const pacByProd = new Map<string, PacoteTarifaDoc[]>();
  for (const pac of pacotes) {
    if (!pacByProd.has(pac.id_produto)) pacByProd.set(pac.id_produto, []);
    pacByProd.get(pac.id_produto)!.push(pac);
  }

  return produtos
    .map((p) => toProdutoDto(p, fornMap, pacByProd.get(p.id) || [], canFinance))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
}

export async function detalharProduto(
  store: OdysseyStore,
  id_produto: string
): Promise<ProdutoPacoteRegistro> {
  const { user } = await requireAuthenticatedActor(store, 'produtos:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');
  const prod = await store.getDoc<ProdutoDoc>('produtos', id_produto);
  if (!prod) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Produto não encontrado.');
  }
  const [pacotes, fornecedores] = await Promise.all([
    store.listDocs<PacoteTarifaDoc>('pacotes', {
      filters: [{ field: 'id_produto', op: '==', value: id_produto }],
      limitCount: 100,
    }),
    store.listDocs<{ id: string; razao_social_ou_nome?: string; nome_fantasia?: string }>(
      'fornecedores',
      { limitCount: 500 }
    ),
  ]);
  const fornMap = new Map(
    fornecedores.map((f) => [
      f.id,
      f.nome_fantasia || f.razao_social_ou_nome || 'Fornecedor',
    ])
  );
  return toProdutoDto(prod, fornMap, pacotes, canFinance);
}

export async function salvarProduto(
  store: OdysseyStore,
  payload: SalvarProdutoPayload
): Promise<ProdutoPacoteRegistro> {
  const { user, actor } = await requireAuthenticatedActor(
    store,
    'produtos:escrever'
  );
  const titulo = assertNonEmpty(payload.titulo, 'titulo');
  const destino = assertNonEmpty(payload.destino, 'destino');
  const existing = payload.id
    ? await store.getDoc<ProdutoDoc>('produtos', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Produto não encontrado.');
  }

  const id = existing ? existing.id : generateId('prd');
  const codigo =
    cleanText(payload.codigo_produto, 40) ||
    existing?.codigo_produto ||
    (await nextSequentialCode(store, null, 'produtos', 'PRD', 4));

  const precoCent =
    payload.preco_referencia_venda !== undefined
      ? toCentavos(payload.preco_referencia_venda)
      : existing?.preco_referencia_venda_centavos ?? 0;
  const custoCent =
    payload.custo_referencia_fornecedor !== undefined
      ? toCentavos(payload.custo_referencia_fornecedor)
      : existing?.custo_referencia_fornecedor_centavos ?? 0;

  const nowTs = store.serverTimestampValue();
  const mutableFields: Record<string, unknown> = {
    titulo: titulo.slice(0, 200),
    categoria: cleanText(payload.categoria, 60) || existing?.categoria || 'PACOTE',
    destino: destino.slice(0, 160),
    uf_destino: cleanText(payload.uf_destino ?? existing?.uf_destino, 10).toUpperCase(),
    pais_destino: cleanText(payload.pais_destino ?? existing?.pais_destino, 80) || 'Brasil',
    duracao_dias: Math.max(0, Math.round(Number(payload.duracao_dias ?? existing?.duracao_dias ?? 1))),
    duracao_noites: Math.max(0, Math.round(Number(payload.duracao_noites ?? existing?.duracao_noites ?? 0))),
    regime_hospedagem:
      cleanText(payload.regime_hospedagem, 60) ||
      existing?.regime_hospedagem ||
      'NAO_APLICA',
    descricao_resumida: cleanText(
      payload.descricao_resumida ?? existing?.descricao_resumida,
      1000
    ),
    inclusos_texto: cleanText(
      payload.inclusos_texto ?? existing?.inclusos_texto,
      2000
    ),
    nao_inclusos_texto: cleanText(
      payload.nao_inclusos_texto ?? existing?.nao_inclusos_texto,
      2000
    ),
    texto_divulgacao_whatsapp: cleanText(
      payload.texto_divulgacao_whatsapp ?? existing?.texto_divulgacao_whatsapp,
      3000
    ),
    preco_referencia_venda_centavos: precoCent,
    custo_referencia_fornecedor_centavos: custoCent,
    id_fornecedor_principal: cleanText(
      payload.id_fornecedor_principal ?? existing?.id_fornecedor_principal,
      128
    ),
    ...(payload.passeios_inclusos !== undefined || existing?.passeios_inclusos
      ? {
          passeios_inclusos: sanitizePasseiosInclusos(
            payload.passeios_inclusos ?? existing?.passeios_inclusos
          ),
        }
      : {}),
    status: payload.status === 'INATIVO' ? 'INATIVO' : existing?.status || 'ATIVO',
    updatedAt: nowTs,
  };
  const docData: Record<string, unknown> = {
    id,
    codigo_produto: codigo,
    ...mutableFields,
    createdAt: existing?.createdAt || nowTs,
  };

  if (existing) {
    await store.updateDoc('produtos', id, mutableFields);
  } else {
    await store.setDoc('produtos', id, {
      id,
      codigo_produto: codigo,
      ...mutableFields,
      createdAt: nowTs,
    });
  }
  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'ATUALIZAR_PRODUTO' : 'CRIAR_PRODUTO',
    aba_entidade: 'PRODUTOS',
    id_entidade: id,
    dados_depois: { codigo_produto: codigo, titulo },
  });

  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');
  return toProdutoDto(
    docData as unknown as ProdutoDoc,
    new Map(),
    [],
    canFinance
  );
}

export async function excluirProdutoSeguro(
  store: OdysseyStore,
  id_produto: string
): Promise<ExcluirProdutoResult> {
  const { actor } = await requireAuthenticatedActor(store, 'produtos:escrever');
  const existing = await store.getDoc<ProdutoDoc>('produtos', id_produto);
  if (!existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pacote/produto não encontrado.');
  }

  const [vendasVinc, pacotesVinc, opcoesVinc, leadsVinc] = await Promise.all([
    store.listDocs<{ id: string }>('vendas', {
      filters: [{ field: 'id_produto', op: '==', value: id_produto }],
      limitCount: 100,
    }),
    store.listDocs<{ id: string }>('pacotes', {
      filters: [{ field: 'id_produto', op: '==', value: id_produto }],
      limitCount: 100,
    }),
    store.listDocs<{ id: string }>('cotacao_opcoes', {
      filters: [{ field: 'id_produto', op: '==', value: id_produto }],
      limitCount: 100,
    }),
    store.listDocs<{ id: string }>('crm_leads', {
      filters: [{ field: 'id_produto', op: '==', value: id_produto }],
      limitCount: 100,
    }),
  ]);

  const totalDependencias =
    vendasVinc.length + pacotesVinc.length + opcoesVinc.length + leadsVinc.length;

  if (totalDependencias > 0) {
    return {
      ok: true,
      excluido: false,
      id: id_produto,
      motivo_bloqueio: `Este pacote possui vínculos operacionais/comerciais ativos (${vendasVinc.length} venda(s), ${pacotesVinc.length} tarifa(s), ${opcoesVinc.length} cotação(ões) e ${leadsVinc.length} oportunidade(s) de CRM) e não pode ser excluído fisicamente. Recomenda-se inativá-lo.`,
      dependencias: {
        vendas: vendasVinc.length,
        tarifas: pacotesVinc.length,
        cotacoes: opcoesVinc.length,
        leads: leadsVinc.length,
      },
    };
  }

  await store.deleteDoc('produtos', id_produto);
  await appendAuditRecord(store, null, actor, {
    acao: 'EXCLUIR_PRODUTO',
    aba_entidade: 'PRODUTOS',
    id_entidade: id_produto,
    motivo: `${existing.codigo_produto} - ${existing.titulo}`,
    dados_antes: existing,
  });

  return {
    ok: true,
    excluido: true,
    id: id_produto,
  };
}

export async function salvarFornecedorTarifaProduto(
  store: OdysseyStore,
  payload: SalvarProdutoFornecedorTarifaPayload
): Promise<ProdutoFornecedorTarifaRegistro> {
  const { user, actor } = await requireAuthenticatedActor(
    store,
    'produtos:escrever'
  );
  const prod = await store.getDoc<ProdutoDoc>('produtos', payload.id_produto);
  if (!prod) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Produto não encontrado.');
  }
  const forn = await store.getDoc<{ id: string; razao_social_ou_nome?: string; nome_fantasia?: string }>(
    'fornecedores',
    payload.id_fornecedor
  );
  if (!forn) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Fornecedor não encontrado.');
  }

  const id = payload.id || generateId('pac');
  const tituloTarifa = assertNonEmpty(payload.titulo_tarifa, 'titulo_tarifa');
  const precoCent = toCentavos(payload.preco_sugerido);
  const custoCent = toCentavos(payload.custo_neto ?? 0);
  const nowTs = store.serverTimestampValue();

  const docData: Record<string, unknown> = {
    id,
    id_produto: prod.id,
    id_fornecedor: forn.id,
    titulo_tarifa: tituloTarifa.slice(0, 180),
    custo_neto_centavos: custoCent,
    preco_sugerido_centavos: precoCent,
    condicoes_pagamento: cleanText(payload.condicoes_pagamento, 300),
    eh_principal: Boolean(payload.eh_principal),
    updatedAt: nowTs,
  };

  await store.setDoc('pacotes', id, docData);
  if (payload.eh_principal) {
    await store.updateDoc('produtos', prod.id, {
      id_fornecedor_principal: forn.id,
      preco_referencia_venda_centavos: precoCent,
      custo_referencia_fornecedor_centavos: custoCent,
      updatedAt: nowTs,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'SALVAR_TARIFA_PRODUTO',
    aba_entidade: 'PACOTES',
    id_entidade: id,
    dados_depois: { id_produto: prod.id, id_fornecedor: forn.id },
  });

  const fornMap = new Map([
    [forn.id, forn.nome_fantasia || forn.razao_social_ou_nome || 'Fornecedor'],
  ]);
  return toTarifaDto(
    docData as unknown as PacoteTarifaDoc,
    fornMap,
    checkPermissionOnUser(user, 'financeiro:ler')
  );
}

// ==================== CRM ====================

export async function listarLeadsCrm(
  store: OdysseyStore
): Promise<CrmLeadRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'crm:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const [leads, clientes, produtos, excursoes, interacoes, tarefas] =
    await Promise.all([
      store.listDocs<CrmLeadDoc>('crm_leads', { limitCount: 1000 }),
      store.listDocs<Record<string, unknown>>('clientes', { limitCount: 1000 }),
      store.listDocs<ProdutoDoc>('produtos', { limitCount: 500 }),
      store.listDocs<Record<string, unknown>>('excursoes', { limitCount: 400 }),
      store.listDocs<CrmInteracaoDoc>('crm_interacoes', { limitCount: 1500 }),
      store.listDocs<CrmTarefaDoc>('crm_tarefas', { limitCount: 1500 }),
    ]);

  const cliMap = new Map(clientes.map((c) => [String(c.id), c]));
  const prodMap = new Map(produtos.map((p) => [p.id, p]));
  const excMap = new Map(excursoes.map((e) => [String(e.id), e]));

  const interCount = new Map<string, number>();
  for (const i of interacoes) {
    interCount.set(i.id_lead, (interCount.get(i.id_lead) || 0) + 1);
  }
  const tarefaPendCount = new Map<string, number>();
  for (const t of tarefas) {
    if (t.id_lead && !t.concluida) {
      tarefaPendCount.set(t.id_lead, (tarefaPendCount.get(t.id_lead) || 0) + 1);
    }
  }

  return leads
    .map((l): CrmLeadRegistro => {
      const cli = cliMap.get(l.id_cliente);
      return {
        id: l.id,
        codigo_oportunidade: l.codigo_oportunidade,
        id_cliente: l.id_cliente,
        cliente_nome: String(cli?.nome_completo || 'Contato'),
        nome_contato: String(cli?.nome_completo || 'Contato'),
        telefone_whatsapp: String(cli?.telefone_whatsapp || ''),
        email: String(cli?.email || ''),
        titulo_oportunidade: l.titulo_oportunidade,
        tipo_interesse: l.tipo_interesse || 'PACOTE',
        id_produto: l.id_produto || '',
        produto_titulo: l.id_produto ? prodMap.get(l.id_produto)?.titulo || '' : '',
        id_excursao: l.id_excursao || '',
        excursao_titulo: l.id_excursao
          ? String(excMap.get(l.id_excursao)?.titulo || '')
          : '',
        destino_interesse: l.destino_interesse || '',
        data_prevista_viagem: l.data_prevista_viagem || '',
        qtd_adultos: Number(l.qtd_adultos ?? 1),
        qtd_criancas: Number(l.qtd_criancas ?? 0),
        valor_estimado: canFinance ? fromCentavos(l.valor_estimado_centavos ?? 0) : 0,
        origem_lead: l.origem_lead || 'WHATSAPP',
        etapa_funil: l.etapa_funil,
        prioridade: l.prioridade || 'MEDIA',
        proximo_followup_em: l.proximo_followup_em || '',
        observacoes: l.observacoes || '',
        motivo_perda: l.motivo_perda || '',
        status: l.etapa_funil,
        qtd_interacoes: interCount.get(l.id) || 0,
        qtd_tarefas_pendentes: tarefaPendCount.get(l.id) || 0,
        criado_em: l.createdAt || '',
        atualizado_em: l.updatedAt || '',
      };
    })
    .sort((a, b) => String(b.atualizado_em).localeCompare(String(a.atualizado_em)));
}

export async function detalharLeadCrm(
  store: OdysseyStore,
  id_lead: string
): Promise<CrmLeadDetalheResponse> {
  await requireAuthenticatedActor(store, 'crm:ler');
  const leads = await listarLeadsCrm(store);
  const lead = leads.find((l) => l.id === id_lead);
  if (!lead) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Lead não encontrado.');
  }

  const [interacoes, tarefas, cotacoes] = await Promise.all([
    store.listDocs<CrmInteracaoDoc>('crm_interacoes', {
      filters: [{ field: 'id_lead', op: '==', value: id_lead }],
      limitCount: 200,
    }),
    store.listDocs<CrmTarefaDoc>('crm_tarefas', {
      filters: [{ field: 'id_lead', op: '==', value: id_lead }],
      limitCount: 200,
    }),
    listarCotacoes(store),
  ]);

  return {
    lead,
    interacoes: interacoes
      .map(
        (i): CrmInteracaoRegistro => ({
          id: i.id,
          id_lead: i.id_lead,
          id_cliente: lead.id_cliente,
          tipo_interacao: i.tipo_interacao,
          resumo: i.resumo,
          data_hora: i.data_hora || i.createdAt || '',
          autor_id: i.usuario_email || '',
        })
      )
      .sort((a, b) => b.data_hora.localeCompare(a.data_hora)),
    tarefas: tarefas.map(
      (t): CrmTarefaRegistro => ({
        id: t.id,
        id_lead: t.id_lead || '',
        lead_titulo: lead.titulo_oportunidade,
        id_cliente: t.id_cliente || lead.id_cliente,
        cliente_nome: lead.cliente_nome || lead.nome_contato,
        titulo: t.titulo,
        descricao: t.descricao || '',
        data_vencimento: t.data_vencimento || '',
        prioridade: t.prioridade || 'MEDIA',
        concluida: t.concluida,
        concluida_em: t.concluida_em || '',
      })
    ),
    cotacoes: cotacoes.filter((c) => c.id_lead === id_lead),
  };
}

export async function salvarLeadCrm(
  store: OdysseyStore,
  payload: SalvarLeadCrmPayload
): Promise<CrmLeadRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'crm:escrever');
  const titulo = assertNonEmpty(payload.titulo_oportunidade, 'titulo_oportunidade');
  const existing = payload.id
    ? await store.getDoc<CrmLeadDoc>('crm_leads', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Lead não encontrado.');
  }

  let idCliente = cleanText(payload.id_cliente ?? existing?.id_cliente, 128);
  const nowTs = store.serverTimestampValue();
  if (!idCliente) {
    const nomeContato = assertNonEmpty(payload.nome_contato, 'nome_contato');
    const whatsapp = assertNonEmpty(
      payload.telefone_whatsapp,
      'telefone_whatsapp'
    );
    idCliente = generateId('cli');
    const codCli = await nextSequentialCode(store, null, 'clientes', 'CLI', 4);
    await store.setDoc('clientes', idCliente, {
      id: idCliente,
      codigo_cliente: codCli,
      nome_completo: nomeContato.slice(0, 160),
      telefone_whatsapp: whatsapp.slice(0, 40),
      email: cleanText(payload.email, 180).toLowerCase(),
      origem_contato: cleanText(payload.origem_lead, 60) || 'CRM',
      eh_cliente_principal: false,
      eh_lead: true,
      status: 'ATIVO',
      createdAt: nowTs,
      updatedAt: nowTs,
    });
  } else {
    const cliExists = await store.getDoc('clientes', idCliente);
    if (!cliExists) {
      throw new OdysseyServiceError(
        'NAO_ENCONTRADO',
        'Cliente vinculado ao lead não encontrado.'
      );
    }
  }

  const id = existing ? existing.id : generateId('lead');
  const codigo =
    existing?.codigo_oportunidade ||
    (await nextSequentialCode(store, null, 'crm_leads', 'CRM', 4));

  const mutableFields: Record<string, unknown> = {
    id_cliente: idCliente,
    titulo_oportunidade: titulo.slice(0, 200),
    tipo_interesse:
      cleanText(payload.tipo_interesse ?? existing?.tipo_interesse, 60) || 'PACOTE',
    id_produto: cleanText(payload.id_produto ?? existing?.id_produto, 128),
    id_excursao: cleanText(payload.id_excursao ?? existing?.id_excursao, 128),
    destino_interesse: cleanText(
      payload.destino_interesse ?? existing?.destino_interesse,
      160
    ),
    data_prevista_viagem: cleanText(
      payload.data_prevista_viagem ?? existing?.data_prevista_viagem,
      24
    ),
    qtd_adultos: Math.max(0, Math.round(Number(payload.qtd_adultos ?? existing?.qtd_adultos ?? 1))),
    qtd_criancas: Math.max(0, Math.round(Number(payload.qtd_criancas ?? existing?.qtd_criancas ?? 0))),
    valor_estimado_centavos:
      payload.valor_estimado !== undefined
        ? toCentavos(payload.valor_estimado)
        : existing?.valor_estimado_centavos ?? 0,
    origem_lead:
      cleanText(payload.origem_lead ?? existing?.origem_lead, 60) || 'WHATSAPP',
    etapa_funil:
      cleanText(payload.etapa_funil ?? existing?.etapa_funil, 40) || 'NOVO_CONTATO',
    prioridade: cleanText(payload.prioridade ?? existing?.prioridade, 24) || 'MEDIA',
    proximo_followup_em: cleanText(
      payload.proximo_followup_em ?? existing?.proximo_followup_em,
      24
    ),
    motivo_perda: cleanText(payload.motivo_perda ?? existing?.motivo_perda, 300),
    observacoes: cleanText(payload.observacoes ?? existing?.observacoes, 1000),
    updatedAt: nowTs,
  };

  if (existing) {
    await store.updateDoc('crm_leads', id, mutableFields);
  } else {
    await store.setDoc('crm_leads', id, {
      id,
      codigo_oportunidade: codigo,
      ...mutableFields,
      createdAt: nowTs,
    });
  }
  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'ATUALIZAR_LEAD_CRM' : 'CRIAR_LEAD_CRM',
    aba_entidade: 'CRM_LEADS',
    id_entidade: id,
    dados_depois: { etapa_funil: mutableFields.etapa_funil, titulo_oportunidade: titulo },
  });

  const all = await listarLeadsCrm(store);
  return all.find((l) => l.id === id)!;
}

export async function moverEtapaLeadCrm(
  store: OdysseyStore,
  payload: MoverEtapaLeadCrmPayload
): Promise<CrmLeadRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'crm:escrever');
  const lead = await store.getDoc<CrmLeadDoc>('crm_leads', payload.id_lead);
  if (!lead) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Lead não encontrado.');
  }

  await store.updateDoc('crm_leads', lead.id, {
    etapa_funil: payload.etapa_funil,
    motivo_perda:
      payload.etapa_funil === 'FECHADO_PERDIDO'
        ? cleanText(payload.motivo_perda, 300)
        : lead.motivo_perda || '',
    updatedAt: store.serverTimestampValue(),
  });

  await appendAuditRecord(store, null, actor, {
    acao: 'MOVER_ETAPA_CRM',
    aba_entidade: 'CRM_LEADS',
    id_entidade: lead.id,
    dados_antes: { etapa_funil: lead.etapa_funil },
    dados_depois: { etapa_funil: payload.etapa_funil },
  });

  const all = await listarLeadsCrm(store);
  return all.find((l) => l.id === lead.id)!;
}

export async function registrarInteracaoCrm(
  store: OdysseyStore,
  payload: RegistrarInteracaoCrmPayload
): Promise<CrmInteracaoRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'crm:escrever');
  const lead = await store.getDoc<CrmLeadDoc>('crm_leads', payload.id_lead);
  if (!lead) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Lead não encontrado.');
  }
  const resumo = assertNonEmpty(payload.resumo, 'resumo');
  const id = generateId('int');
  const nowIso = store.nowIso();

  await store.setDoc('crm_interacoes', id, {
    id,
    id_lead: lead.id,
    tipo_interacao: cleanText(payload.tipo_interacao, 60) || 'WHATSAPP',
    resumo: resumo.slice(0, 2000),
    usuario_email: actor.email,
    data_hora: nowIso,
    createdAt: store.serverTimestampValue(),
  });

  return {
    id,
    id_lead: lead.id,
    id_cliente: lead.id_cliente,
    tipo_interacao: cleanText(payload.tipo_interacao, 60) || 'WHATSAPP',
    resumo: resumo.slice(0, 2000),
    data_hora: nowIso,
    autor_id: actor.email,
  };
}

export async function listarTarefasCrm(
  store: OdysseyStore
): Promise<CrmTarefaRegistro[]> {
  await requireAuthenticatedActor(store, 'crm:ler');
  const [tarefas, leads, clientes] = await Promise.all([
    store.listDocs<CrmTarefaDoc>('crm_tarefas', { limitCount: 1000 }),
    store.listDocs<CrmLeadDoc>('crm_leads', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 1000 }),
  ]);

  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const cliMap = new Map(clientes.map((c) => [String(c.id), c]));

  return tarefas
    .map((t): CrmTarefaRegistro => {
      const lead = t.id_lead ? leadMap.get(t.id_lead) : undefined;
      const cid = t.id_cliente || lead?.id_cliente || '';
      const cli = cid ? cliMap.get(cid) : undefined;
      return {
        id: t.id,
        id_lead: t.id_lead || '',
        lead_titulo: lead?.titulo_oportunidade || '',
        id_cliente: cid,
        cliente_nome: String(cli?.nome_completo || ''),
        titulo: t.titulo,
        descricao: t.descricao || '',
        data_vencimento: t.data_vencimento || '',
        prioridade: t.prioridade || 'MEDIA',
        concluida: Boolean(t.concluida),
        concluida_em: t.concluida_em || '',
      };
    })
    .sort((a, b) => Number(a.concluida) - Number(b.concluida));
}

export async function salvarTarefaCrm(
  store: OdysseyStore,
  payload: SalvarTarefaCrmPayload
): Promise<CrmTarefaRegistro> {
  await requireAuthenticatedActor(store, 'crm:escrever');
  const existing = payload.id
    ? await store.getDoc<CrmTarefaDoc>('crm_tarefas', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Tarefa não encontrada.');
  }

  const id = existing ? existing.id : generateId('trf');
  const concluida = payload.toggle_concluida
    ? !Boolean(existing?.concluida)
    : payload.concluida ?? existing?.concluida ?? false;
  const nowTs = store.serverTimestampValue();
  const concluidaEm = concluida ? existing?.concluida_em || store.nowIso() : '';
  const titulo = existing
    ? cleanText(payload.titulo ?? existing.titulo, 200)
    : assertNonEmpty(payload.titulo, 'titulo');

  const mutableFields: Record<string, unknown> = {
    titulo: titulo.slice(0, 200),
    descricao: cleanText(payload.descricao ?? existing?.descricao, 1000),
    data_vencimento: cleanText(
      payload.data_vencimento ?? existing?.data_vencimento,
      24
    ),
    prioridade: cleanText(payload.prioridade ?? existing?.prioridade, 24) || 'MEDIA',
    concluida,
    concluida_em: concluidaEm,
    updatedAt: nowTs,
  };

  if (existing) {
    await store.updateDoc('crm_tarefas', id, mutableFields);
  } else {
    await store.setDoc('crm_tarefas', id, {
      id,
      id_lead: cleanText(payload.id_lead, 128),
      id_cliente: cleanText(payload.id_cliente, 128),
      ...mutableFields,
      createdAt: nowTs,
    });
  }
  const all = await listarTarefasCrm(store);
  return all.find((t) => t.id === id)!;
}

// ==================== COTAÇÕES ====================

export async function listarCotacoes(
  store: OdysseyStore
): Promise<CotacaoRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'cotacoes:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const [cotacoes, opcoes, clientes, fornecedores] = await Promise.all([
    store.listDocs<CotacaoDoc>('cotacoes', { limitCount: 1000 }),
    store.listDocs<CotacaoOpcaoDoc>('cotacao_opcoes', { limitCount: 2000 }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('fornecedores', { limitCount: 500 }),
  ]);

  const cliMap = new Map(clientes.map((c) => [String(c.id), c]));
  const fornMap = new Map(
    fornecedores.map((f) => [
      String(f.id),
      String(f.nome_fantasia || f.razao_social_ou_nome || ''),
    ])
  );
  const opcByCot = new Map<string, CotacaoOpcaoDoc[]>();
  for (const op of opcoes) {
    if (!opcByCot.has(op.id_cotacao)) opcByCot.set(op.id_cotacao, []);
    opcByCot.get(op.id_cotacao)!.push(op);
  }

  return cotacoes
    .map((c): CotacaoRegistro => {
      const cli = cliMap.get(c.id_cliente);
      const ops = (opcByCot.get(c.id) || [])
        .sort((a, b) => Number(a.ordem ?? 0) - Number(b.ordem ?? 0))
        .map(
          (o): CotacaoOpcaoRegistro => ({
            id: o.id,
            id_cotacao: o.id_cotacao,
            ordem: o.ordem ?? 1,
            titulo_opcao: o.titulo_opcao,
            id_produto: o.id_produto || '',
            id_fornecedor: o.id_fornecedor || '',
            fornecedor_nome: o.id_fornecedor
              ? fornMap.get(o.id_fornecedor) || ''
              : '',
            hospedagem_nome: o.hospedagem_nome || '',
            regime_hospedagem: o.regime_hospedagem || '',
            transporte_descricao: o.transporte_descricao || '',
            custo_fornecedor: canFinance
              ? fromCentavos(o.custo_fornecedor_centavos ?? 0)
              : 0,
            taxa_adicional: canFinance
              ? fromCentavos(o.taxa_adicional_centavos ?? 0)
              : 0,
            valor_venda_total: canFinance
              ? fromCentavos(o.valor_venda_total_centavos)
              : 0,
            comissao_agencia: canFinance
              ? fromCentavos(o.comissao_agencia_centavos ?? 0)
              : 0,
            margem_percentual: canFinance ? Number(o.margem_percentual ?? 0) : 0,
            observacoes: o.observacoes || '',
            selecionada: Boolean(o.selecionada),
          })
        );

      return {
        id: c.id,
        codigo_cotacao: c.codigo_cotacao,
        id_cliente: c.id_cliente,
        cliente_nome: String(cli?.nome_completo || 'Cliente'),
        cliente_whatsapp: String(cli?.telefone_whatsapp || ''),
        id_lead: c.id_lead || '',
        titulo: c.titulo,
        destino: c.destino,
        data_ida: c.data_ida || '',
        data_volta: c.data_volta || '',
        qtd_passageiros: Number(c.qtd_passageiros ?? 1),
        observacoes_comerciais: c.observacoes_comerciais || '',
        validade_ate: c.validade_ate || '',
        id_opcao_escolhida: c.id_opcao_escolhida || '',
        id_venda_convertida: c.id_venda_convertida || '',
        chave_idempotencia_conversao: c.chave_idempotencia_conversao || '',
        status: c.status,
        opcoes: ops,
        criado_em: c.createdAt || '',
        atualizado_em: c.updatedAt || '',
      };
    })
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
}

export async function detalharCotacao(
  store: OdysseyStore,
  id_cotacao: string
): Promise<CotacaoRegistro> {
  const all = await listarCotacoes(store);
  const found = all.find((c) => c.id === id_cotacao);
  if (!found) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cotação não encontrada.');
  }
  return found;
}

export async function salvarCotacao(
  store: OdysseyStore,
  payload: SalvarCotacaoPayload
): Promise<CotacaoRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'cotacoes:escrever');
  const titulo = assertNonEmpty(payload.titulo, 'titulo');
  const destino = assertNonEmpty(payload.destino, 'destino');
  const cli = await store.getDoc('clientes', payload.id_cliente);
  if (!cli) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cliente não encontrado.');
  }

  const existing = payload.id
    ? await store.getDoc<CotacaoDoc>('cotacoes', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cotação não encontrada.');
  }
  if (existing && existing.status === 'CONVERTIDA') {
    throw new OdysseyServiceError(
      'COTACAO_JA_CONVERTIDA',
      'Cotação já convertida em venda não pode ser editada.'
    );
  }

  const id = existing ? existing.id : generateId('cot');
  const codigo =
    existing?.codigo_cotacao ||
    (await nextSequentialCode(store, null, 'cotacoes', 'COT', 4));
  const nowTs = store.serverTimestampValue();
  const mutableFields: Record<string, unknown> = {
    id_cliente: payload.id_cliente,
    id_lead: cleanText(payload.id_lead ?? existing?.id_lead, 128),
    titulo: titulo.slice(0, 200),
    destino: destino.slice(0, 160),
    data_ida: cleanText(payload.data_ida ?? existing?.data_ida, 24),
    data_volta: cleanText(payload.data_volta ?? existing?.data_volta, 24),
    qtd_passageiros: Math.max(
      1,
      Math.round(Number(payload.qtd_passageiros ?? existing?.qtd_passageiros ?? 1))
    ),
    observacoes_comerciais: cleanText(
      payload.observacoes_comerciais ?? existing?.observacoes_comerciais,
      2000
    ),
    validade_ate: cleanText(payload.validade_ate ?? existing?.validade_ate, 24),
    status: cleanText(payload.status ?? existing?.status, 40) || 'RASCUNHO',
    id_opcao_escolhida: existing?.id_opcao_escolhida || '',
    id_venda_convertida: existing?.id_venda_convertida || '',
    chave_idempotencia_conversao: existing?.chave_idempotencia_conversao || '',
    updatedAt: nowTs,
  };

  if (existing) {
    await store.updateDoc('cotacoes', id, mutableFields);
  } else {
    await store.setDoc('cotacoes', id, {
      id,
      codigo_cotacao: codigo,
      ...mutableFields,
      createdAt: nowTs,
    });
  }

  if (Array.isArray(payload.opcoes)) {
    const oldOps = await store.listDocs<CotacaoOpcaoDoc>('cotacao_opcoes', {
      filters: [{ field: 'id_cotacao', op: '==', value: id }],
      limitCount: 100,
    });
    const newIds = new Set<string>();
    for (let i = 0; i < payload.opcoes.length; i++) {
      const op = payload.opcoes[i];
      const opId = op.id || generateId('cop');
      newIds.add(opId);
      const vendaCent = toCentavos(op.valor_venda_total);
      const custoCent = toCentavos(op.custo_fornecedor ?? 0);
      const taxaCent = toCentavos(op.taxa_adicional ?? 0);
      const comissaoCent = vendaCent - custoCent - taxaCent;
      const margemPct = calcMarginPct(vendaCent, custoCent + taxaCent);

      await store.setDoc('cotacao_opcoes', opId, {
        id: opId,
        id_cotacao: id,
        ordem: op.ordem ?? i + 1,
        titulo_opcao: cleanText(op.titulo_opcao, 200) || `Opção ${i + 1}`,
        id_produto: cleanText(op.id_produto, 128),
        id_fornecedor: cleanText(op.id_fornecedor, 128),
        hospedagem_nome: cleanText(op.hospedagem_nome, 180),
        regime_hospedagem: cleanText(op.regime_hospedagem, 60),
        transporte_descricao: cleanText(op.transporte_descricao, 300),
        custo_fornecedor_centavos: custoCent,
        taxa_adicional_centavos: taxaCent,
        valor_venda_total_centavos: vendaCent,
        comissao_agencia_centavos: comissaoCent,
        margem_percentual: margemPct,
        selecionada: Boolean(op.selecionada),
        observacoes: cleanText(op.observacoes, 1000),
        updatedAt: nowTs,
      });
    }
    for (const old of oldOps) {
      if (!newIds.has(old.id)) {
        await store.deleteDoc('cotacao_opcoes', old.id);
      }
    }
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'ATUALIZAR_COTACAO' : 'CRIAR_COTACAO',
    aba_entidade: 'COTACOES',
    id_entidade: id,
    dados_depois: { codigo_cotacao: codigo, titulo },
  });

  return detalharCotacao(store, id);
}

/**
 * Conversão atômica e idempotente de Cotação -> Venda Intermediada via runTransaction.
 */
export async function converterCotacaoEmVenda(
  store: OdysseyStore,
  payload: ConverterCotacaoEmVendaPayload
): Promise<VendaIntermediadaRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'cotacoes:escrever');
  const chIdemp = cleanText(payload.chave_idempotencia, 160);

  if (chIdemp) {
    const existingVendas = await store.listDocs<VendaDoc>('vendas', {
      filters: [{ field: 'chave_idempotencia', op: '==', value: chIdemp }],
      limitCount: 5,
    });
    if (existingVendas.length > 0) {
      const det = await detalharVendaIntermediada(store, existingVendas[0].id);
      return det.venda;
    }
  }

  const allOptionsOfQuote = await store.listDocs<CotacaoOpcaoDoc>(
    'cotacao_opcoes',
    {
      filters: [{ field: 'id_cotacao', op: '==', value: payload.id_cotacao }],
      limitCount: 100,
    }
  );
  const paxIds = Array.from(new Set(payload.passageiros_ids ?? []));

  const vendaId = await store.runTransaction(async (tx) => {
    const cot = await tx.getDoc<CotacaoDoc>('cotacoes', payload.id_cotacao);
    if (!cot) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cotação não encontrada.');
    }

    // Idempotência: se a cotação já está convertida para essa chave ou já possui venda vinculada
    if (cot.status === 'CONVERTIDA' && cot.id_venda_convertida) {
      if (chIdemp && cot.chave_idempotencia_conversao === chIdemp) {
        return cot.id_venda_convertida;
      }
      throw new OdysseyServiceError(
        'COTACAO_JA_CONVERTIDA',
        'Esta cotação já foi convertida em venda.'
      );
    }

    const op = await tx.getDoc<CotacaoOpcaoDoc>(
      'cotacao_opcoes',
      payload.id_opcao
    );
    if (!op || op.id_cotacao !== cot.id) {
      throw new OdysseyServiceError(
        'NAO_ENCONTRADO',
        'Opção selecionada não pertence à cotação informada.'
      );
    }

    const cliente = await tx.getDoc<Record<string, unknown>>(
      'clientes',
      cot.id_cliente
    );
    if (!cliente) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cliente da cotação não encontrado.');
    }

    const lead = cot.id_lead
      ? await tx.getDoc<CrmLeadDoc>('crm_leads', cot.id_lead)
      : null;

    const paxDocs: Array<{ id: string; nome: string; doc: string }> = [];
    for (const pid of paxIds) {
      const cPax = await tx.getDoc<Record<string, unknown>>('clientes', pid);
      if (cPax) {
        paxDocs.push({
          id: pid,
          nome: String(cPax.nome_completo || 'Passageiro'),
          doc: String(cPax.cpf_mascarado || ''),
        });
      }
    }

    const codigoVenda = await nextSequentialCode(store, tx, 'vendas', 'VND', 4);
    const newVendaId = generateId('vnd');
    const nowTs = store.serverTimestampValue();

    const brutoCent = op.valor_venda_total_centavos;
    const descCent = Math.min(brutoCent, toCentavos(payload.desconto_valor ?? 0));
    const liqCent = Math.max(0, brutoCent - descCent);
    const custoCent = op.custo_fornecedor_centavos ?? 0;
    const comissaoCent = liqCent - custoCent;
    const margemPct = calcMarginPct(liqCent, custoCent);
    const idFornecedor =
      cleanText(payload.id_fornecedor_operadora, 128) || op.id_fornecedor || '';

    // Todas as leituras concluídas; iniciar escritas
    await tx.setDoc('vendas', newVendaId, {
      id: newVendaId,
      codigo_venda: codigoVenda,
      id_cliente_comprador: cot.id_cliente,
      id_fornecedor: idFornecedor,
      id_produto: op.id_produto || '',
      id_cotacao: cot.id,
      id_lead: cot.id_lead || '',
      titulo_pacote: `${cot.titulo} - ${op.titulo_opcao}`.slice(0, 200),
      destino: cot.destino,
      data_ida: cot.data_ida || '',
      data_volta: cot.data_volta || '',
      localizador_fornecedor: cleanText(payload.localizador_fornecedor, 80),
      qtd_passageiros: Math.max(
        1,
        paxDocs.length || Number(cot.qtd_passageiros ?? 1)
      ),
      valor_venda_bruto_centavos: brutoCent,
      desconto_centavos: descCent,
      valor_venda_liquido_centavos: liqCent,
      custo_fornecedor_centavos: custoCent,
      comissao_agencia_centavos: comissaoCent,
      margem_percentual: margemPct,
      valor_recebido_cliente_centavos: 0,
      saldo_receber_cliente_centavos: liqCent,
      valor_repassado_fornecedor_centavos: 0,
      forma_recebimento_padrao:
        cleanText(payload.forma_recebimento_padrao, 60) || 'PIX',
      status: 'AGUARDANDO_EMISSAO',
      chave_idempotencia: chIdemp || `conv_${cot.id}`,
      observacoes: cleanText(payload.observacoes, 1000),
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    for (const p of paxDocs) {
      const vpId = generateId('vp');
      await tx.setDoc('venda_passageiros', vpId, {
        id: vpId,
        id_venda: newVendaId,
        id_cliente: p.id,
        nome_passageiro: p.nome.slice(0, 160),
        documento_mascarado: p.doc,
        updatedAt: nowTs,
      });
    }

    await tx.updateDoc('cotacoes', cot.id, {
      status: 'CONVERTIDA',
      id_opcao_escolhida: op.id,
      id_venda_convertida: newVendaId,
      chave_idempotencia_conversao: chIdemp || `conv_${cot.id}`,
      updatedAt: nowTs,
    });

    for (const o of allOptionsOfQuote) {
      await tx.updateDoc('cotacao_opcoes', o.id, {
        selecionada: o.id === op.id,
        updatedAt: nowTs,
      });
    }

    if (lead) {
      await tx.updateDoc('crm_leads', lead.id, {
        etapa_funil: 'FECHADO_GANHO',
        updatedAt: nowTs,
      });
    }

    // Lançamentos financeiros de receber e repassar ao fornecedor
    const recId = generateId('lnc');
    await tx.setDoc('lancamentos_financeiros', recId, {
      id: recId,
      tipo: 'RECEBER',
      origem: 'VENDA_INTERMEDIADA',
      id_origem: newVendaId,
      id_cliente: cot.id_cliente,
      categoria: 'VENDA_PACOTE',
      descricao: `Recebimento cliente ${codigoVenda} — ${cot.titulo}`.slice(0, 300),
      valor_centavos: liqCent,
      valor_liquidado_centavos: 0,
      data_competencia: store.nowIso().slice(0, 10),
      data_vencimento: cot.data_ida || store.nowIso().slice(0, 10),
      forma_pagamento:
        cleanText(payload.forma_recebimento_padrao, 60) || 'PIX',
      status: liqCent === 0 ? 'LIQUIDADO' : 'ABERTO',
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    if (custoCent > 0) {
      const pagId = generateId('lnc');
      await tx.setDoc('lancamentos_financeiros', pagId, {
        id: pagId,
        tipo: 'PAGAR',
        origem: 'REPASSE_FORNECEDOR',
        id_origem: newVendaId,
        id_fornecedor: idFornecedor,
        categoria: 'REPASSE_OPERADORA',
        descricao: `Repasse fornecedor ${codigoVenda} — ${cot.titulo}`.slice(0, 300),
        valor_centavos: custoCent,
        valor_liquidado_centavos: 0,
        data_competencia: store.nowIso().slice(0, 10),
        data_vencimento: cot.data_ida || store.nowIso().slice(0, 10),
        forma_pagamento: 'TRANSFERENCIA',
        status: 'ABERTO',
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'CONVERTER_COTACAO_EM_VENDA',
      aba_entidade: 'COTACOES',
      id_entidade: cot.id,
      dados_depois: { id_venda: newVendaId, codigo_venda: codigoVenda, id_opcao: op.id },
    });

    return newVendaId;
  });

  const det = await detalharVendaIntermediada(store, vendaId);
  return det.venda;
}

// ==================== VENDAS INTERMEDIADAS ====================

export async function listarVendasIntermediadas(
  store: OdysseyStore
): Promise<VendaIntermediadaRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'vendas:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const [vendas, clientes, fornecedores, vendaPax] = await Promise.all([
    store.listDocs<VendaDoc>('vendas', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('fornecedores', { limitCount: 500 }),
    store.listDocs<Record<string, unknown>>('venda_passageiros', {
      limitCount: 1500,
    }),
  ]);

  const cliMap = new Map(clientes.map((c) => [String(c.id), c]));
  const fornMap = new Map(
    fornecedores.map((f) => [
      String(f.id),
      String(f.nome_fantasia || f.razao_social_ou_nome || ''),
    ])
  );
  const paxByVenda = new Map<
    string,
    Array<{
      id: string;
      id_venda: string;
      id_cliente_pessoa: string;
      nome_completo: string;
      documento_mascarado?: string;
      papel: string;
    }>
  >();
  for (const vp of vendaPax) {
    const vid = String(vp.id_venda || '');
    if (!paxByVenda.has(vid)) paxByVenda.set(vid, []);
    paxByVenda.get(vid)!.push({
      id: String(vp.id),
      id_venda: vid,
      id_cliente_pessoa: String(vp.id_cliente || ''),
      nome_completo: String(vp.nome_passageiro || ''),
      documento_mascarado: String(vp.documento_mascarado || ''),
      papel: 'PASSAGEIRO',
    });
  }

  return vendas
    .map((v): VendaIntermediadaRegistro => {
      const cli = cliMap.get(v.id_cliente_comprador);
      return {
        id: v.id,
        codigo_venda: v.codigo_venda,
        id_cliente_comprador: v.id_cliente_comprador,
        comprador_nome: String(cli?.nome_completo || 'Comprador'),
        comprador_whatsapp: String(cli?.telefone_whatsapp || ''),
        id_fornecedor_operadora: v.id_fornecedor || '',
        fornecedor_nome: v.id_fornecedor
          ? fornMap.get(v.id_fornecedor) || ''
          : '',
        id_produto: v.id_produto || '',
        id_cotacao_origem: v.id_cotacao || '',
        id_lead_origem: v.id_lead || '',
        titulo_pacote: v.titulo_pacote,
        destino: v.destino || '',
        data_ida: v.data_ida || '',
        data_volta: v.data_volta || '',
        localizador_fornecedor: v.localizador_fornecedor || '',
        qtd_passageiros: Number(v.qtd_passageiros ?? 1),
        valor_venda_bruto: canFinance
          ? fromCentavos(v.valor_venda_bruto_centavos ?? v.valor_venda_liquido_centavos)
          : 0,
        desconto_valor: canFinance ? fromCentavos(v.desconto_centavos ?? 0) : 0,
        valor_venda_liquido: canFinance
          ? fromCentavos(v.valor_venda_liquido_centavos)
          : 0,
        custo_fornecedor: canFinance
          ? fromCentavos(v.custo_fornecedor_centavos ?? 0)
          : 0,
        comissao_agencia_valor: canFinance
          ? fromCentavos(v.comissao_agencia_centavos ?? 0)
          : 0,
        margem_percentual: canFinance ? Number(v.margem_percentual ?? 0) : 0,
        forma_recebimento_padrao: v.forma_recebimento_padrao || 'PIX',
        valor_recebido: canFinance
          ? fromCentavos(v.valor_recebido_cliente_centavos ?? 0)
          : 0,
        saldo_receber_cliente: canFinance
          ? fromCentavos(
              v.saldo_receber_cliente_centavos ?? v.valor_venda_liquido_centavos
            )
          : 0,
        valor_pago_fornecedor: canFinance
          ? fromCentavos(v.valor_repassado_fornecedor_centavos ?? 0)
          : 0,
        saldo_pagar_fornecedor: canFinance
          ? fromCentavos(
              Math.max(
                0,
                (v.custo_fornecedor_centavos ?? 0) -
                  (v.valor_repassado_fornecedor_centavos ?? 0)
              )
            )
          : 0,
        observacoes: v.observacoes || '',
        status: v.status,
        passageiros: paxByVenda.get(v.id) || [],
        criado_em: v.createdAt || '',
        atualizado_em: v.updatedAt || '',
      };
    })
    .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
}

export async function detalharVendaIntermediada(
  store: OdysseyStore,
  id_venda: string
): Promise<VendaIntermediadaDetalheResponse> {
  const { user } = await requireAuthenticatedActor(store, 'vendas:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const vendas = await listarVendasIntermediadas(store);
  const venda = vendas.find((v) => v.id === id_venda);
  if (!venda) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Venda não encontrada.');
  }

  const lancDocs = canFinance
    ? await store.listDocs<Record<string, unknown>>('lancamentos_financeiros', {
        filters: [{ field: 'id_origem', op: '==', value: id_venda }],
        limitCount: 100,
      })
    : [];

  const lancamentos: LancamentoFinanceiroRegistro[] = lancDocs.map((l) => ({
    id: String(l.id),
    tipo_movimento: l.tipo === 'PAGAR' ? 'DESPESA' : 'RECEITA',
    origem_tipo:
      String(l.origem || 'VENDA_INTERMEDIADA') as LancamentoFinanceiroRegistro['origem_tipo'],
    id_origem: String(l.id_origem || ''),
    id_cliente: String(l.id_cliente || ''),
    id_fornecedor: String(l.id_fornecedor || ''),
    categoria: String(l.categoria || ''),
    descricao: String(l.descricao || ''),
    forma_pagamento: String(l.forma_pagamento || 'PIX'),
    data_vencimento: String(l.data_vencimento || ''),
    data_competencia: String(l.data_competencia || ''),
    data_liquidacao: String(l.data_liquidacao || ''),
    valor_previsto: fromCentavos(l.valor_centavos ?? 0),
    valor_realizado: fromCentavos(l.valor_liquidado_centavos ?? 0),
    status:
      l.status === 'ABERTO'
        ? 'PENDENTE'
        : (String(l.status || 'PENDENTE') as LancamentoFinanceiroRegistro['status']),
    comprovante_referencia: String(l.comprovante_referencia || ''),
    observacoes: String(l.observacoes || ''),
  }));

  return { venda, lancamentos };
}

export async function criarVendaIntermediada(
  store: OdysseyStore,
  payload: CriarVendaIntermediadaPayload
): Promise<VendaIntermediadaRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'vendas:escrever');
  const chIdemp = cleanText(payload.chave_idempotencia, 160);
  if (chIdemp) {
    const existing = await store.listDocs<VendaDoc>('vendas', {
      filters: [{ field: 'chave_idempotencia', op: '==', value: chIdemp }],
      limitCount: 5,
    });
    if (existing.length > 0) {
      const det = await detalharVendaIntermediada(store, existing[0].id);
      return det.venda;
    }
  }

  const titulo = assertNonEmpty(payload.titulo_pacote, 'titulo_pacote');
  const destino = assertNonEmpty(payload.destino, 'destino');
  const cli = await store.getDoc<Record<string, unknown>>(
    'clientes',
    payload.id_cliente_comprador
  );
  if (!cli) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Comprador não encontrado.');
  }

  const vendaId = generateId('vnd');
  const codigo =
    cleanText(payload.codigo_venda, 40) ||
    (await nextSequentialCode(store, null, 'vendas', 'VND', 4));

  const brutoCent = toCentavos(payload.valor_venda_bruto);
  const descCent = Math.min(brutoCent, toCentavos(payload.desconto_valor ?? 0));
  const liqCent = Math.max(0, brutoCent - descCent);
  const custoCent = toCentavos(payload.custo_fornecedor ?? 0);
  const entradaCent = Math.min(liqCent, toCentavos(payload.valor_entrada_recebido ?? 0));
  const saldoCent = Math.max(0, liqCent - entradaCent);
  const comissaoCent = liqCent - custoCent;
  const margemPct = calcMarginPct(liqCent, custoCent);
  const nowTs = store.serverTimestampValue();
  const today = store.nowIso().slice(0, 10);

  await store.setDoc('vendas', vendaId, {
    id: vendaId,
    codigo_venda: codigo,
    id_cliente_comprador: payload.id_cliente_comprador,
    id_fornecedor: cleanText(payload.id_fornecedor_operadora, 128),
    id_produto: cleanText(payload.id_produto, 128),
    id_cotacao: cleanText(payload.id_cotacao_origem, 128),
    id_lead: cleanText(payload.id_lead_origem, 128),
    titulo_pacote: titulo.slice(0, 200),
    destino: destino.slice(0, 160),
    data_ida: cleanText(payload.data_ida, 24),
    data_volta: cleanText(payload.data_volta, 24),
    localizador_fornecedor: cleanText(payload.localizador_fornecedor, 80),
    qtd_passageiros: Math.max(
      1,
      Math.round(
        Number(payload.qtd_passageiros ?? payload.passageiros_ids?.length ?? 1)
      )
    ),
    valor_venda_bruto_centavos: brutoCent,
    desconto_centavos: descCent,
    valor_venda_liquido_centavos: liqCent,
    custo_fornecedor_centavos: custoCent,
    comissao_agencia_centavos: comissaoCent,
    margem_percentual: margemPct,
    valor_recebido_cliente_centavos: entradaCent,
    saldo_receber_cliente_centavos: saldoCent,
    valor_repassado_fornecedor_centavos: 0,
    forma_recebimento_padrao:
      cleanText(payload.forma_recebimento_padrao, 60) || 'PIX',
    status: (cleanText(payload.status, 30) || 'AGUARDANDO_EMISSAO') as VendaDoc['status'],
    chave_idempotencia: chIdemp || `vnd_${vendaId}`,
    observacoes: cleanText(payload.observacoes, 1000),
    createdAt: nowTs,
    updatedAt: nowTs,
  });

  for (const pid of payload.passageiros_ids ?? []) {
    const pCli = await store.getDoc<Record<string, unknown>>('clientes', pid);
    if (pCli) {
      const vpId = generateId('vp');
      await store.setDoc('venda_passageiros', vpId, {
        id: vpId,
        id_venda: vendaId,
        id_cliente: pid,
        nome_passageiro: String(pCli.nome_completo || 'Passageiro').slice(0, 160),
        documento_mascarado: String(pCli.cpf_mascarado || ''),
        updatedAt: nowTs,
      });
    }
  }

  // Gera lançamentos financeiros apenas se o ator tiver permissão financeira (evita erro de regra se OPERACIONAL)
  const { user } = await requireAuthenticatedActor(store);
  if (checkPermissionOnUser(user, 'financeiro:escrever')) {
    const recId = generateId('lnc');
    await store.setDoc('lancamentos_financeiros', recId, {
      id: recId,
      tipo: 'RECEBER',
      origem: 'VENDA_INTERMEDIADA',
      id_origem: vendaId,
      id_cliente: payload.id_cliente_comprador,
      categoria: 'VENDA_PACOTE',
      descricao: `Recebimento venda ${codigo} — ${titulo}`.slice(0, 300),
      valor_centavos: liqCent,
      valor_liquidado_centavos: entradaCent,
      data_competencia: today,
      data_vencimento: cleanText(payload.data_ida, 24) || today,
      data_liquidacao: entradaCent >= liqCent ? today : '',
      forma_pagamento:
        cleanText(payload.forma_recebimento_padrao, 60) || 'PIX',
      status:
        entradaCent >= liqCent
          ? 'LIQUIDADO'
          : entradaCent > 0
            ? 'PARCIAL'
            : 'ABERTO',
      createdAt: nowTs,
      updatedAt: nowTs,
    });
    if (custoCent > 0) {
      const pagId = generateId('lnc');
      await store.setDoc('lancamentos_financeiros', pagId, {
        id: pagId,
        tipo: 'PAGAR',
        origem: 'REPASSE_FORNECEDOR',
        id_origem: vendaId,
        id_fornecedor: cleanText(payload.id_fornecedor_operadora, 128),
        categoria: 'REPASSE_OPERADORA',
        descricao: `Repasse fornecedor ${codigo} — ${titulo}`.slice(0, 300),
        valor_centavos: custoCent,
        valor_liquidado_centavos: 0,
        data_competencia: today,
        data_vencimento: cleanText(payload.data_ida, 24) || today,
        forma_pagamento: 'TRANSFERENCIA',
        status: 'ABERTO',
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'CRIAR_VENDA_INTERMEDIADA',
    aba_entidade: 'VENDAS',
    id_entidade: vendaId,
    dados_depois: { codigo_venda: codigo, titulo_pacote: titulo },
  });

  const det = await detalharVendaIntermediada(store, vendaId);
  return det.venda;
}

export async function atualizarStatusVendaIntermediada(
  store: OdysseyStore,
  payload: AtualizarStatusVendaIntermediadaPayload
): Promise<VendaIntermediadaRegistro> {
  const isCancel = payload.novo_status === 'CANCELADA';
  const { actor } = await requireAuthenticatedActor(
    store,
    isCancel ? 'vendas:cancelar' : 'vendas:escrever'
  );
  const venda = await store.getDoc<VendaDoc>('vendas', payload.id_venda);
  if (!venda) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Venda não encontrada.');
  }
  if (venda.status === 'CANCELADA' && payload.novo_status !== 'CANCELADA') {
    throw new OdysseyServiceError(
      'TRANSICAO_INVALIDA',
      'Venda cancelada não pode ser reativada.'
    );
  }

  await store.updateDoc('vendas', venda.id, {
    status: payload.novo_status as VendaDoc['status'],
    localizador_fornecedor: cleanText(
      payload.localizador_fornecedor ?? venda.localizador_fornecedor,
      80
    ),
    updatedAt: store.serverTimestampValue(),
  });

  await appendAuditRecord(store, null, actor, {
    acao: 'ATUALIZAR_STATUS_VENDA',
    aba_entidade: 'VENDAS',
    id_entidade: venda.id,
    motivo: payload.motivo || 'Atualização de status da venda intermediada',
    dados_antes: { status: venda.status },
    dados_depois: { status: payload.novo_status },
  });

  const det = await detalharVendaIntermediada(store, venda.id);
  return det.venda;
}

// ==================== DASHBOARD & RELATÓRIOS ====================

export async function obterResumoDashboard(
  store: OdysseyStore
): Promise<DashboardResumoResponse> {
  const { user } = await requireAuthenticatedActor(store);
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');
  const canAudit = checkPermissionOnUser(user, 'auditoria:ler');

  const [
    excursoes,
    reservas,
    resPax,
    vendas,
    leads,
    cotacoes,
    despesas,
    lancamentos,
    auditoria,
  ] = await Promise.all([
    store.listDocs<Record<string, unknown>>('excursoes', { limitCount: 300 }),
    store.listDocs<Record<string, unknown>>('reservas', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('reserva_passageiros', {
      limitCount: 1500,
    }),
    store.listDocs<VendaDoc>('vendas', { limitCount: 500 }),
    store.listDocs<CrmLeadDoc>('crm_leads', { limitCount: 500 }),
    store.listDocs<CotacaoDoc>('cotacoes', { limitCount: 500 }),
    canFinance
      ? store.listDocs<Record<string, unknown>>('despesas', { limitCount: 800 })
      : Promise.resolve([]),
    canFinance
      ? store.listDocs<Record<string, unknown>>('lancamentos_financeiros', {
          limitCount: 800,
        })
      : Promise.resolve([]),
    canAudit
      ? store.listDocs<Record<string, unknown>>('auditoria', { limitCount: 25 })
      : Promise.resolve([]),
  ]);

  const excAtivas = excursoes.filter(
    (e) => e.status !== 'CONCLUIDA' && e.status !== 'CANCELADA'
  );
  const resAtivas = reservas.filter(
    (r) => r.status_reserva !== 'CANCELADA' && r.status_reserva !== 'EXPIRADA'
  );
  const vendasAtivas = vendas.filter((v) => v.status !== 'CANCELADA');
  const paxAtivos = resPax.filter((rp) => rp.status === 'ATIVO');

  const capacidadeTotal = excAtivas.reduce(
    (acc, e) => acc + Math.max(0, Number(e.capacidade_legal_passageiros ?? 0)),
    0
  );
  const ocupacaoMedia =
    capacidadeTotal > 0
      ? roundPercent(
          (excAtivas.reduce(
            (acc, e) => acc + Math.max(0, Number(e.assentos_reservados_count ?? 0)),
            0
          ) /
            capacidadeTotal) *
            100
        )
      : 0;

  const leadsAtivos = leads.filter(
    (l) =>
      l.etapa_funil !== 'FECHADO_GANHO' && l.etapa_funil !== 'FECHADO_PERDIDO'
  ).length;
  const cotacoesAbertas = cotacoes.filter((c) =>
    ['RASCUNHO', 'ENVIADA', 'APROVADA'].includes(c.status)
  ).length;

  const alertas: AlertaOperacional[] = [];
  const today = store.nowIso().slice(0, 10);

  for (const e of excAtivas) {
    const cap = Number(e.capacidade_legal_passageiros ?? 0);
    const resCount = Number(e.assentos_reservados_count ?? 0);
    if (String(e.data_saida || '') >= today && cap > 0 && resCount / cap < 0.35) {
      alertas.push({
        id: `alt_ocup_${e.id}`,
        tipo: 'OCUPACAO_BAIXA',
        severidade: 'media',
        titulo: `${e.titulo} com ocupação abaixo de 35%`,
        destino_rota: 'excursoes',
      });
    }
  }
  const preReservasVencendo = resAtivas.filter(
    (r) => r.status_reserva === 'PRE_RESERVA' && r.expira_em && String(r.expira_em) <= store.nowIso()
  );
  if (preReservasVencendo.length > 0) {
    alertas.push({
      id: 'alt_prereserva_exp',
      tipo: 'PRE_RESERVAS_EXPIRADAS',
      severidade: 'alta',
      titulo: `${preReservasVencendo.length} pré-reserva(s) com validade vencida`,
      destino_rota: 'reservas',
    });
  }

  let valoresRecebidos: number | null = null;
  let valoresAReceber: number | null = null;
  let valoresAPagar: number | null = null;
  let resultadoProjetado: number | null = null;
  let comparativo: DashboardResumoResponse['comparativo_financeiro'] = null;

  if (canFinance) {
    const excReceitaCent = resAtivas.reduce(
      (acc, r) => acc + Number(r.valor_liquido_centavos ?? 0),
      0
    );
    const excRecebidoCent = resAtivas.reduce(
      (acc, r) => acc + Number(r.valor_pago_centavos ?? 0),
      0
    );
    const excAReceberCent = resAtivas.reduce(
      (acc, r) => acc + Number(r.saldo_pendente_centavos ?? 0),
      0
    );
    const excDespesasCent = despesas
      .filter((d) => d.status_pagamento !== 'CANCELADA')
      .reduce((acc, d) => acc + Number(d.valor_real_centavos ?? 0), 0);
    const excDespesasPagarCent = despesas
      .filter((d) => d.status_pagamento !== 'CANCELADA')
      .reduce(
        (acc, d) =>
          acc +
          Math.max(
            0,
            Number(d.valor_real_centavos ?? 0) - Number(d.valor_pago_centavos ?? 0)
          ),
        0
      );

    const vndBrutoCent = vendasAtivas.reduce(
      (acc, v) => acc + (v.valor_venda_bruto_centavos ?? v.valor_venda_liquido_centavos),
      0
    );
    const vndCustoCent = vendasAtivas.reduce(
      (acc, v) => acc + (v.custo_fornecedor_centavos ?? 0),
      0
    );
    const vndComissaoCent = vendasAtivas.reduce(
      (acc, v) => acc + (v.comissao_agencia_centavos ?? 0),
      0
    );
    const vndRecebidoCent = vendasAtivas.reduce(
      (acc, v) => acc + (v.valor_recebido_cliente_centavos ?? 0),
      0
    );

    const lancReceberPendCent = lancamentos
      .filter((l) => l.tipo === 'RECEBER' && l.status !== 'CANCELADO')
      .reduce(
        (acc, l) =>
          acc +
          Math.max(0, Number(l.valor_centavos ?? 0) - Number(l.valor_liquidado_centavos ?? 0)),
        0
      );
    const lancPagarPendCent = lancamentos
      .filter((l) => l.tipo === 'PAGAR' && l.status !== 'CANCELADO')
      .reduce(
        (acc, l) =>
          acc +
          Math.max(0, Number(l.valor_centavos ?? 0) - Number(l.valor_liquidado_centavos ?? 0)),
        0
      );
    const lancRecebidoAvulsoCent = lancamentos
      .filter((l) => l.tipo === 'RECEBER' && l.origem === 'AVULSO_AGENCIA' && l.status !== 'CANCELADO')
      .reduce((acc, l) => acc + Number(l.valor_liquidado_centavos ?? 0), 0);

    valoresRecebidos = fromCentavos(
      excRecebidoCent + vndRecebidoCent + lancRecebidoAvulsoCent
    );
    valoresAReceber = fromCentavos(excAReceberCent + lancReceberPendCent);
    valoresAPagar = fromCentavos(excDespesasPagarCent + lancPagarPendCent);
    resultadoProjetado = fromCentavos(
      excReceitaCent - excDespesasCent + vndComissaoCent
    );

    comparativo = {
      excursoes_receita: fromCentavos(excReceitaCent),
      excursoes_recebido: fromCentavos(excRecebidoCent),
      excursoes_despesas: fromCentavos(excDespesasCent),
      excursoes_resultado: fromCentavos(excReceitaCent - excDespesasCent),
      intermediadas_bruto: fromCentavos(vndBrutoCent),
      intermediadas_custo: fromCentavos(vndCustoCent),
      intermediadas_comissao: fromCentavos(vndComissaoCent),
      intermediadas_recebido: fromCentavos(vndRecebidoCent),
    };
  }

  return {
    kpis: {
      excursoes_ativas: excAtivas.length,
      reservas_ativas: resAtivas.length,
      vendas_intermediadas: vendasAtivas.length,
      passageiros_ativos: paxAtivos.length,
      ocupacao_media: ocupacaoMedia,
      leads_ativos: leadsAtivos,
      cotacoes_abertas: cotacoesAbertas,
      valores_recebidos: valoresRecebidos,
      valores_a_receber: valoresAReceber,
      valores_a_pagar: valoresAPagar,
      resultado_projetado: resultadoProjetado,
    },
    comparativo_financeiro: comparativo,
    alertas_operacionais: alertas,
    atividades_recentes: auditoria
      .sort((a, b) => String(b.data_hora || '').localeCompare(String(a.data_hora || '')))
      .slice(0, 10)
      .map((a) => ({
        id: String(a.id),
        data_hora: String(a.data_hora || ''),
        aba_entidade: String(a.aba_entidade || ''),
        acao: String(a.acao || ''),
        motivo: String(a.motivo || ''),
      })),
  };
}

export async function gerarRelatorioConsolidado(
  store: OdysseyStore,
  payload?: { data_inicio?: string; data_fim?: string }
): Promise<RelatorioConsolidadoResponse> {
  const { user } = await requireAuthenticatedActor(store);
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const dataInicio = cleanText(payload?.data_inicio, 24) || '2000-01-01';
  const dataFim = cleanText(payload?.data_fim, 24) || '2099-12-31';

  const [excursoes, reservas, despesas, vendas, leads, cotacoes, clientes, fornecedores] =
    await Promise.all([
      store.listDocs<Record<string, unknown>>('excursoes', { limitCount: 400 }),
      store.listDocs<Record<string, unknown>>('reservas', { limitCount: 1000 }),
      canFinance
        ? store.listDocs<Record<string, unknown>>('despesas', { limitCount: 1000 })
        : Promise.resolve([]),
      listarVendasIntermediadas(store),
      store.listDocs<CrmLeadDoc>('crm_leads', { limitCount: 1000 }),
      store.listDocs<CotacaoDoc>('cotacoes', { limitCount: 1000 }),
      store.listDocs<Record<string, unknown>>('clientes', { limitCount: 1000 }),
      store.listDocs<Record<string, unknown>>('fornecedores', { limitCount: 500 }),
    ]);

  const excFiltered = excursoes.filter((e) => {
    const ds = String(e.data_saida || '');
    return !ds || (ds >= dataInicio && ds <= dataFim);
  });

  const excReport = excFiltered.map((e) => {
    const id = String(e.id);
    const cap = Number(e.capacidade_legal_passageiros ?? 0);
    const pax = Number(e.assentos_reservados_count ?? 0);
    const resExc = reservas.filter(
      (r) => r.id_excursao === id && r.status_reserva !== 'CANCELADA'
    );
    const recCent = resExc.reduce(
      (acc, r) => acc + Number(r.valor_liquido_centavos ?? 0),
      0
    );
    const despCent = despesas
      .filter((d) => d.id_excursao === id && d.status_pagamento !== 'CANCELADA')
      .reduce((acc, d) => acc + Number(d.valor_real_centavos ?? 0), 0);

    return {
      id,
      codigo: String(e.codigo_excursao || ''),
      titulo: String(e.titulo || ''),
      destino: String(e.destino || ''),
      data_saida: String(e.data_saida || ''),
      ocupacao_pct: cap > 0 ? roundPercent((pax / cap) * 100) : 0,
      passageiros: pax,
      capacidade: cap,
      receita_contratada: canFinance ? fromCentavos(recCent) : null,
      despesas_incorridas: canFinance ? fromCentavos(despCent) : null,
      resultado_projetado: canFinance ? fromCentavos(recCent - despCent) : null,
      status: String(e.status || ''),
    };
  });

  const porEtapa: Record<string, number> = {};
  for (const l of leads) {
    porEtapa[l.etapa_funil] = (porEtapa[l.etapa_funil] || 0) + 1;
  }
  const ganhos = porEtapa.FECHADO_GANHO || 0;
  const perdidos = porEtapa.FECHADO_PERDIDO || 0;
  const cotConvertidas = cotacoes.filter((c) => c.status === 'CONVERTIDA').length;

  const cliMap = new Map(clientes.map((c) => [String(c.id), String(c.nome_completo || 'Cliente')]));
  const cliTotalCent = new Map<string, number>();
  if (canFinance) {
    for (const r of reservas) {
      if (r.status_reserva === 'CANCELADA') continue;
      const cid = String(r.id_cliente_titular || '');
      cliTotalCent.set(
        cid,
        (cliTotalCent.get(cid) || 0) + Number(r.valor_liquido_centavos ?? 0)
      );
    }
    for (const v of vendas) {
      if (v.status === 'CANCELADA') continue;
      cliTotalCent.set(
        v.id_cliente_comprador,
        (cliTotalCent.get(v.id_cliente_comprador) || 0) +
          toCentavos(v.valor_venda_liquido)
      );
    }
  }

  const rankingClientes = canFinance
    ? Array.from(cliTotalCent.entries())
        .map(([id_cliente, cent]) => ({
          id_cliente,
          nome: cliMap.get(id_cliente) || 'Cliente',
          valor_total: fromCentavos(cent),
        }))
        .sort((a, b) => b.valor_total - a.valor_total)
        .slice(0, 10)
    : [];

  const fornMap = new Map(
    fornecedores.map((f) => [
      String(f.id),
      String(f.nome_fantasia || f.razao_social_ou_nome || 'Fornecedor'),
    ])
  );
  const fornTotalCent = new Map<string, number>();
  if (canFinance) {
    for (const d of despesas) {
      if (!d.id_fornecedor || d.status_pagamento === 'CANCELADA') continue;
      const fid = String(d.id_fornecedor);
      fornTotalCent.set(
        fid,
        (fornTotalCent.get(fid) || 0) + Number(d.valor_real_centavos ?? 0)
      );
    }
    for (const v of vendas) {
      if (!v.id_fornecedor_operadora || v.status === 'CANCELADA') continue;
      fornTotalCent.set(
        v.id_fornecedor_operadora,
        (fornTotalCent.get(v.id_fornecedor_operadora) || 0) +
          toCentavos(v.custo_fornecedor ?? 0)
      );
    }
  }

  const rankingFornecedores = canFinance
    ? Array.from(fornTotalCent.entries())
        .map(([id_fornecedor, cent]) => ({
          id_fornecedor,
          nome: fornMap.get(id_fornecedor) || 'Fornecedor',
          volume_compras: fromCentavos(cent),
        }))
        .sort((a, b) => b.volume_compras - a.volume_compras)
        .slice(0, 10)
    : [];

  return {
    pode_ver_financeiro: canFinance,
    periodo: { data_inicio: dataInicio, data_fim: dataFim },
    excursoes: excReport,
    vendas_intermediadas: vendas.filter(
      (v) => !v.data_ida || (v.data_ida >= dataInicio && v.data_ida <= dataFim)
    ),
    funil_crm: {
      total_leads: leads.length,
      ganhos,
      perdidos,
      taxa_conversao_pct:
        leads.length > 0 ? roundPercent((ganhos / leads.length) * 100) : 0,
      por_etapa: porEtapa,
      total_cotacoes: cotacoes.length,
      cotacoes_convertidas: cotConvertidas,
    },
    ranking_clientes: rankingClientes,
    ranking_fornecedores: rankingFornecedores,
  };
}
