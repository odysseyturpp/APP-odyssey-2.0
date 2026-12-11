import {
  OdysseyServiceError,
  type OdysseyStore,
  type OdysseyStoreTransaction,
} from './storeAdapter';

export const MASTER_OWNER_EMAIL = 'odysseyturpp@gmail.com';

export function generateId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'doc';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    const compact = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    return `${cleanPrefix}_${compact}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${cleanPrefix}_${time}_${rand}`;
}

export function sanitizeId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : generateId(fallbackPrefix);
}

export function cleanText(value: unknown, maxLen = 500): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLen);
}

export function normalizeEmail(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .slice(0, 180);
}

export function maskCpf(cpfRaw: string): string {
  const digits = String(cpfRaw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11) {
    return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
  }
  if (digits.length >= 4) {
    return `${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
  }
  return '***';
}

export function maskDocument(docRaw: string): string {
  const clean = String(docRaw || '').trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 11) {
    return maskCpf(digits);
  }
  if (digits.length === 14) {
    return `**.${digits.slice(2, 5)}.${digits.slice(5, 8)}/****-${digits.slice(12, 14)}`;
  }
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

export function calcularDiasNoites(
  dataSaida: string,
  dataRetorno?: string
): { dias: number; noites: number } {
  if (!dataSaida) return { dias: 1, noites: 0 };
  if (!dataRetorno || dataRetorno <= dataSaida) {
    return { dias: 1, noites: 0 };
  }
  const s = new Date(`${dataSaida.slice(0, 10)}T00:00:00Z`).getTime();
  const r = new Date(`${dataRetorno.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(r) || r <= s) {
    return { dias: 1, noites: 0 };
  }
  const noites = Math.round((r - s) / 86_400_000);
  return { dias: Math.max(1, noites + 1), noites: Math.max(0, noites) };
}

export function datasSeSobrepoem(
  inicioA: string,
  fimA: string,
  inicioB: string,
  fimB: string
): boolean {
  const a1 = (inicioA || '').slice(0, 10);
  const a2 = (fimA || inicioA || '').slice(0, 10);
  const b1 = (inicioB || '').slice(0, 10);
  const b2 = (fimB || inicioB || '').slice(0, 10);
  if (!a1 || !b1) return false;
  return a1 <= b2 && b1 <= a2;
}

export async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback determinístico em Node sem crypto.subtle (raro em Node 18+)
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return Math.abs(h1 >>> 0)
    .toString(16)
    .padStart(16, '0');
}

export async function nextSequentialCode(
  store: OdysseyStore,
  tx: OdysseyStoreTransaction | null,
  contadorId: string,
  prefix: string,
  padLength = 4
): Promise<string> {
  const run = async (t: OdysseyStoreTransaction): Promise<string> => {
    const existing = await t.getDoc<{ proximo_numero?: number }>(
      '_meta_contadores',
      contadorId
    );
    const num = Math.max(1, Number(existing?.proximo_numero ?? 1));
    await t.setDoc('_meta_contadores', contadorId, {
      id: contadorId,
      proximo_numero: num + 1,
      updatedAt: store.serverTimestampValue(),
    });
    return `${prefix}-${String(num).padStart(padLength, '0')}`;
  };

  if (tx) {
    return run(tx);
  }
  return store.runTransaction((innerTx) => run(innerTx));
}

export function assertNonEmpty(
  value: unknown,
  fieldLabel: string
): string {
  const str = cleanText(value, 5000);
  if (!str) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      `O campo "${fieldLabel}" é obrigatório.`
    );
  }
  return str;
}

export function computeCategoriaEtaria(dataNascimento?: string): {
  categoria_etaria: 'ADULTO' | 'CRIANCA' | 'CRIANCA_COLO' | 'IDOSO';
  crianca_colo: boolean;
} {
  if (!dataNascimento) {
    return { categoria_etaria: 'ADULTO', crianca_colo: false };
  }
  const dob = new Date(`${dataNascimento.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) {
    return { categoria_etaria: 'ADULTO', crianca_colo: false };
  }
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const mDiff = now.getUTCMonth() - dob.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age--;
  }
  if (age <= 5) {
    return { categoria_etaria: 'CRIANCA_COLO', crianca_colo: true };
  }
  if (age <= 12) {
    return { categoria_etaria: 'CRIANCA', crianca_colo: false };
  }
  if (age >= 60) {
    return { categoria_etaria: 'IDOSO', crianca_colo: false };
  }
  return { categoria_etaria: 'ADULTO', crianca_colo: false };
}
