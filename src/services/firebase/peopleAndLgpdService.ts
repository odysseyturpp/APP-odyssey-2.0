import { fromCentavos } from '../../lib/odyssey/money';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import {
  assertNonEmpty,
  cleanText,
  computeCategoriaEtaria,
  generateId,
  maskCpf,
  maskDocument,
  nextSequentialCode,
  normalizeEmail,
} from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyStore,
} from './storeAdapter';
import type {
  AnonimizarTitularPayload,
  ClienteRegistro,
  CotacaoRegistro,
  CrmLeadRegistro,
  ListarPassageirosPayload,
  PassageiroRegistro,
  PessoaCentralDetalheResponse,
  SalvarClientePayload,
  SalvarPassageiroPayload,
  VincularPassageiroDePessoaPayload,
} from '../../types/odyssey';

interface ClienteDoc {
  id: string;
  codigo_cliente?: string;
  nome_completo: string;
  cpf_mascarado?: string;
  rg_mascarado?: string;
  data_nascimento?: string;
  telefone_whatsapp?: string;
  email?: string;
  cidade_uf?: string;
  endereco?: string;
  observacoes?: string;
  origem_cadastro?: string;
  origem_contato?: string;
  base_legal_tratamento?: string;
  finalidade_tratamento?: string;
  consentimento_marketing?: boolean;
  eh_cliente_principal?: boolean;
  eh_passageiro?: boolean;
  eh_lead?: boolean;
  anonimizado?: boolean;
  data_anonimizacao?: string;
  status: 'ATIVO' | 'INATIVO' | 'BLOQUEADO';
  createdAt?: string;
  updatedAt?: string;
}

interface ClienteSensivelDoc {
  id: string;
  id_cliente: string;
  cpf_numero?: string;
  rg_numero?: string;
  observacao_sensivel_restrita?: string;
  updatedAt?: string;
}

interface PassageiroDoc {
  id: string;
  id_cliente?: string;
  id_responsavel_financeiro?: string;
  papel_vinculo?: string;
  nome_completo: string;
  data_nascimento?: string;
  categoria_etaria: 'ADULTO' | 'CRIANCA' | 'CRIANCA_COLO' | 'IDOSO';
  crianca_colo: boolean;
  documento_tipo?: string;
  orgao_emissor?: string;
  documento_mascarado?: string;
  telefone?: string;
  ponto_embarque_padrao?: string;
  necessidade_especial?: string;
  contato_emergencia?: string;
  contato_emergencia_nome?: string;
  contato_emergencia_telefone?: string;
  possui_observacao_embarque?: boolean;
  base_legal_tratamento?: string;
  finalidade_tratamento?: string;
  consentimento_marketing?: boolean;
  status: 'ATIVO' | 'INATIVO';
  createdAt?: string;
  updatedAt?: string;
}

interface PassageiroSensivelDoc {
  id: string;
  id_passageiro: string;
  documento_numero?: string;
  observacao_sensivel_restrita?: string;
  updatedAt?: string;
}

interface DependenteDoc {
  id: string;
  id_cliente_titular: string;
  id_passageiro?: string;
  nome_completo: string;
  parentesco?: string;
  data_nascimento?: string;
  crianca_colo?: boolean;
  documento_tipo?: string;
  documento_mascarado?: string;
  status: 'ATIVO' | 'INATIVO';
  createdAt?: string;
  updatedAt?: string;
}

function toClienteDto(
  doc: ClienteDoc,
  sens?: ClienteSensivelDoc | null,
  includeFullDoc = false
): ClienteRegistro {
  return {
    id: doc.id,
    codigo_cliente: doc.codigo_cliente || '',
    nome_completo: doc.nome_completo,
    cpf_mascarado: doc.cpf_mascarado || '',
    cpf_numero: includeFullDoc ? sens?.cpf_numero || '' : undefined,
    data_nascimento: doc.data_nascimento || '',
    telefone_whatsapp: doc.telefone_whatsapp || '',
    email: doc.email || '',
    cidade_uf: doc.cidade_uf || '',
    origem_contato: doc.origem_contato || doc.origem_cadastro || '',
    base_legal_tratamento: doc.base_legal_tratamento || 'EXECUCAO_CONTRATO',
    finalidade_tratamento: doc.finalidade_tratamento || '',
    consentimento_marketing: Boolean(doc.consentimento_marketing),
    anonimizado: Boolean(doc.anonimizado),
    observacoes: doc.observacoes || '',
    status: doc.status,
    criado_em: doc.createdAt || '',
    atualizado_em: doc.updatedAt || '',
  };
}

