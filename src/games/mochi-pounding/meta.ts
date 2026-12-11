import { assetUrl } from '../../core/assets';
import type { GameMeta } from '../../core/types';

const meta: GameMeta = {
  id: 'mochi-pounding',
  title: '搗麻糬',
  subtitle: 'Mochi Pounding',
  description: '跟著自己的節奏輕敲木臼，看白胖麻糬愈搗愈 Q 彈，還能往上拉起檢視牽絲！',
  tags: ['節奏舒壓', '雙平台震動', '可拉絲互動'],
  accent: '#8FA99B',
  accentSoft: '#EBF2EE',
  coverImage: assetUrl('mochi-cover.png'),
  order: 2,
  loader: () => import('./index'),
};

export default meta;
