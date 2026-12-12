import { DEFAULT_SUPERVISION_POLICY } from '@oto/shared';
import type { SupportedLang } from './types';

type GuestLanguage = Exclude<SupportedLang, 'en'>;
type Wording = Partial<Record<GuestLanguage, string>>;
type Confirmation = { id: string; text: string; translations?: Wording };

const standard: Record<string, Record<GuestLanguage, string>> = {
  'confirm-15min': {
    th: 'ฉันจะอยู่ในบริเวณที่สามารถเดินทางมาถึงสวนสนุกได้ภายใน 15 นาที',
    zh: '我会留在距离乐园不超过15分钟路程的地方。',
    ru: 'Я буду находиться не дальше чем в 15 минутах пути от парка.',
    fr: 'Je resterai à moins de 15 minutes du parc.',
  },
  'confirm-no-refund': {
    th: 'ฉันเข้าใจว่าหากมารับเด็กก่อนเวลา จะไม่มีการคืนเงิน',
    zh: '我明白提前接走孩子不能退款。',
    ru: 'Я понимаю, что если заберу ребёнка раньше, деньги не вернут.',
    fr: 'Je comprends que si je viens chercher mon enfant plus tôt, je ne serai pas remboursé.',
  },
  'confirm-evac': {
    th: 'ฉันรับทราบจุดรวมพลในกรณีฉุกเฉิน',
    zh: '我已了解紧急疏散集合点的位置。',
    ru: 'Я знаю, где находится место сбора при экстренной эвакуации.',
    fr: 'Je sais où se trouve le point de rassemblement en cas d’évacuation.',
  },
};

const previousWording: Record<string, string> = {
  'confirm-15min': 'I will remain within 15 minutes of the venue',
  'confirm-no-refund': 'I understand early pickup does not qualify for refund',
  'confirm-evac': 'I acknowledge the emergency evacuation point',
};

export function confirmationText(item: Confirmation, lang: SupportedLang = 'en'): string {
  if (lang === 'en') return item.text;
  const custom = item.translations?.[lang]?.trim();
  if (custom) return custom;
  const original = DEFAULT_SUPERVISION_POLICY.confirmations.find(line => line.id === item.id);
  return original?.text === item.text || previousWording[item.id] === item.text ? standard[item.id]?.[lang] ?? item.text : item.text;
}
