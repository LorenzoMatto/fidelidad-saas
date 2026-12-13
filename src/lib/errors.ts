export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}
export const unauthorized = () => new HttpError(401, 'NO_AUTENTICADO', 'Iniciá sesión para continuar');
export const forbidden = () => new HttpError(403, 'SIN_PERMISO', 'No tenés permiso para esta acción');
