const TZ = 'America/Asuncion';
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat('es-PY', { dateStyle: 'medium', timeZone: TZ }).format(new Date(d)) : '—';
export const fmtDateTime = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat('es-PY', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }).format(new Date(d)) : '—';
export const fmtGs = (n: number | null | undefined) => (n == null ? '—' : `${new Intl.NumberFormat('es-PY').format(n)} Gs.`);

export const STATUS_LABEL: Record<string, string> = {
  TRIAL: 'Prueba gratuita', ACTIVE: 'Activo', PENDING_PAYMENT: 'Pendiente de pago', SUSPENDED: 'Suspendido', EXPIRED: 'Vencido',
};
export const STATUS_STYLE: Record<string, string> = {
  TRIAL: 'bg-sky-100 text-sky-800', ACTIVE: 'bg-emerald-100 text-emerald-800', PENDING_PAYMENT: 'bg-amber-100 text-amber-800',
  SUSPENDED: 'bg-red-100 text-red-800', EXPIRED: 'bg-slate-200 text-slate-700',
};
export const ACTION_LABEL: Record<string, string> = {
  LOGIN: 'Inicio de sesión', CARD_CREATED: 'Tarjeta creada',
  SHOP_CREATED: 'Comercio creado', SHOP_UPDATED: 'Comercio editado', SHOP_STATUS_CHANGED: 'Cambio de estado', SHOP_REACTIVATED: 'Comercio reactivado',
  ACCESS_EXTENDED: 'Acceso extendido', PAYMENT_REGISTERED: 'Pago registrado', OWNER_PASSWORD_RESET: 'Contraseña de dueño restablecida',
  PLAN_CREATED: 'Plan creado', PLAN_UPDATED: 'Plan editado',
  PROGRAM_UPDATED: 'Programa editado', REWARD_CREATED: 'Premio creado', REWARD_UPDATED: 'Premio editado',
  CUSTOMER_BLOCKED: 'Cliente bloqueado', CUSTOMER_UNBLOCKED: 'Cliente desbloqueado', QR_REGENERATED: 'QR regenerado',
  CASHIER_CREATED: 'Cajero creado', CASHIER_ACTIVATED: 'Cajero activado', CASHIER_DEACTIVATED: 'Cajero desactivado', CASHIER_PASSWORD_RESET: 'Contraseña de cajero restablecida',
  STAMP_ADDED: 'Sello entregado', REWARD_REDEEMED: 'Premio canjeado',
};