function toPassageiroDto(
  doc: PassageiroDoc,
  sens?: PassageiroSensivelDoc | null,
  includeFullDoc = false,
  includeSensitiveObs = false
): PassageiroRegistro {
  return {
    id: doc.id,
    id_cliente_pessoa: doc.id_cliente || '',
    id_cliente_responsavel_padrao: doc.id_responsavel_financeiro || '',
    papel_vinculo: doc.papel_vinculo || (doc.id_cliente && doc.id_responsavel_financeiro && doc.id_cliente === doc.id_responsavel_financeiro ? 'PROPRIO' : 'DEPENDENTE'),
    nome_completo: doc.nome_completo,
    categoria_etaria: doc.categoria_etaria,
    crianca_colo: doc.crianca_colo,
    documento_tipo: doc.documento_tipo || 'RG',
    documento_mascarado: doc.documento_mascarado || '',
    documento_numero: includeFullDoc ? sens?.documento_numero || '' : undefined,
    orgao_emissor: doc.orgao_emissor || '',
    data_nascimento: doc.data_nascimento || '',
    telefone_contato: doc.telefone || '',
    contato_emergencia_nome: doc.contato_emergencia_nome || doc.contato_emergencia || '',
    contato_emergencia_telefone: doc.contato_emergencia_telefone || '',
    possui_observacao_embarque: Boolean(doc.possui_observacao_embarque),
    observacao_sensivel_restrita: includeSensitiveObs
      ? sens?.observacao_sensivel_restrita || ''
      : undefined,
    status: doc.status,
  };
}

export async function listarClientes(
  store: OdysseyStore
): Promise<ClienteRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'clientes:ler');
  const canFullDoc = checkPermissionOnUser(user, 'clientes:documento_completo');

  const [clientes, sensiveis] = await Promise.all([
    store.listDocs<ClienteDoc>('clientes', { limitCount: 1000 }),
    canFullDoc
      ? store.listDocs<ClienteSensivelDoc>('clientes_sensivel', { limitCount: 1000 })
      : Promise.resolve([]),
  ]);

  const sensMap = new Map(sensiveis.map((s) => [s.id_cliente || s.id, s]));
  return clientes
    .filter((c) => c.status !== 'INATIVO' || true)
    .map((c) => toClienteDto(c, sensMap.get(c.id), canFullDoc))
    .sort((a, b) => a.nome_completo.localeCompare(b.nome_completo, 'pt-BR'));
}

export async function salvarCliente(
  store: OdysseyStore,
  payload: SalvarClientePayload
): Promise<ClienteRegistro> {
  const { user, actor } = await requireAuthenticatedActor(store, 'clientes:escrever');
  const nome = assertNonEmpty(payload.nome_completo, 'nome_completo');
  const whatsapp = assertNonEmpty(payload.telefone_whatsapp, 'telefone_whatsapp');
  const existing = payload.id
    ? await store.getDoc<ClienteDoc>('clientes', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cliente não encontrado.');
  }

  const id = existing ? existing.id : generateId('cli');
  const codigo =
    existing?.codigo_cliente ||
    (await nextSequentialCode(store, null, 'clientes', 'CLI', 4));

  const cpfRaw = cleanText(payload.cpf_numero, 32);
  const cpfMasked = cpfRaw ? maskCpf(cpfRaw) : existing?.cpf_mascarado || '';
  const status: ClienteDoc['status'] =
    payload.status === 'INATIVO' || payload.status === 'BLOQUEADO'
      ? payload.status
      : existing?.status || 'ATIVO';

  const nowTs = store.serverTimestampValue();
  const baseFields: Record<string, unknown> = {
    nome_completo: nome.slice(0, 160),
    cpf_mascarado: cpfMasked,
    data_nascimento: cleanText(payload.data_nascimento, 24) || existing?.data_nascimento || '',
    telefone_whatsapp: whatsapp.slice(0, 40),
    email: normalizeEmail(payload.email ?? existing?.email),
    cidade_uf: cleanText(payload.cidade_uf ?? existing?.cidade_uf, 100),
    origem_contato: cleanText(payload.origem_contato ?? existing?.origem_contato, 60),
    base_legal_tratamento:
      cleanText(payload.base_legal_tratamento, 80) ||
      existing?.base_legal_tratamento ||
      'EXECUCAO_CONTRATO',
    finalidade_tratamento:
      cleanText(payload.finalidade_tratamento, 300) ||
      existing?.finalidade_tratamento ||
      'Gestão comercial e operacional de reservas e viagens',
    consentimento_marketing:
      payload.consentimento_marketing ?? existing?.consentimento_marketing ?? false,
    eh_cliente_principal: existing?.eh_cliente_principal ?? true,
    eh_passageiro: existing?.eh_passageiro ?? false,
    eh_lead: existing?.eh_lead ?? false,
    anonimizado: existing?.anonimizado ?? false,
    observacoes: cleanText(payload.observacoes ?? existing?.observacoes, 1000),
    status,
    updatedAt: nowTs,
  };

  const docData: Record<string, unknown> = {
    id,
    codigo_cliente: codigo,
    ...baseFields,
    createdAt: existing?.createdAt || nowTs,
  };

  if (existing) {
    await store.updateDoc('clientes', id, baseFields);
  } else {
    await store.setDoc('clientes', id, {
      id,
      codigo_cliente: codigo,
      ...baseFields,
      createdAt: nowTs,
    });
  }

  let savedSens: ClienteSensivelDoc | null = null;
  if (cpfRaw) {
    const canFullDoc = checkPermissionOnUser(user, 'clientes:documento_completo');
    const prevSens = canFullDoc
      ? await store.getDoc<ClienteSensivelDoc>('clientes_sensivel', id)
      : null;
    const sensPayload: Record<string, unknown> = {
      id,
      id_cliente: id,
      cpf_numero: cpfRaw,
      rg_numero: prevSens?.rg_numero || '',
      observacao_sensivel_restrita: prevSens?.observacao_sensivel_restrita || '',
      updatedAt: nowTs,
    };
    await store.setDoc('clientes_sensivel', id, sensPayload);
    savedSens = sensPayload as unknown as ClienteSensivelDoc;
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'ATUALIZAR_CLIENTE' : 'CRIAR_CLIENTE',
    aba_entidade: 'CLIENTES',
    id_entidade: id,
    dados_antes: existing ? { nome_completo: existing.nome_completo, status: existing.status } : undefined,
    dados_depois: { nome_completo: nome, status, codigo_cliente: codigo },
  });

  const canFull = checkPermissionOnUser(user, 'clientes:documento_completo');
  const saved = await store.getDoc<ClienteDoc>('clientes', id);
  return toClienteDto(saved || (docData as unknown as ClienteDoc), savedSens, canFull);
}

