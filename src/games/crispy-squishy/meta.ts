import { assetUrl } from '../../core/assets';
import type { GameMeta } from '../../core/types';

const meta: GameMeta = {
  id: 'crispy-squishy',
  title: '脆皮捏捏',
  subtitle: 'Crispy Squishy',
  description: '輕壓揉捏軟糯小熊，聽著外層糖霜脆皮細碎裂開的 ASMR 療癒手感。',
  tags: ['ASMR 碎裂', '軟糯回彈', '可重裹脆皮'],
  accent: '#C49AA9',
  accentSoft: '#F3E7EC',
  coverImage: assetUrl('crispy-squishy.png'),
  order: 1,
  loader: () => import('./index'),
};

export default meta;
