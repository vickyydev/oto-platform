import { DEFAULT_SUPERVISION_POLICY } from '@oto/shared';
import { describe, expect, it } from 'vitest';
import { confirmationText } from '@/i18n/confirmationText';

describe('confirmation wording for the guest', () => {
  it.each(['zh', 'th', 'ru', 'fr'] as const)('translates all three standard lines in %s', lang => {
    const words = DEFAULT_SUPERVISION_POLICY.confirmations.map(item => {
      const translated = confirmationText(item, lang);
      expect(translated).not.toBe(item.text);
      return translated;
    });
    expect(new Set(words).size).toBe(3);
  });

  it('uses the park wording when supplied and preserves edited English when a translation is missing', () => {
    const item = { id: 'confirm-15min', text: 'I will remain within five minutes.', translations: { fr: 'Je resterai à cinq minutes.' } };
    expect(confirmationText(item, 'fr')).toBe(item.translations.fr);
    expect(confirmationText(item, 'ru')).toBe(item.text);
    expect(confirmationText(item)).toBe(item.text);
  });
});
