export interface PasswordRuleResult {
  minLength: boolean;
  hasUppercase: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

/**
 * Evaluates Figma Create Account password requirements:
 * - At least 8 characters long
 * - At least one uppercase letter (A-Z)
 * - At least one special character (!, ., or #)
 */
export function checkPasswordRules(password: string): PasswordRuleResult {
  const minLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasSpecial = /[!.#]/.test(password);
  return {
    minLength,
    hasUppercase,
    hasSpecial,
    isValid: minLength && hasUppercase && hasSpecial,
  };
}
