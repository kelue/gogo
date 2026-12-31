export interface PasswordRuleResult {
  minLength: boolean;
  hasUppercase: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

/**
 * Evaluates Create Account password requirements:
 * - At least 8 characters long
 * - At least one uppercase letter (A-Z)
 * - At least one standard ASCII special character (matching Rust's `is_ascii_punctuation`)
 */
export function checkPasswordRules(password: string): PasswordRuleResult {
  const minLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasSpecial = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/.test(password);
  return {
    minLength,
    hasUppercase,
    hasSpecial,
    isValid: minLength && hasUppercase && hasSpecial,
  };
}
