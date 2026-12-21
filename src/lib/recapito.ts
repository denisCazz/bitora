/** Un solo campo "telefono o email": regole uguali nel browser e sul server. */
export function isEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/** Accepts Italian numbers (3xx mobile, 0x landline) and explicit international ones (+ / 00). */
export function isPlausiblePhone(phone: string): boolean {
  const compact = phone.replace(/[\s().\-/]/g, '');
  if (!/^\+?\d+$/.test(compact)) return false;
  const digits = compact.replace(/^\+/, '');
  if (digits.length < 6 || digits.length > 15) return false;
  if (compact.startsWith('+') || digits.startsWith('00')) return true;
  return /^[03]/.test(digits);
}

/** Divide il recapito unico in email e telefono. */
export function splitRecapito(v: string): { email: string; telefono: string } {
  const value = v.trim();
  return value.includes('@') ? { email: value, telefono: '' } : { email: '', telefono: value };
}
