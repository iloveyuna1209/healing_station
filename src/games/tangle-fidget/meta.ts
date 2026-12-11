import { assetUrl } from '../../core/assets';
import type { GameMeta } from '../../core/types';

const meta: GameMeta = {
  id: 'tangle-fidget',
  title: 'Tangle 扭扭樂',
  subtitle: 'Tangle Fidget',
  description: '隨意拖曳、翻折、纏繞低飽和粉彩連桿，伴隨細微清脆的轉軸咔嗒聲放空思緒。',
  tags: ['指尖漫遊', '轉軸音效', '無盡變形'],
  accent: '#8FA3BC',
  accentSoft: '#EBF0F6',
  coverImage: assetUrl('tangle-toy.png'),
  order: 3,
  loader: () => import('./index'),
};

export default meta;
