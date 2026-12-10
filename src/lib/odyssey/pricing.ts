export type ModoPrecificacao = 'MARKUP' | 'MARGEM';

export interface ViabilidadeExcursaoInput {
  custosFixosCent: number;
  custoVariavelUnitarioCent: number;
  precoAtualCent: number;
  capacidadeTotal: number;
  metaMinima: number;
  ocupacaoSimulada: number;
  modo: ModoPrecificacao;
  taxaPercent?: number;
}

export interface ViabilidadeComparativoRow {
  chave: 'MINIMO' | 'HALF' | 'THREE_QUARTERS' | 'FULL';
  label: string;
  ocupacaoQtd: number;
  custoTotalCent: number;
  receitaAtualCent: number;
  lucroAtualCent: number;
  margemAtualPercent: number;
  receitaSugeridaCent: number;
  lucroSugeridoCent: number;
  margemSugeridaPercent: number;
}

export interface ViabilidadeExcursaoResult {
  ocupacaoConsiderada: number;
  custosFixosCent: number;
  custoVariavelUnitarioCent: number;
  custoFixoUnitarioCent: number;
  custoTotalUnitarioCent: number;
  custoTotalNaOcupacaoCent: number;
  precoAtualCent: number;
  receitaAtualNaOcupacaoCent: number;
  lucroAtualNaOcupacaoCent: number;
  lucroPorPassageiroAtualCent: number;
  markupRealAtualPercent: number;
  margemRealAtualPercent: number;
  pontoEquilibrioAtual: number | 'INVIAVEL';
  precoSugeridoCent: number;
  erroCalculo: string | null;
  receitaSugeridaNaOcupacaoCent: number;
  lucroSugeridoNaOcupacaoCent: number;
  lucroPorPassageiroSugeridoCent: number;
  markupRealSugeridoPercent: number;
  margemRealSugeridoPercent: number;
  pontoEquilibrioSugerido: number | 'INVIAVEL';
  comparativos: ViabilidadeComparativoRow[];
}

function safeIntCent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function safeIntQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function calcBreakEven(
  custosFixosCent: number,
  precoUnitCent: number,
  custoVarUnitCent: number
): number | 'INVIAVEL' {
  if (custosFixosCent === 0) return 0;
  const contrib = precoUnitCent - custoVarUnitCent;
  if (contrib <= 0) return 'INVIAVEL';
  return Math.ceil(custosFixosCent / contrib);
}

function calcPercent(numerador: number, denominador: number): number {
  if (!Number.isFinite(numerador) || !Number.isFinite(denominador) || denominador <= 0) {
    return 0;
  }
  return Number(((numerador / denominador) * 100).toFixed(2));
}

