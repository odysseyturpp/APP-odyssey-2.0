/**
 * Engine monetária baseada em centavos inteiros para eliminar erros de precisão decimal (IEEE-754).
 * Toda regra financeira, soma, divisão de parcelas e estorno opera estritamente em inteiros.
 */

export function parsePtBrNumber(input: unknown): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : 0;
  }
  if (typeof input !== 'string') {
    return 0;
  }
  const cleaned = input
    .trim()
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '');
  if (!cleaned) return 0;

  // Caso tenha vírgula e ponto (ex: "1.234,56"), remove separador de milhar e troca vírgula por ponto
  const normalized =
    cleaned.includes(',') && cleaned.includes('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.includes(',')
        ? cleaned.replace(',', '.')
        : cleaned;

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toCentavos(valorReais: unknown, fallback = 0): number {
  if (valorReais === null || valorReais === undefined || valorReais === '') {
    return Math.round(fallback);
  }
  const numeric = parsePtBrNumber(valorReais);
  if (!Number.isFinite(numeric)) {
    throw new Error('Valor monetário inválido para conversão em centavos.');
  }
  return Math.round((numeric + Number.EPSILON) * 100);
}

export function fromCentavos(centavos: unknown): number {
  if (centavos === null || centavos === undefined || centavos === '') {
    return 0;
  }
  const numeric = typeof centavos === 'number' ? centavos : Number(centavos);
  if (!Number.isFinite(numeric)) return 0;
  return Math.round(numeric) / 100;
}

export function assertIntCentavos(
  value: unknown,
  fieldName: string,
  options?: { allowNegative?: boolean; allowZero?: boolean }
): number {
  const allowNegative = options?.allowNegative ?? false;
  const allowZero = options?.allowZero ?? true;

  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(
      `Campo monetário "${fieldName}" deve ser armazenado em centavos inteiros.`
    );
  }
  if (!allowNegative && value < 0) {
    throw new Error(`Campo monetário "${fieldName}" não pode ser negativo.`);
  }
  if (!allowZero && value === 0) {
    throw new Error(`Campo monetário "${fieldName}" deve ser maior que zero.`);
  }
  return value;
}

export function splitCentavos(totalCentavos: number, parts: number): number[] {
  const total = assertIntCentavos(totalCentavos, 'totalCentavos', {
    allowNegative: false,
    allowZero: true,
  });
  if (!Number.isInteger(parts) || parts < 1) {
    throw new Error('Quantidade de parcelas deve ser um inteiro positivo.');
  }
  const base = Math.floor(total / parts);
  const remainder = total % parts;
  const result: number[] = [];
  for (let i = 0; i < parts; i++) {
    result.push(base + (i < remainder ? 1 : 0));
  }
  return result;
}

export function calcPercentCentavos(baseCentavos: number, pct: number): number {
  const base = assertIntCentavos(baseCentavos, 'baseCentavos', {
    allowNegative: true,
    allowZero: true,
  });
  if (!Number.isFinite(pct)) return 0;
  return Math.round((base * pct) / 100);
}

export function roundPercent(num: number, decimals = 2): number {
  if (!Number.isFinite(num)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((num + Number.EPSILON) * factor) / factor;
}

export function formatBrlFromCentavos(centavos: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(fromCentavos(centavos));
}

export function formatBrl(valorReais: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(valorReais) ? valorReais : 0);
}