export async function excluirCliente(
  store: OdysseyStore,
  payload: { id_cliente?: string; id?: string; motivo?: string }
): Promise<{ ok: boolean; id: string; excluido_logico: boolean; excluido_em: string }> {
  const { actor } = await requireAuthenticatedActor(store, 'clientes:escrever');
  const id = cleanText(payload.id_cliente || payload.id, 128);
  if (!id) {
    throw new OdysseyServiceError('VALIDACAO_OBRIGATORIA', 'Informe o ID do cliente.');
  }
  const existing = await store.getDoc<ClienteDoc>('clientes', id);
  if (!existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cliente não encontrado.');
  }

  const nowIso = store.nowIso();
  await store.updateDoc('clientes', id, {
    status: 'INATIVO',
    updatedAt: store.serverTimestampValue(),
  });

  await appendAuditRecord(store, null, actor, {
    acao: 'EXCLUSAO_LOGICA_CLIENTE',
    aba_entidade: 'CLIENTES',
    id_entidade: id,
    motivo: payload.motivo || 'Inativação lógica de cliente',
    dados_antes: { status: existing.status },
    dados_depois: { status: 'INATIVO' },
  });

  return {
    ok: true,
    id,
    excluido_logico: true,
    excluido_em: nowIso,
  };
}

export async function listarPassageiros(
  store: OdysseyStore,
  payload?: ListarPassageirosPayload
): Promise<PassageiroRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'passageiros:ler');
  const canFullDoc = checkPermissionOnUser(user, 'passageiros:documento_completo');
  const canSensitive = checkPermissionOnUser(user, 'passageiros:sensivel');

  const [passageiros, sensiveis, resPaxList] = await Promise.all([
    store.listDocs<PassageiroDoc>('passageiros', { limitCount: 1000 }),
    canFullDoc || canSensitive
      ? store.listDocs<PassageiroSensivelDoc>('passageiros_sensivel', {
          limitCount: 1000,
        })
      : Promise.resolve([]),
    payload?.id_excursao
      ? store.listDocs<{ id_passageiro: string; status: string }>('reserva_passageiros', {
          filters: [{ field: 'id_excursao', op: '==', value: payload.id_excursao }],
          limitCount: 1000,
        })
      : Promise.resolve([]),
  ]);

  const allowedIdsByExc = payload?.id_excursao
    ? new Set(
        resPaxList
          .filter((rp) => rp.status === 'ATIVO')
          .map((rp) => rp.id_passageiro)
      )
    : null;

  const sensMap = new Map(sensiveis.map((s) => [s.id_passageiro || s.id, s]));

  return passageiros
    .filter((p) => {
      if (allowedIdsByExc && !allowedIdsByExc.has(p.id)) return false;
      if (
        payload?.id_cliente &&
        p.id_cliente !== payload.id_cliente &&
        p.id_responsavel_financeiro !== payload.id_cliente
      ) {
        return false;
      }
      return true;
    })
    .map((p) => toPassageiroDto(p, sensMap.get(p.id), canFullDoc, canSensitive))
    .sort((a, b) => a.nome_completo.localeCompare(b.nome_completo, 'pt-BR'));
}

