export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const LOCAL_PART_RE = /^[A-Za-z0-9._%+-]{1,64}$/;
const DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  if (!email || email.length > 254 || email.split("@").length !== 2) return false;
  const [local, domain] = email.split("@");
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((label) => !label || label.length > 63)) return false;
  return (
    LOCAL_PART_RE.test(local) &&
    labels.every((label) => DOMAIN_LABEL_RE.test(label)) &&
    labels[labels.length - 1].length >= 2
  );
}

export function validatePassword(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Пароль должен содержать минимум ${PASSWORD_MIN_LENGTH} символов`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Пароль должен содержать максимум ${PASSWORD_MAX_LENGTH} символов`;
  }
  return null;
}

export function passwordsMatch(password: string, confirmation: string): boolean {
  return password === confirmation;
}