export function calcularViabilidadeExcursao(
  input: ViabilidadeExcursaoInput
): ViabilidadeExcursaoResult {
  const custosFixosCent = safeIntCent(input.custosFixosCent);
  const custoVariavelUnitarioCent = safeIntCent(input.custoVariavelUnitarioCent);
  const precoAtualCent = safeIntCent(input.precoAtualCent);
  const capacidadeTotal = Math.max(1, safeIntQty(input.capacidadeTotal));
  const metaMinima = Math.min(capacidadeTotal, Math.max(1, safeIntQty(input.metaMinima || 1)));
  // O preço sugerido deve ser viável já na quantidade mínima definida para a excursão.
  // A ocupação simulada altera receita/lucro do cenário, mas não pode baratear o preço-base.
  const ocupacaoConsiderada = Math.min(capacidadeTotal, safeIntQty(input.ocupacaoSimulada));
  const baseDivisorPax = metaMinima;
  const taxa = Number.isFinite(input.taxaPercent) ? Number(input.taxaPercent) : 20;

  const custoFixoUnitarioCent = Math.round(custosFixosCent / baseDivisorPax);
  const custoTotalUnitarioCent = custoFixoUnitarioCent + custoVariavelUnitarioCent;
  const custoTotalNaOcupacaoCent =
    custosFixosCent + ocupacaoConsiderada * custoVariavelUnitarioCent;

  let erroCalculo: string | null = null;
  let precoSugeridoCent = 0;

  if (!Number.isFinite(taxa) || taxa < 0) {
    erroCalculo = 'Informe uma taxa percentual válida (maior ou igual a 0%).';
  } else if (input.modo === 'MARGEM') {
    if (taxa >= 100) {
      erroCalculo = 'Margem sobre a venda deve ser menor que 100%.';
    } else {
      precoSugeridoCent = Math.round(custoTotalUnitarioCent / (1 - taxa / 100));
    }
  } else {
    precoSugeridoCent = Math.round(custoTotalUnitarioCent * (1 + taxa / 100));
  }

  const receitaAtualNaOcupacaoCent = ocupacaoConsiderada * precoAtualCent;
  const lucroAtualNaOcupacaoCent = receitaAtualNaOcupacaoCent - custoTotalNaOcupacaoCent;
  const lucroPorPassageiroAtualCent =
    ocupacaoConsiderada > 0 ? Math.round(lucroAtualNaOcupacaoCent / ocupacaoConsiderada) : 0;

  const receitaSugeridaNaOcupacaoCent = erroCalculo
    ? 0
    : ocupacaoConsiderada * precoSugeridoCent;
  const lucroSugeridoNaOcupacaoCent = erroCalculo
    ? 0
    : receitaSugeridaNaOcupacaoCent - custoTotalNaOcupacaoCent;
  const lucroPorPassageiroSugeridoCent =
    !erroCalculo && ocupacaoConsiderada > 0
      ? Math.round(lucroSugeridoNaOcupacaoCent / ocupacaoConsiderada)
      : 0;

  const scenarios: Array<{
    chave: ViabilidadeComparativoRow['chave'];
    label: string;
    ocupacaoQtd: number;
  }> = [
    { chave: 'MINIMO', label: `Mínimo viável (${metaMinima} pax)`, ocupacaoQtd: metaMinima },
    {
      chave: 'HALF',
      label: `50% (${Math.max(1, Math.round(capacidadeTotal * 0.5))} pax)`,
      ocupacaoQtd: Math.max(1, Math.round(capacidadeTotal * 0.5)),
    },
    {
      chave: 'THREE_QUARTERS',
      label: `75% (${Math.max(1, Math.round(capacidadeTotal * 0.75))} pax)`,
      ocupacaoQtd: Math.max(1, Math.round(capacidadeTotal * 0.75)),
    },
    { chave: 'FULL', label: `100% (${capacidadeTotal} pax)`, ocupacaoQtd: capacidadeTotal },
  ];

  const comparativos: ViabilidadeComparativoRow[] = scenarios.map((sc) => {
    const custoTotalCent = custosFixosCent + sc.ocupacaoQtd * custoVariavelUnitarioCent;
    const receitaAtualCent = sc.ocupacaoQtd * precoAtualCent;
    const lucroAtualCent = receitaAtualCent - custoTotalCent;
    const receitaSugeridaCent = erroCalculo ? 0 : sc.ocupacaoQtd * precoSugeridoCent;
    const lucroSugeridoCent = erroCalculo ? 0 : receitaSugeridaCent - custoTotalCent;

    return {
      chave: sc.chave,
      label: sc.label,
      ocupacaoQtd: sc.ocupacaoQtd,
      custoTotalCent,
      receitaAtualCent,
      lucroAtualCent,
      margemAtualPercent: calcPercent(lucroAtualCent, receitaAtualCent),
      receitaSugeridaCent,
      lucroSugeridoCent,
      margemSugeridaPercent: calcPercent(lucroSugeridoCent, receitaSugeridaCent),
    };
  });

  return {
    ocupacaoConsiderada,
    custosFixosCent,
    custoVariavelUnitarioCent,
    custoFixoUnitarioCent,
    custoTotalUnitarioCent,
    custoTotalNaOcupacaoCent,
    precoAtualCent,
    receitaAtualNaOcupacaoCent,
    lucroAtualNaOcupacaoCent,
    lucroPorPassageiroAtualCent,
    markupRealAtualPercent: calcPercent(
      precoAtualCent - custoTotalUnitarioCent,
      custoTotalUnitarioCent
    ),
    margemRealAtualPercent: calcPercent(precoAtualCent - custoTotalUnitarioCent, precoAtualCent),
    pontoEquilibrioAtual: calcBreakEven(
      custosFixosCent,
      precoAtualCent,
      custoVariavelUnitarioCent
    ),
    precoSugeridoCent,
    erroCalculo,
    receitaSugeridaNaOcupacaoCent,
    lucroSugeridoNaOcupacaoCent,
    lucroPorPassageiroSugeridoCent,
    markupRealSugeridoPercent: erroCalculo
      ? 0
      : calcPercent(precoSugeridoCent - custoTotalUnitarioCent, custoTotalUnitarioCent),
    margemRealSugeridoPercent: erroCalculo
      ? 0
      : calcPercent(precoSugeridoCent - custoTotalUnitarioCent, precoSugeridoCent),
    pontoEquilibrioSugerido: erroCalculo
      ? 'INVIAVEL'
      : calcBreakEven(custosFixosCent, precoSugeridoCent, custoVariavelUnitarioCent),
    comparativos,
  };
}
