import type {
  EmbarqueExcursaoRegistro,
  ExcursaoRegistro,
  ServicoExcursaoRegistro,
} from '../../types/odyssey';
import {
  calculateAvailableSpots,
  calcularDuracaoDiasNoites,
  formatCurrencyBrl,
  formatDateBr,
  MODALIDADE_LABELS,
  REGIME_HOSPEDAGEM_LABELS,
} from './excursions';

export type WhatsAppAudienceMode = 'GRUPO' | 'INDIVIDUAL';

export interface BuildWhatsAppMessageInput {
  excursao: ExcursaoRegistro;
  embarques?: EmbarqueExcursaoRegistro[];
  servicos?: ServicoExcursaoRegistro[];
  modo: WhatsAppAudienceMode;
  vagasDisponiveis?: number;
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildExcursionWhatsAppMessage({
  excursao,
  embarques = [],
  servicos = [],
  modo,
  vagasDisponiveis,
}: BuildWhatsAppMessageInput): string {
  const lines: string[] = [];

  const destinoCompleto = `${excursao.destino}${
    excursao.uf_destino ? ` - ${excursao.uf_destino}` : ''
  }`;
  const duracaoCalc = calcularDuracaoDiasNoites(
    excursao.data_saida,
    excursao.data_retorno
  );
  const dias = Number(excursao.qtd_dias || duracaoCalc?.dias || 0);
  const noites = Number(
    excursao.qtd_noites !== undefined && excursao.qtd_noites !== null
      ? excursao.qtd_noites
      : duracaoCalc?.noites ?? 0
  );

  const vagas =
    typeof vagasDisponiveis === 'number' && Number.isFinite(vagasDisponiveis)
      ? Math.max(0, Math.trunc(vagasDisponiveis))
      : calculateAvailableSpots(excursao);

  const activeEmbarques = embarques
    .filter((e) => e.status !== 'CANCELADO')
    .sort((a, b) => Number(a.ordem_parada || 0) - Number(b.ordem_parada || 0));

  const activeServicos = servicos.filter((s) => s.status !== 'CANCELADO');
  const inclusos = activeServicos.filter((s) => s.esta_incluido !== false);
  const opcionais = activeServicos.filter((s) => s.esta_incluido === false);

  if (modo === 'INDIVIDUAL') {
    lines.push('Olá! Tudo bem? Separei os detalhes da nossa excursão para você:');
    lines.push('');
  } else {
    lines.push('🚌 *EXCURSÃO ODYSSEY TUR*');
    lines.push('');
  }

  lines.push(`✨ *${excursao.titulo}*`);
  if (excursao.codigo_excursao) {
    const modalidadeLabel =
      MODALIDADE_LABELS[excursao.modalidade as keyof typeof MODALIDADE_LABELS] ||
      '';
    lines.push(
      `🔖 Código: ${excursao.codigo_excursao}${
        modalidadeLabel ? ` · ${modalidadeLabel}` : ''
      }`
    );
  }
  lines.push(`📍 *Destino:* ${destinoCompleto}`);

  const cidades = Array.isArray(excursao.cidades_roteiro)
    ? [...excursao.cidades_roteiro].sort(
        (a, b) => Number(a.ordem || 0) - Number(b.ordem || 0)
      )
    : [];
  if (cidades.length > 0) {
    const paradas = cidades
      .map((c) => {
        const uf = c.uf ? `/${c.uf}` : '';
        const noitesTxt =
          Number(c.qtd_noites || 0) > 0
            ? ` (${c.qtd_noites} ${Number(c.qtd_noites) === 1 ? 'noite' : 'noites'})`
            : '';
        return `${c.cidade}${uf}${noitesTxt}`;
      })
      .join(' → ');
    lines.push(`🗺️ *Roteiro:* ${paradas}`);
  }

  lines.push(
    `📅 *Saída:* ${formatDateBr(excursao.data_saida)}${
      excursao.hora_saida ? ` às ${excursao.hora_saida}` : ''
    }`
  );
  lines.push(
    `🔙 *Retorno:* ${formatDateBr(excursao.data_retorno)}${
      excursao.hora_retorno ? ` às ${excursao.hora_retorno}` : ''
    }`
  );

  if (dias > 0) {
    lines.push(
      `⏱️ *Duração:* ${dias} ${dias === 1 ? 'dia' : 'dias'} / ${noites} ${
        noites === 1 ? 'noite' : 'noites'
      }`
    );
  }

  if (excursao.veiculo_nome) {
    lines.push(`🚍 *Veículo:* ${excursao.veiculo_nome}`);
  }

  if (
    excursao.regime_hospedagem_padrao &&
    excursao.regime_hospedagem_padrao !== 'NAO_APLICA'
  ) {
    const regimeLabel =
      REGIME_HOSPEDAGEM_LABELS[
        excursao.regime_hospedagem_padrao as keyof typeof REGIME_HOSPEDAGEM_LABELS
      ] || excursao.regime_hospedagem_padrao;
    lines.push(`🏨 *Hospedagem:* ${regimeLabel}`);
  }

  if (activeEmbarques.length > 0) {
    lines.push('');
    lines.push('🚏 *Pontos de embarque:*');
    for (const emb of activeEmbarques) {
      const nome = emb.nome_ponto || 'Embarque';
      const cidUf = emb.cidade
        ? ` (${emb.cidade}${emb.uf ? `/${emb.uf}` : ''})`
        : '';
      const hora = emb.horario_embarque ? ` — ${emb.horario_embarque}` : '';
      lines.push(`• ${nome}${cidUf}${hora}`);
    }
  } else if (excursao.local_embarque_resumo) {
    lines.push(`🚏 *Embarque:* ${excursao.local_embarque_resumo}`);
  }

  if (inclusos.length > 0) {
    lines.push('');
    lines.push('✅ *Itens incluídos:*');
    for (const srv of inclusos) {
      lines.push(`• ${srv.nome_item}`);
    }
  }

  if (opcionais.length > 0) {
    lines.push('');
    lines.push('🎟️ *Passeios e serviços opcionais:*');
    for (const srv of opcionais) {
      const val = Number(srv.valor_opcional_referencia || 0);
      lines.push(
        `• ${srv.nome_item}${val > 0 ? ` (${formatCurrencyBrl(val)})` : ''}`
      );
    }
  }

  lines.push('');
  lines.push(
    `💰 *Investimento:* ${formatCurrencyBrl(excursao.preco_venda_padrao)} por pessoa`
  );

  const sinal = Number(excursao.sinal_minimo_percentual || 0);
  if (sinal > 0) {
    const sinalValor = (Number(excursao.preco_venda_padrao || 0) * sinal) / 100;
    lines.push(
      `💳 *Reserva com sinal mínimo:* ${Math.round(sinal)}% (${formatCurrencyBrl(
        sinalValor
      )})`
    );
  }
  if (excursao.data_limite_quitacao) {
    lines.push(`📆 *Quitação até:* ${formatDateBr(excursao.data_limite_quitacao)}`);
  }

  if (excursao.status !== 'CANCELADA' && excursao.status !== 'CONCLUIDA') {
    if (vagas > 0) {
      lines.push(`🪑 *Vagas disponíveis:* ${vagas}`);
    } else {
      lines.push('🪑 *Lotação:* Vagas esgotadas (consulte lista de espera)');
    }
  }

  if (excursao.observacoes_regras_especificas?.trim()) {
    lines.push('');
    lines.push(`ℹ️ *Observações:* ${excursao.observacoes_regras_especificas.trim()}`);
  }

  lines.push('');
  if (modo === 'INDIVIDUAL') {
    lines.push(
      'Se quiser garantir sua vaga ou tirar qualquer dúvida sobre embarque e pagamento, me responda por aqui que já reservo seu assento!'
    );
  } else {
    lines.push('📲 *Chame no privado para reservar sua poltrona!*');
  }

  return lines.join('\n');
}
