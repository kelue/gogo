import { checkPasswordRules } from '../validation';

describe('checkPasswordRules', () => {
  it('fails minLength for short passwords', () => {
    const result = checkPasswordRules('Short!');
    expect(result.minLength).toBe(false);
    expect(result.hasUppercase).toBe(true);
    expect(result.hasSpecial).toBe(true);
    expect(result.isValid).toBe(false);
  });

  it('fails hasUppercase when no uppercase letter is present', () => {
    const result = checkPasswordRules('lowercase!');
    expect(result.minLength).toBe(true);
    expect(result.hasUppercase).toBe(false);
    expect(result.hasSpecial).toBe(true);
    expect(result.isValid).toBe(false);
  });

  it('fails hasSpecial when no ASCII special character is present', () => {
    const result = checkPasswordRules('Password1');
    expect(result.minLength).toBe(true);
    expect(result.hasUppercase).toBe(true);
    expect(result.hasSpecial).toBe(false);
    expect(result.isValid).toBe(false);
  });

  it('passes for passwords with standard ASCII special characters', () => {
    for (const pw of [
      'Password!',
      'Pass.word',
      'Pass#123',
      'Password@',
      'Pass&word',
      'Pass$word',
      'Pass%word',
      'Pass_word',
      'Pass-word',
      "Pass'word",
      'Pass;word',
    ]) {
      expect(checkPasswordRules(pw)).toEqual({
        minLength: true,
        hasUppercase: true,
        hasSpecial: true,
        isValid: true,
      });
    }
  });
});