export async function salvarPassageiro(
  store: OdysseyStore,
  payload: SalvarPassageiroPayload
): Promise<PassageiroRegistro> {
  const { user, actor } = await requireAuthenticatedActor(
    store,
    'passageiros:escrever'
  );
  const nome = assertNonEmpty(payload.nome_completo, 'nome_completo');
  const docTipo = cleanText(payload.documento_tipo, 40) || 'RG';
  const existing = payload.id
    ? await store.getDoc<PassageiroDoc>('passageiros', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Passageiro não encontrado.');
  }

  const id = existing ? existing.id : generateId('pax');
  const dataNascimento = cleanText(
    payload.data_nascimento ?? existing?.data_nascimento,
    24
  );
  const etaria = computeCategoriaEtaria(dataNascimento);
  const docRaw = cleanText(payload.documento_numero, 40);
  const docMasked = docRaw
    ? maskDocument(docRaw)
    : existing?.documento_mascarado || '';
  const obsSensivel = cleanText(payload.observacao_sensivel_restrita, 1000);
  const idClientePessoa = cleanText(
    payload.id_cliente_pessoa ?? existing?.id_cliente,
    128
  );
  const idResponsavel = cleanText(
    payload.id_cliente_responsavel_padrao ?? existing?.id_responsavel_financeiro,
    128
  );
  const papelVinculo =
    idClientePessoa && idResponsavel && idClientePessoa === idResponsavel
      ? 'PROPRIO'
      : idResponsavel
        ? 'DEPENDENTE'
        : existing?.papel_vinculo || 'PROPRIO';

  const nowTs = store.serverTimestampValue();
  const paxMutableFields: Record<string, unknown> = {
    id_cliente: idClientePessoa,
    id_responsavel_financeiro: idResponsavel,
    papel_vinculo: papelVinculo,
    nome_completo: nome.slice(0, 160),
    data_nascimento: dataNascimento,
    categoria_etaria: etaria.categoria_etaria,
    crianca_colo: etaria.crianca_colo,
    documento_tipo: docTipo,
    orgao_emissor: cleanText(payload.orgao_emissor ?? existing?.orgao_emissor, 40),
    documento_mascarado: docMasked,
    telefone: cleanText(payload.telefone_contato ?? existing?.telefone, 40),
    contato_emergencia_nome: cleanText(
      payload.contato_emergencia_nome ?? existing?.contato_emergencia_nome,
      160
    ),
    contato_emergencia_telefone: cleanText(
      payload.contato_emergencia_telefone ?? existing?.contato_emergencia_telefone,
      40
    ),
    possui_observacao_embarque:
      Boolean(obsSensivel) || Boolean(existing?.possui_observacao_embarque),
    base_legal_tratamento:
      cleanText(payload.base_legal_tratamento, 80) ||
      existing?.base_legal_tratamento ||
      'OBRIGACAO_LEGAL_ANTT',
    finalidade_tratamento:
      cleanText(payload.finalidade_tratamento, 300) ||
      existing?.finalidade_tratamento ||
      'Lista de passageiros e manifesto ANTT',
    consentimento_marketing:
      payload.consentimento_marketing ?? existing?.consentimento_marketing ?? false,
    status: payload.status === 'INATIVO' ? 'INATIVO' : existing?.status || 'ATIVO',
    updatedAt: nowTs,
  };
  const paxDoc: Record<string, unknown> = {
    id,
    ...paxMutableFields,
    createdAt: existing?.createdAt || nowTs,
  };

  if (existing) {
    await store.updateDoc('passageiros', id, paxMutableFields);
  } else {
    await store.setDoc('passageiros', id, {
      id,
      ...paxMutableFields,
      createdAt: nowTs,
    });
  }

  // Sincroniza registro de dependente quando vinculado a um responsável distinto
  if (idResponsavel && idResponsavel !== idClientePessoa) {
    const depId = `dep_${id}`;
    const depExisting = await store.getDoc<DependenteDoc>('dependentes', depId);
    const parentExists = await store.getDoc<ClienteDoc>('clientes', idResponsavel);
    if (parentExists) {
      const depMutableFields: Record<string, unknown> = {
        id_passageiro: id,
        nome_completo: nome.slice(0, 160),
        parentesco: depExisting?.parentesco || 'DEPENDENTE',
        data_nascimento: dataNascimento,
        crianca_colo: etaria.crianca_colo,
        documento_tipo: docTipo,
        documento_mascarado: docMasked,
        status: paxDoc.status,
        updatedAt: nowTs,
      };
      if (depExisting) {
        await store.updateDoc('dependentes', depId, depMutableFields);
      } else {
        await store.setDoc('dependentes', depId, {
          id: depId,
          id_cliente_titular: idResponsavel,
          ...depMutableFields,
          createdAt: nowTs,
        });
      }
    }
  }

  let savedSens: PassageiroSensivelDoc | null = null;
  if (docRaw || obsSensivel) {
    const canReadExistingSens =
      checkPermissionOnUser(user, 'passageiros:documento_completo') ||
      checkPermissionOnUser(user, 'passageiros:sensivel');
    const prevSens = canReadExistingSens
      ? await store.getDoc<PassageiroSensivelDoc>('passageiros_sensivel', id)
      : null;
    const sensData: Record<string, unknown> = {
      id,
      id_passageiro: id,
      documento_numero: docRaw || prevSens?.documento_numero || '',
      observacao_sensivel_restrita:
        obsSensivel || prevSens?.observacao_sensivel_restrita || '',
      updatedAt: nowTs,
    };
    await store.setDoc('passageiros_sensivel', id, sensData);
    savedSens = sensData as unknown as PassageiroSensivelDoc;
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'ATUALIZAR_PASSAGEIRO' : 'CRIAR_PASSAGEIRO',
    aba_entidade: 'PASSAGEIROS',
    id_entidade: id,
    dados_depois: { nome_completo: nome, categoria_etaria: etaria.categoria_etaria },
  });

  const canFullDoc = checkPermissionOnUser(user, 'passageiros:documento_completo');
  const canSensitive = checkPermissionOnUser(user, 'passageiros:sensivel');
  const saved = await store.getDoc<PassageiroDoc>('passageiros', id);
  return toPassageiroDto(
    saved || (paxDoc as unknown as PassageiroDoc),
    savedSens,
    canFullDoc,
    canSensitive
  );
}

