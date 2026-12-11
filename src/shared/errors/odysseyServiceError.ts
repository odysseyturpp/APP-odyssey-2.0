/**
 * Erro de aplicação estável para operações do Odyssey.
 *
 * Mantém código legível pela UI e detalhes técnicos opcionais sem acoplar
 * regras de domínio ao SDK do Firebase.
 */
export class OdysseyServiceError extends Error {
  public readonly code: string;
  public readonly status?: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown, status?: number) {
    super(message);
    this.name = 'OdysseyServiceError';
    this.code = code;
    this.details = details;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