export async function detalharPessoaCentral(
  store: OdysseyStore,
  id_cliente: string
): Promise<PessoaCentralDetalheResponse> {
  const { user } = await requireAuthenticatedActor(store, 'clientes:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');
  const canFullDoc = checkPermissionOnUser(user, 'clientes:documento_completo');
  const canPaxFullDoc = checkPermissionOnUser(user, 'passageiros:documento_completo');
  const canPaxSensitive = checkPermissionOnUser(user, 'passageiros:sensivel');

  const cliente = await store.getDoc<ClienteDoc>('clientes', id_cliente);
  if (!cliente) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pessoa não encontrada.');
  }

  const [
    clienteSens,
    passageiros,
    paxSensiveis,
    reservas,
    resPax,
    excursoes,
    vendas,
    vendaPax,
    leads,
    cotacoes,
  ] = await Promise.all([
    canFullDoc
      ? store.getDoc<ClienteSensivelDoc>('clientes_sensivel', id_cliente)
      : Promise.resolve(null),
    store.listDocs<PassageiroDoc>('passageiros', { limitCount: 1000 }),
    canPaxFullDoc || canPaxSensitive
      ? store.listDocs<PassageiroSensivelDoc>('passageiros_sensivel', {
          limitCount: 1000,
        })
      : Promise.resolve([]),
    store.listDocs<Record<string, unknown>>('reservas', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('reserva_passageiros', {
      limitCount: 1500,
    }),
    store.listDocs<Record<string, unknown>>('excursoes', { limitCount: 400 }),
    store.listDocs<Record<string, unknown>>('vendas', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('venda_passageiros', {
      limitCount: 1500,
    }),
    store.listDocs<Record<string, unknown>>('crm_leads', {
      filters: [{ field: 'id_cliente', op: '==', value: id_cliente }],
      limitCount: 200,
    }),
    store.listDocs<Record<string, unknown>>('cotacoes', {
      filters: [{ field: 'id_cliente', op: '==', value: id_cliente }],
      limitCount: 200,
    }),
  ]);

  const paxSensMap = new Map(paxSensiveis.map((s) => [s.id_passageiro || s.id, s]));
  const passageirosPessoa = passageiros.filter(
    (p) =>
      p.id_cliente === id_cliente || p.id_responsavel_financeiro === id_cliente
  );
  const passageiroProprioRaw =
    passageirosPessoa.find((p) => p.id_cliente === id_cliente) || null;
  const dependentesRaw = passageirosPessoa.filter(
    (p) =>
      p.id_responsavel_financeiro === id_cliente && p.id_cliente !== id_cliente
  );

  const paxDtos = passageirosPessoa.map((p) =>
    toPassageiroDto(p, paxSensMap.get(p.id), canPaxFullDoc, canPaxSensitive)
  );
  const proprioDto = passageiroProprioRaw
    ? toPassageiroDto(
        passageiroProprioRaw,
        paxSensMap.get(passageiroProprioRaw.id),
        canPaxFullDoc,
        canPaxSensitive
      )
    : null;
  const dependentesDto = dependentesRaw.map((p) =>
    toPassageiroDto(p, paxSensMap.get(p.id), canPaxFullDoc, canPaxSensitive)
  );

  const paxIdSet = new Set(passageirosPessoa.map((p) => p.id));
  const excMap = new Map(excursoes.map((e) => [String(e.id), e]));

  const resPaxByReserva = new Map<string, Array<Record<string, unknown>>>();
  for (const rp of resPax) {
    const rid = String(rp.id_reserva || '');
    if (!resPaxByReserva.has(rid)) resPaxByReserva.set(rid, []);
    resPaxByReserva.get(rid)!.push(rp);
  }

  const reservasRelacionadas: PessoaCentralDetalheResponse['reservas'] = [];
  for (const r of reservas) {
    const rid = String(r.id);
    const isBuyer = String(r.id_cliente_titular || '') === id_cliente;
    const itens = resPaxByReserva.get(rid) || [];
    const hasOwnPax = Boolean(
      passageiroProprioRaw &&
        itens.some((i) => String(i.id_passageiro) === passageiroProprioRaw.id)
    );
    const hasAnyDependentPax = itens.some((i) => paxIdSet.has(String(i.id_passageiro)));
    if (!isBuyer && !hasOwnPax && !hasAnyDependentPax) continue;

    const exc = excMap.get(String(r.id_excursao || ''));
    const papel =
      isBuyer && hasOwnPax
        ? 'COMPRADOR_E_PASSAGEIRO'
        : isBuyer
          ? 'COMPRADOR'
          : 'PASSAGEIRO';

    reservasRelacionadas.push({
      id: rid,
      codigo_reserva: String(r.codigo_reserva || rid),
      id_excursao: String(r.id_excursao || ''),
      excursao_titulo: String(exc?.titulo || 'Excursão'),
      destino: String(exc?.destino || ''),
      data_saida: String(exc?.data_saida || ''),
      papel,
      responsavel_financeiro: isBuyer,
      inclui_dependentes: hasAnyDependentPax && dependentesRaw.length > 0,
      valor_total_liquido: canFinance
        ? fromCentavos(r.valor_liquido_centavos ?? 0)
        : 0,
      valor_liquido_recebido: canFinance
        ? fromCentavos(r.valor_pago_centavos ?? 0)
        : 0,
      saldo_devedor: canFinance
        ? fromCentavos(r.saldo_pendente_centavos ?? 0)
        : 0,
      status: String(r.status_reserva || ''),
      data_reserva: String(r.data_reserva || r.createdAt || ''),
    });
  }

  const vendaPaxByVenda = new Map<string, Array<Record<string, unknown>>>();
  for (const vp of vendaPax) {
    const vid = String(vp.id_venda || '');
    if (!vendaPaxByVenda.has(vid)) vendaPaxByVenda.set(vid, []);
    vendaPaxByVenda.get(vid)!.push(vp);
  }

  const vendasRelacionadas: PessoaCentralDetalheResponse['vendas_intermediadas'] = [];
  for (const v of vendas) {
    const vid = String(v.id);
    const isBuyer = String(v.id_cliente_comprador || '') === id_cliente;
    const itens = vendaPaxByVenda.get(vid) || [];
    const isPax = itens.some((i) => String(i.id_cliente || '') === id_cliente);
    if (!isBuyer && !isPax) continue;

    vendasRelacionadas.push({
      id: vid,
      codigo_venda: String(v.codigo_venda || vid),
      titulo_pacote: String(v.titulo_pacote || ''),
      destino: String(v.destino || ''),
      data_ida: String(v.data_ida || ''),
      papel: isBuyer && isPax ? 'COMPRADOR_E_PASSAGEIRO' : isBuyer ? 'COMPRADOR' : 'PASSAGEIRO',
      valor_venda_liquido: canFinance
        ? fromCentavos(v.valor_venda_liquido_centavos ?? 0)
        : 0,
      valor_recebido: canFinance
        ? fromCentavos(v.valor_recebido_cliente_centavos ?? 0)
        : 0,
      saldo_receber_cliente: canFinance
        ? fromCentavos(v.saldo_receber_cliente_centavos ?? 0)
        : 0,
      status: String(v.status || ''),
    });
  }

  const totalGasto = canFinance
    ? reservasRelacionadas
        .filter((r) => r.responsavel_financeiro && r.status !== 'CANCELADA')
        .reduce((acc, r) => acc + r.valor_total_liquido, 0) +
      vendasRelacionadas
        .filter((v) => v.status !== 'CANCELADA' && v.papel !== 'PASSAGEIRO')
        .reduce((acc, v) => acc + v.valor_venda_liquido, 0)
    : null;

  const saldoPendente = canFinance
    ? reservasRelacionadas
        .filter((r) => r.responsavel_financeiro && r.status !== 'CANCELADA')
        .reduce((acc, r) => acc + (r.saldo_devedor || 0), 0) +
      vendasRelacionadas
        .filter((v) => v.status !== 'CANCELADA' && v.papel !== 'PASSAGEIRO')
        .reduce((acc, v) => acc + (v.saldo_receber_cliente || 0), 0)
    : null;

  return {
    pessoa: toClienteDto(cliente, clienteSens, canFullDoc),
    passageiro_proprio: proprioDto,
    dependentes_vinculados: dependentesDto,
    passageiros_vinculados: paxDtos,
    reservas: reservasRelacionadas,
    vendas_intermediadas: vendasRelacionadas,
    leads: leads.map(
      (l): CrmLeadRegistro => ({
        id: String(l.id),
        codigo_oportunidade: String(l.codigo_oportunidade || ''),
        id_cliente: String(l.id_cliente || ''),
        nome_contato: cliente.nome_completo,
        telefone_whatsapp: cliente.telefone_whatsapp || '',
        email: cliente.email || '',
        titulo_oportunidade: String(l.titulo_oportunidade || ''),
        tipo_interesse: String(l.tipo_interesse || 'PACOTE'),
        id_produto: String(l.id_produto || ''),
        id_excursao: String(l.id_excursao || ''),
        destino_interesse: String(l.destino_interesse || ''),
        data_prevista_viagem: String(l.data_prevista_viagem || ''),
        qtd_adultos: Number(l.qtd_adultos || 1),
        qtd_criancas: Number(l.qtd_criancas || 0),
        valor_estimado: canFinance ? fromCentavos(l.valor_estimado_centavos ?? 0) : 0,
        origem_lead: String(l.origem_lead || ''),
        etapa_funil: String(l.etapa_funil || 'NOVO_CONTATO'),
        prioridade: String(l.prioridade || 'MEDIA'),
        proximo_followup_em: String(l.proximo_followup_em || ''),
        observacoes: String(l.observacoes || ''),
        motivo_perda: String(l.motivo_perda || ''),
        status: String(l.etapa_funil || 'NOVO_CONTATO'),
        criado_em: String(l.createdAt || ''),
        atualizado_em: String(l.updatedAt || ''),
      })
    ),
    cotacoes: cotacoes.map(
      (c): CotacaoRegistro => ({
        id: String(c.id),
        codigo_cotacao: String(c.codigo_cotacao || ''),
        id_cliente: String(c.id_cliente || ''),
        cliente_nome: cliente.nome_completo,
        id_lead: String(c.id_lead || ''),
        titulo: String(c.titulo || ''),
        destino: String(c.destino || ''),
        data_ida: String(c.data_ida || ''),
        data_volta: String(c.data_volta || ''),
        qtd_passageiros: Number(c.qtd_passageiros || 1),
        validade_ate: String(c.validade_ate || ''),
        status: String(c.status || 'RASCUNHO'),
        opcoes: [],
        criado_em: String(c.createdAt || ''),
      })
    ),
    resumo: {
      pode_ver_financeiro: canFinance,
      total_compras: reservasRelacionadas.length + vendasRelacionadas.length,
      total_gasto: totalGasto !== null ? Number(totalGasto.toFixed(2)) : null,
      saldo_pendente:
        saldoPendente !== null ? Number(saldoPendente.toFixed(2)) : null,
      total_leads: leads.length,
      total_cotacoes: cotacoes.length,
    },
  };
}

export async function vincularOuCriarPassageiroDePessoa(
  store: OdysseyStore,
  payload: VincularPassageiroDePessoaPayload
): Promise<PassageiroRegistro> {
  const { user, actor } = await requireAuthenticatedActor(
    store,
    'passageiros:escrever'
  );
  const cliente = await store.getDoc<ClienteDoc>('clientes', payload.id_cliente);
  if (!cliente) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cliente não encontrado.');
  }

  const passageiros = await store.listDocs<PassageiroDoc>('passageiros', {
    filters: [{ field: 'id_cliente', op: '==', value: cliente.id }],
    limitCount: 20,
  });
  const canFullDoc = checkPermissionOnUser(user, 'passageiros:documento_completo');
  const canSensitive = checkPermissionOnUser(user, 'passageiros:sensivel');

  if (passageiros.length > 0) {
    const existing = passageiros[0];
    const sens =
      canFullDoc || canSensitive
        ? await store.getDoc<PassageiroSensivelDoc>(
            'passageiros_sensivel',
            existing.id
          )
        : null;
    return toPassageiroDto(existing, sens, canFullDoc, canSensitive);
  }

  const canClientFull = checkPermissionOnUser(user, 'clientes:documento_completo');
  const clienteSens = canClientFull
    ? await store.getDoc<ClienteSensivelDoc>('clientes_sensivel', cliente.id)
    : null;

  const docNum =
    cleanText(payload.documento_numero, 40) || clienteSens?.cpf_numero || '';
  const created = await salvarPassageiro(store, {
    id_cliente_pessoa: cliente.id,
    id_cliente_responsavel_padrao:
      cleanText(payload.id_cliente_responsavel_padrao, 128) || cliente.id,
    nome_completo: cliente.nome_completo,
    documento_tipo:
      cleanText(payload.documento_tipo, 40) || (docNum ? 'CPF' : 'RG'),
    documento_numero: docNum,
    orgao_emissor: cleanText(payload.orgao_emissor, 40),
    data_nascimento: cliente.data_nascimento,
    telefone_contato: cliente.telefone_whatsapp,
    contato_emergencia_nome: cleanText(payload.contato_emergencia_nome, 160),
    contato_emergencia_telefone: cleanText(payload.contato_emergencia_telefone, 40),
    observacao_sensivel_restrita: cleanText(
      payload.observacao_sensivel_restrita,
      1000
    ),
  });

  await store.updateDoc('clientes', cliente.id, {
    eh_passageiro: true,
    updatedAt: store.serverTimestampValue(),
  });

  await appendAuditRecord(store, null, actor, {
    acao: 'VINCULAR_PESSOA_PASSAGEIRO',
    aba_entidade: 'PASSAGEIROS',
    id_entidade: created.id,
    dados_depois: { id_cliente: cliente.id },
  });

  return created;
}

export async function anonimizarTitular(
  store: OdysseyStore,
  payload: AnonimizarTitularPayload
): Promise<{
  ok: boolean;
  tipo_entidade: 'CLIENTES' | 'PASSAGEIROS';
  id_registro: string;
  anonimizado_em: string;
}> {
  const { actor } = await requireAuthenticatedActor(store, 'clientes:escrever');
  const nowIso = store.nowIso();
  const nowTs = store.serverTimestampValue();
  const sufixo = payload.id_registro.slice(-6).toUpperCase();

  if (payload.tipo_entidade === 'CLIENTES') {
    const cli = await store.getDoc<ClienteDoc>('clientes', payload.id_registro);
    if (!cli) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Cliente não encontrado.');
    }
    await store.updateDoc('clientes', cli.id, {
      nome_completo: `TITULAR ANONIMIZADO ${sufixo}`,
      cpf_mascarado: '***.***.***-**',
      rg_mascarado: '****',
      data_nascimento: '',
      telefone_whatsapp: 'ANONIMIZADO',
      email: '',
      cidade_uf: '',
      endereco: '',
      observacoes: 'Dados pessoais anonimizados conforme solicitação LGPD.',
      anonimizado: true,
      data_anonimizacao: nowIso,
      status: 'INATIVO',
      updatedAt: nowTs,
    });
    const sens = await store.getDoc<ClienteSensivelDoc>('clientes_sensivel', cli.id);
    if (sens) {
      await store.setDoc('clientes_sensivel', cli.id, {
        id: cli.id,
        id_cliente: cli.id,
        cpf_numero: '',
        rg_numero: '',
        observacao_sensivel_restrita: '',
        updatedAt: nowTs,
      });
    }
  } else {
    const pax = await store.getDoc<PassageiroDoc>('passageiros', payload.id_registro);
    if (!pax) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Passageiro não encontrado.');
    }
    await store.updateDoc('passageiros', pax.id, {
      nome_completo: `PASSAGEIRO ANONIMIZADO ${sufixo}`,
      data_nascimento: '',
      documento_mascarado: '****',
      telefone: '',
      contato_emergencia: '',
      contato_emergencia_nome: '',
      contato_emergencia_telefone: '',
      possui_observacao_embarque: false,
      status: 'INATIVO',
      updatedAt: nowTs,
    });
    const sens = await store.getDoc<PassageiroSensivelDoc>(
      'passageiros_sensivel',
      pax.id
    );
    if (sens) {
      await store.setDoc('passageiros_sensivel', pax.id, {
        id: pax.id,
        id_passageiro: pax.id,
        documento_numero: '',
        observacao_sensivel_restrita: '',
        updatedAt: nowTs,
      });
    }
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'ANONIMIZAR_TITULAR_LGPD',
    aba_entidade: payload.tipo_entidade,
    id_entidade: payload.id_registro,
    motivo: payload.motivo || 'Atendimento a solicitação LGPD',
  });

  return {
    ok: true,
    tipo_entidade: payload.tipo_entidade,
    id_registro: payload.id_registro,
    anonimizado_em: nowIso,
  };
}

export async function executarManutencaoLgpd(
  store: OdysseyStore
): Promise<{
  executado_em: string;
  clientes_verificados: number;
  passageiros_verificados: number;
  registros_anonimizados: number;
}> {
  const { actor } = await requireAuthenticatedActor(store, 'auditoria:ler');
  const [clientes, passageiros] = await Promise.all([
    store.listDocs<ClienteDoc>('clientes', { limitCount: 1000 }),
    store.listDocs<PassageiroDoc>('passageiros', { limitCount: 1000 }),
  ]);

  await appendAuditRecord(store, null, actor, {
    acao: 'MANUTENCAO_LGPD',
    aba_entidade: 'SISTEMA',
    id_entidade: 'LGPD',
    motivo: 'Verificação periódica de retenção e saneamento LGPD',
    dados_depois: {
      clientes_verificados: clientes.length,
      passageiros_verificados: passageiros.length,
    },
  });

  return {
    executado_em: store.nowIso(),
    clientes_verificados: clientes.length,
    passageiros_verificados: passageiros.length,
    registros_anonimizados: 0,
  };
}
