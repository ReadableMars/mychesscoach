import { Chess } from 'chess.js';
import {
  db,
  type ArrowAnnotation,
  type FsrsCardRecord,
  type Repertoire,
  type RepertoireNode,
  type Side,
} from '../db/database';
import { isTrainableNode, makeNodeId, normalizeFen, START_FEN } from '../lib/chessTree';
import { createInitialFsrsRecord } from '../lib/fsrsEngine';

export const SEED_VERSION = 1;

interface SeedStep {
  san: string;
  note: string;
  arrows?: ArrowAnnotation[];
}

interface SeedLine {
  chapter: string;
  isMainline?: boolean;
  steps: SeedStep[];
}

interface SeedPack {
  id: string;
  name: string;
  side: Side;
  description: string;
  accent: string;
  lines: SeedLine[];
}

export const STARTER_PACKS: SeedPack[] = [
  {
    id: 'rep-trompowsky',
    name: 'Trompowsky Saldırısı',
    side: 'white',
    description:
      '1. d4 Nf6 2. Bg5 — Rakibin şah kanadı yapısını bozan, teoriyi sadeleştirip stratejik inisiyatif alan keskin Beyaz repertuvarı.',
    accent: '#38bdf8',
    lines: [
      {
        chapter: 'Trompowsky vs 2...Ne4 (3...c5)',
        isMainline: true,
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ederek taşlara geniş gelişim kanalları açıyoruz.',
            arrows: [
              { orig: 'd2', dest: 'd4', brush: 'green' },
              { orig: 'd4', dest: 'e5', brush: 'blue' },
              { orig: 'd4', dest: 'c5', brush: 'blue' },
            ],
          },
          {
            san: 'Nf6',
            note: 'Siyah e4 karesini kontrol ederek esnek bir gelişim seçiyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'Trompowsky Saldırısı! f6 atını hemen sorguluyoruz; piyon yapısını bozma veya merkez üstünlüğü alma tehdidi kuruyoruz.',
            arrows: [
              { orig: 'c1', dest: 'g5', brush: 'green' },
              { orig: 'g5', dest: 'f6', brush: 'yellow' },
            ],
          },
          {
            san: 'Ne4',
            note: 'Siyahın en ilkeli yanıtı: fili tempoyla kovalayıp f6 yapısını koruyor.',
            arrows: [{ orig: 'e4', dest: 'g5', brush: 'red' }],
          },
          {
            san: 'Bf4',
            note: 'Fili güvenli h2-b8 çaprazına çekiyoruz; c7 karesini keserken ileride f3 ile atı kovmaya hazırlanıyoruz.',
            arrows: [
              { orig: 'g5', dest: 'f4', brush: 'green' },
              { orig: 'f4', dest: 'c7', brush: 'blue' },
            ],
          },
          {
            san: 'c5',
            note: 'Siyah d4 merkezine hemen yan darbe indiriyor ve Qa5+ fikirleri hazırlıyor.',
            arrows: [
              { orig: 'c5', dest: 'd4', brush: 'red' },
              { orig: 'd8', dest: 'a5', brush: 'yellow' },
            ],
          },
          {
            san: 'f3',
            note: 'Merkezi ele geçirmenin anahtarı! Atı tempoyla geriye itip e4 sürüşü için zemin hazırlıyoruz.',
            arrows: [
              { orig: 'f2', dest: 'f3', brush: 'green' },
              { orig: 'f3', dest: 'e4', brush: 'red' },
            ],
          },
          {
            san: 'Qa5+',
            note: 'Siyah şah çekerek c3 oynamaya zorlayıp atını kurtarmaya çalışıyor.',
            arrows: [{ orig: 'a5', dest: 'e1', brush: 'red' }],
          },
          {
            san: 'c3',
            note: 'Şahı sağlamca kapatıp d4 piyonunu pekiştiriyoruz; siyah at hâlâ tehdit altında.',
            arrows: [
              { orig: 'c2', dest: 'c3', brush: 'green' },
              { orig: 'c3', dest: 'd4', brush: 'blue' },
            ],
          },
          {
            san: 'Nf6',
            note: 'At geri çekilmek zorunda kalıyor; Beyaz gelişim ve alan temposu kazandı.',
            arrows: [{ orig: 'e4', dest: 'f6', brush: 'yellow' }],
          },
          {
            san: 'd5',
            note: 'Merkezde alan kazanan güçlü sürüş! Siyahın b8 atının c6 karesini elinden alıp e4-c4 planına geçiyoruz.',
            arrows: [
              { orig: 'd4', dest: 'd5', brush: 'green' },
              { orig: 'd5', dest: 'c6', brush: 'blue' },
              { orig: 'e2', dest: 'e4', brush: 'yellow' },
            ],
          },
        ],
      },
      {
        chapter: 'Trompowsky vs 2...Ne4 (3...d5)',
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ederek taşlara geniş gelişim kanalları açıyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'Nf6',
            note: 'Siyah esnek at gelişimiyle yanıt veriyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'Trompowsky fili f6 atına baskı kuruyor.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'yellow' }],
          },
          {
            san: 'Ne4',
            note: 'Siyah atı merkeze sıçratıp fili sorguluyor.',
            arrows: [{ orig: 'e4', dest: 'g5', brush: 'red' }],
          },
          {
            san: 'Bf4',
            note: 'Fili b8-h2 çaprazında tutarak merkezi esnek bırakıyoruz.',
            arrows: [{ orig: 'f4', dest: 'c7', brush: 'blue' }],
          },
          {
            san: 'd5',
            note: 'Siyah merkezi sağlamlaştırıp e4 atını destekliyor.',
            arrows: [{ orig: 'd5', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'e3',
            note: 'Piyon zincirini sağlam kuruyor ve f1 filinin yolunu açıyoruz.',
            arrows: [
              { orig: 'e2', dest: 'e3', brush: 'green' },
              { orig: 'f1', dest: 'd3', brush: 'blue' },
            ],
          },
          {
            san: 'c5',
            note: 'Siyah d4 merkezine baskı kuruyor.',
            arrows: [{ orig: 'c5', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'Bd3',
            note: 'Aktif fil gelişimi! Doğrudan e4 atına bakıyor; Nd2 veya f3 ile rakibin ileri karakolunu sökeceğiz.',
            arrows: [
              { orig: 'f1', dest: 'd3', brush: 'green' },
              { orig: 'd3', dest: 'e4', brush: 'yellow' },
              { orig: 'd3', dest: 'h7', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Trompowsky vs 2...d5 (3...exf6)',
        isMainline: true,
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ediyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'Nf6',
            note: 'Siyah atı geliştiriyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'f6 atına baskı kuruyoruz.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'yellow' }],
          },
          {
            san: 'd5',
            note: 'Siyah merkezde yer tutuyor ama f6 atını korumuyor.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'Bxf6',
            note: 'Siyahın piyon yapısını kalıcı olarak bozuyoruz; vezir kanadı çoğunluğumuz oyun sonunda dev avantaja dönüşecek.',
            arrows: [
              { orig: 'g5', dest: 'f6', brush: 'green' },
              { orig: 'e7', dest: 'f6', brush: 'yellow' },
            ],
          },
          {
            san: 'exf6',
            note: 'Siyah şah kanadını duble f-piyonuyla sağlam tutmayı tercih ediyor.',
            arrows: [{ orig: 'f6', dest: 'e5', brush: 'red' }],
          },
          {
            san: 'e3',
            note: 'c4 sürüşüne destek verip f1 filini aktif çapraza hazırlıyoruz.',
            arrows: [
              { orig: 'e2', dest: 'e3', brush: 'green' },
              { orig: 'c2', dest: 'c4', brush: 'blue' },
            ],
          },
          {
            san: 'Bd6',
            note: 'Siyah fili aktif çapraza çıkarıp kısa roka hazırlanıyor.',
            arrows: [{ orig: 'd6', dest: 'h2', brush: 'red' }],
          },
          {
            san: 'c4',
            note: 'Merkeze baskı! Siyahın d5 kalesini sarsıp vezir kanadı çoğunluğumuzu hareketlendiriyoruz.',
            arrows: [
              { orig: 'c2', dest: 'c4', brush: 'green' },
              { orig: 'c4', dest: 'd5', brush: 'yellow' },
            ],
          },
          {
            san: 'dxc4',
            note: 'Siyah gerilimi bozuyor ama Beyaz filini tek tempoda geliştiriyor.',
            arrows: [{ orig: 'd5', dest: 'c4', brush: 'red' }],
          },
          {
            san: 'Bxc4',
            note: 'Temiz gelişim ve uzun vadeli yapı üstünlüğü! d5 karesi ve vezir kanadı 4-3 çoğunluğu Beyazda.',
            arrows: [
              { orig: 'f1', dest: 'c4', brush: 'green' },
              { orig: 'c4', dest: 'f7', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Trompowsky vs 2...d5 (3...gxf6)',
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ediyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'Nf6',
            note: 'Siyah atı geliştiriyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'Trompowsky fili f6 karesini hedefliyor.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'yellow' }],
          },
          {
            san: 'd5',
            note: 'Siyah merkez piyonunu sürüyor.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'Bxf6',
            note: 'Yapıyı bozuyoruz.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'gxf6',
            note: 'Siyah merkeze doğru alıp g-hattını açıyor ama şah kanadı zayıflıyor.',
            arrows: [{ orig: 'g7', dest: 'f6', brush: 'red' }],
          },
          {
            san: 'e3',
            note: 'Sakin ve sağlam: d4 merkezini pekiştirip c4 darbesine hazırlanıyoruz.',
            arrows: [
              { orig: 'e2', dest: 'e3', brush: 'green' },
              { orig: 'c2', dest: 'c4', brush: 'blue' },
            ],
          },
          {
            san: 'c5',
            note: 'Siyah merkezde aktif karşı oyun arıyor.',
            arrows: [{ orig: 'c5', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'c4',
            note: 'Merkezi hemen açarak siyahın güvenli olmayan şahını ve dağılmış yapısını cezalandırıyoruz.',
            arrows: [
              { orig: 'c2', dest: 'c4', brush: 'green' },
              { orig: 'c4', dest: 'd5', brush: 'yellow' },
              { orig: 'd1', dest: 'h5', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Trompowsky vs 2...e6',
        isMainline: true,
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ediyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'Nf6',
            note: 'Siyah atı geliştiriyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'Trompowsky fili açmaza hazır bekliyor.',
            arrows: [{ orig: 'g5', dest: 'd8', brush: 'yellow' }],
          },
          {
            san: 'e6',
            note: 'Siyah fili açıp f6 atını vezirle destekliyor ama e4 karesini boş bırakıyor.',
            arrows: [{ orig: 'd8', dest: 'f6', brush: 'red' }],
          },
          {
            san: 'e4',
            note: 'Siyah 2...e6 ile e4 kontrolünü gevşetti! Tam merkezi ele geçirip e5 açmaz tehdidi kuruyoruz.',
            arrows: [
              { orig: 'e2', dest: 'e4', brush: 'green' },
              { orig: 'e4', dest: 'e5', brush: 'yellow' },
            ],
          },
          {
            san: 'h6',
            note: 'Siyah e5 tehdidini önlemek için fili sorguluyor.',
            arrows: [{ orig: 'h6', dest: 'g5', brush: 'red' }],
          },
          {
            san: 'Bxf6',
            note: 'Atı alarak siyah veziri erken oyuna çıkarıyor ve merkez üstünlüğümüzü koruyoruz.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'Qxf6',
            note: 'Siyah vezir f6 karesinde piyon yapısını koruyor ancak erken tempo hedefi olabilir.',
            arrows: [{ orig: 'f6', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'Nc3',
            note: 'Hızlı gelişim! d4 ve e4 merkezini destekleyip Qd2, f4 veya Nf3 ile f6 vezirine tempo kuruyoruz.',
            arrows: [
              { orig: 'b1', dest: 'c3', brush: 'green' },
              { orig: 'c3', dest: 'd5', brush: 'blue' },
              { orig: 'd1', dest: 'd2', brush: 'yellow' },
            ],
          },
        ],
      },
      {
        chapter: 'Trompowsky vs 2...c5 (5. Qc1)',
        isMainline: true,
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ediyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'Nf6',
            note: 'Siyah atı geliştiriyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'f6 atına baskı kuruyoruz.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'yellow' }],
          },
          {
            san: 'c5',
            note: 'Siyah merkezden karşı saldırı başlatıyor ve Qb6 ile b2 piyonunu hedefliyor.',
            arrows: [
              { orig: 'c5', dest: 'd4', brush: 'red' },
              { orig: 'd8', dest: 'b6', brush: 'yellow' },
            ],
          },
          {
            san: 'Bxf6',
            note: 'Siyah c5 ile zaman harcamışken hemen piyon yapısını bozuyoruz.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'gxf6',
            note: 'Siyah merkezi elinde tutmak için g-piyonuyla alıyor.',
            arrows: [{ orig: 'g7', dest: 'f6', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Alan kazanan kritik sürüş! Siyahın b8 atını kısıtlayıp merkezi kilitliyoruz.',
            arrows: [
              { orig: 'd4', dest: 'd5', brush: 'green' },
              { orig: 'd5', dest: 'c6', brush: 'blue' },
            ],
          },
          {
            san: 'Qb6',
            note: 'Siyah b2 piyonuna doğrudan saldırıyor.',
            arrows: [{ orig: 'b6', dest: 'b2', brush: 'red' }],
          },
          {
            san: 'Qc1',
            note: 'En temiz savunma! b2 piyonunu hiçbir zayıflık bırakmadan koruyoruz; c4 ve e4 ile rahatça gelişeceğiz.',
            arrows: [
              { orig: 'd1', dest: 'c1', brush: 'green' },
              { orig: 'c1', dest: 'b2', brush: 'blue' },
              { orig: 'c2', dest: 'c4', brush: 'yellow' },
            ],
          },
        ],
      },
      {
        chapter: 'Trompowsky vs 2...c5 (5. Nd2 Gambit)',
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ediyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'Nf6',
            note: 'Siyah atı geliştiriyor.',
            arrows: [{ orig: 'f6', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'Trompowsky Saldırısı.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'yellow' }],
          },
          {
            san: 'c5',
            note: 'Siyah agresif karşı saldırı seçiyor.',
            arrows: [{ orig: 'c5', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'Bxf6',
            note: 'Şah kanadı yapısını bozuyoruz.',
            arrows: [{ orig: 'g5', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'gxf6',
            note: 'g-piyonuyla alış.',
            arrows: [{ orig: 'g7', dest: 'f6', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Merkezde alan kazanıyoruz.',
            arrows: [{ orig: 'd4', dest: 'd5', brush: 'green' }],
          },
          {
            san: 'Qb6',
            note: 'Siyah zehirli olabilecek b2 piyonunu istiyor.',
            arrows: [{ orig: 'b6', dest: 'b2', brush: 'red' }],
          },
          {
            san: 'Nd2',
            note: 'Keskin gambit! b2 piyonunu feda ederek Nc4 ve Rb1 tempolarıyla siyah veziri avlamaya hazırlanıyoruz.',
            arrows: [
              { orig: 'b1', dest: 'd2', brush: 'green' },
              { orig: 'b2', brush: 'red' },
              { orig: 'd2', dest: 'c4', brush: 'yellow' },
            ],
          },
          {
            san: 'Qxb2',
            note: 'Siyah b2 piyonunu kabul ediyor ancak veziri oyun dışı kalma riski taşıyor.',
            arrows: [{ orig: 'b6', dest: 'b2', brush: 'red' }],
          },
          {
            san: 'e4',
            note: 'Hızlı gelişim ve merkez hakimiyeti! Rb1, Nc4 ve Bd3 ile b2 piyonunun bedelini fazlasıyla ödetiyoruz.',
            arrows: [
              { orig: 'e2', dest: 'e4', brush: 'green' },
              { orig: 'a1', dest: 'b1', brush: 'blue' },
              { orig: 'd2', dest: 'c4', brush: 'yellow' },
            ],
          },
        ],
      },
      {
        chapter: 'Pseudo-Trompowsky vs 1...d5',
        steps: [
          {
            san: 'd4',
            note: 'Merkezi kontrol ediyoruz.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'green' }],
          },
          {
            san: 'd5',
            note: 'Siyah 1...Nf6 yerine doğrudan 1...d5 oynayarak klasik Trompowsky’den kaçınıyor.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'Bg5',
            note: 'Pseudo-Trompowsky (Levitsky)! Siyahın ...Nf6 ve ...e6 planlarını erken bozuyoruz.',
            arrows: [
              { orig: 'c1', dest: 'g5', brush: 'green' },
              { orig: 'g5', dest: 'e7', brush: 'yellow' },
            ],
          },
          {
            san: 'h6',
            note: 'Siyah fili hemen geri itmeye çalışıyor.',
            arrows: [{ orig: 'h6', dest: 'g5', brush: 'red' }],
          },
          {
            san: 'Bh4',
            note: 'Fili kritik h4-d8 çaprazında tutuyoruz; g5 sürüşü şah kanadını ciddi biçimde zayıflatır.',
            arrows: [
              { orig: 'g5', dest: 'h4', brush: 'green' },
              { orig: 'h4', dest: 'e7', brush: 'blue' },
            ],
          },
          {
            san: 'c5',
            note: 'Siyah merkeze saldırarak inisiyatif arıyor.',
            arrows: [{ orig: 'c5', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'e3',
            note: 'Sağlam yapı! d4 karesini destekleyip Nf3-Bd3-c3 ile zahmetsiz ve uyumlu bir gelişim elde ediyoruz.',
            arrows: [
              { orig: 'e2', dest: 'e3', brush: 'green' },
              { orig: 'e3', dest: 'd4', brush: 'blue' },
              { orig: 'f1', dest: 'd3', brush: 'yellow' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'rep-carokann',
    name: 'Caro-Kann Savunması',
    side: 'black',
    description:
      '1. e4 c6 — Kaya gibi sağlam piyon yapısı, açık c8 fili ve oyun sonunda yapısal üstünlük sunan 1. e4 karşısı Siyah repertuvarı.',
    accent: '#a78bfa',
    lines: [
      {
        chapter: 'Caro-Kann — İlerleme (Advance)',
        isMainline: true,
        steps: [
          {
            san: 'e4',
            note: 'Beyaz merkez piyonunu sürüyor.',
            arrows: [{ orig: 'e2', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Caro-Kann! 2...d5 sürüşünü bir piyonla destekleyerek c8 filinin yolunu açık bırakıyoruz.',
            arrows: [
              { orig: 'c7', dest: 'c6', brush: 'green' },
              { orig: 'c6', dest: 'd5', brush: 'blue' },
            ],
          },
          {
            san: 'd4',
            note: 'Beyaz klasik ikili merkezi kuruyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'e4 merkezine doğrudan meydan okuyoruz.',
            arrows: [
              { orig: 'd7', dest: 'd5', brush: 'green' },
              { orig: 'd5', dest: 'e4', brush: 'yellow' },
            ],
          },
          {
            san: 'e5',
            note: 'İlerleme Varyantı: Beyaz alan kazanıp f6 karesini alıyor.',
            arrows: [{ orig: 'e4', dest: 'e5', brush: 'red' }],
          },
          {
            san: 'Bf5',
            note: 'Caro-Kann’ın altın kuralı! e6 oynamadan önce beyaz kare filini piyon zincirinin dışına geliştiriyoruz.',
            arrows: [
              { orig: 'c8', dest: 'f5', brush: 'green' },
              { orig: 'f5', dest: 'c2', brush: 'blue' },
            ],
          },
          {
            san: 'Nf3',
            note: 'Beyaz doğal taş gelişimiyle devam ediyor.',
            arrows: [{ orig: 'g1', dest: 'f3', brush: 'red' }],
          },
          {
            san: 'e6',
            note: 'd5 piyonunu sağlamlaştırıp f8 filine çıkış açıyoruz; artık c8 fili dışarıda!',
            arrows: [
              { orig: 'e7', dest: 'e6', brush: 'green' },
              { orig: 'e6', dest: 'd5', brush: 'blue' },
            ],
          },
          {
            san: 'Be2',
            note: 'Beyaz sakin biçimde kısa roka hazırlanıyor.',
            arrows: [{ orig: 'f1', dest: 'e2', brush: 'red' }],
          },
          {
            san: 'c5',
            note: 'Kritik karşı darbe! Beyazın d4 merkez tabanını parçalayarak c-hattında ve b8 atı için alan açıyoruz.',
            arrows: [
              { orig: 'c6', dest: 'c5', brush: 'green' },
              { orig: 'c5', dest: 'd4', brush: 'yellow' },
              { orig: 'b8', dest: 'c6', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Caro-Kann — Klasik (3. Nc3)',
        isMainline: true,
        steps: [
          {
            san: 'e4',
            note: 'Beyaz merkez piyonunu sürüyor.',
            arrows: [{ orig: 'e2', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Caro-Kann başlangıcı.',
            arrows: [{ orig: 'c7', dest: 'c6', brush: 'green' }],
          },
          {
            san: 'd4',
            note: 'Beyaz merkezi kuruyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'e4 piyonuna saldırıyoruz.',
            arrows: [{ orig: 'd5', dest: 'e4', brush: 'yellow' }],
          },
          {
            san: 'Nc3',
            note: 'Klasik Varyant: Beyaz e4 piyonunu atla koruyor.',
            arrows: [{ orig: 'c3', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'dxe4',
            note: 'Merkezi sadeleştirip c8 filimize f5 karesini açıyoruz.',
            arrows: [{ orig: 'd5', dest: 'e4', brush: 'green' }],
          },
          {
            san: 'Nxe4',
            note: 'Beyaz atı merkeze yerleşiyor.',
            arrows: [{ orig: 'c3', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'Bf5',
            note: 'Fili tempoyla geliştiriyoruz! e4 atını rahatsız edip piyon zincirinin dışında aktif kalıyoruz.',
            arrows: [
              { orig: 'c8', dest: 'f5', brush: 'green' },
              { orig: 'f5', dest: 'e4', brush: 'yellow' },
            ],
          },
          {
            san: 'Ng3',
            note: 'Beyaz atını çekerek f5 filini kovalıyor.',
            arrows: [{ orig: 'g3', dest: 'f5', brush: 'red' }],
          },
          {
            san: 'Bg6',
            note: 'Fili güvenli h7-b1 çaprazında koruyoruz; ardından ...Nd7, ...e6 ve ...Ngf6 ile kaya gibi sağlam konum elde edeceğiz.',
            arrows: [
              { orig: 'f5', dest: 'g6', brush: 'green' },
              { orig: 'g6', dest: 'c2', brush: 'blue' },
              { orig: 'h7', dest: 'h6', brush: 'yellow' },
            ],
          },
        ],
      },
      {
        chapter: 'Caro-Kann — Değişme (3. exd5)',
        steps: [
          {
            san: 'e4',
            note: 'Beyaz e4 ile başlıyor.',
            arrows: [{ orig: 'e2', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Caro-Kann Savunması.',
            arrows: [{ orig: 'c7', dest: 'c6', brush: 'green' }],
          },
          {
            san: 'd4',
            note: 'Beyaz d4 sürüyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Merkezi sorguluyoruz.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'green' }],
          },
          {
            san: 'exd5',
            note: 'Değişme Varyantı: Beyaz Carlsbad piyon yapısına geçiyor.',
            arrows: [{ orig: 'e4', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'cxd5',
            note: 'c-hattını açıyor ve b8 atımız için ideal c6 karesini boşaltıyoruz.',
            arrows: [
              { orig: 'c6', dest: 'd5', brush: 'green' },
              { orig: 'b8', dest: 'c6', brush: 'blue' },
            ],
          },
          {
            san: 'Bd3',
            note: 'Beyaz fili aktif çapraza çıkarıp ...Bf5 fikrini engelliyor.',
            arrows: [{ orig: 'd3', dest: 'f5', brush: 'red' }],
          },
          {
            san: 'Nc6',
            note: 'Doğrudan d4 piyonuna baskı kurarak hızlı gelişim sağlıyoruz.',
            arrows: [
              { orig: 'b8', dest: 'c6', brush: 'green' },
              { orig: 'c6', dest: 'd4', brush: 'yellow' },
            ],
          },
          {
            san: 'c3',
            note: 'Beyaz d4 piyonunu pekiştiriyor.',
            arrows: [{ orig: 'c3', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'Nf6',
            note: 'Uyumlu gelişim! Sıradaki plan: ...Bg4 ile f3 atını açmaza almak, ...e6 ve vezir kanadında azınlık saldırısı.',
            arrows: [
              { orig: 'g8', dest: 'f6', brush: 'green' },
              { orig: 'c8', dest: 'g4', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Caro-Kann — İki At (2. Nc3 / 3. Nf3)',
        steps: [
          {
            san: 'e4',
            note: 'Beyaz e4 ile başlıyor.',
            arrows: [{ orig: 'e2', dest: 'e4', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Caro-Kann Savunması.',
            arrows: [{ orig: 'c7', dest: 'c6', brush: 'green' }],
          },
          {
            san: 'Nc3',
            note: 'Beyaz d4 yerine önce atını geliştiriyor.',
            arrows: [{ orig: 'b1', dest: 'c3', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Hemen merkezi ele geçiriyoruz.',
            arrows: [
              { orig: 'd7', dest: 'd5', brush: 'green' },
              { orig: 'd5', dest: 'e4', brush: 'yellow' },
            ],
          },
          {
            san: 'Nf3',
            note: 'İki At Saldırısı: Beyaz hızlı taş gelişimine odaklanıyor.',
            arrows: [{ orig: 'g1', dest: 'f3', brush: 'red' }],
          },
          {
            san: 'Bg4',
            note: 'f3 atını açmaza alıyoruz! Beyaz karelerdeki baskımızı artırıp piyon zincirini e6 ile rahatça kuracağız.',
            arrows: [
              { orig: 'c8', dest: 'g4', brush: 'green' },
              { orig: 'g4', dest: 'd1', brush: 'yellow' },
            ],
          },
          {
            san: 'h3',
            note: 'Beyaz fili sorguluyor.',
            arrows: [{ orig: 'h3', dest: 'g4', brush: 'red' }],
          },
          {
            san: 'Bxf3',
            note: 'Fil çiftini veriyoruz ama karşılığında d4/e5 beyaz kareleri üzerinde tam kontrol ve pürüzsüz gelişim alıyoruz.',
            arrows: [{ orig: 'g4', dest: 'f3', brush: 'green' }],
          },
          {
            san: 'Qxf3',
            note: 'Beyaz vezirle alıyor.',
            arrows: [{ orig: 'd1', dest: 'f3', brush: 'red' }],
          },
          {
            san: 'e6',
            note: 'Kaya gibi sağlam! d5’i koruyup ...Nf6, ...Bc5 veya ...Be7 ile rahatça eşitlik hatta üstünlük arıyoruz.',
            arrows: [
              { orig: 'e7', dest: 'e6', brush: 'green' },
              { orig: 'g8', dest: 'f6', brush: 'blue' },
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'rep-slav',
    name: 'Slav Savunması',
    side: 'black',
    description:
      '1. d4 d5 2. c4 c6 — c8 filini kilitlemeden d5 merkezini koruyan, sağlam ve dinamik 1. d4 karşısı Siyah repertuvarı.',
    accent: '#34d399',
    lines: [
      {
        chapter: 'Slav — Ana Hat (4...dxc4)',
        isMainline: true,
        steps: [
          {
            san: 'd4',
            note: 'Beyaz vezir piyonuyla başlıyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Merkezde eşit alan tutuyoruz.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'green' }],
          },
          {
            san: 'c4',
            note: 'Vezir Gambiti: Beyaz d5 merkezine baskı kuruyor.',
            arrows: [{ orig: 'c4', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Slav Savunması! d5 piyonunu korurken c8 filinin yolunu açık tutuyoruz.',
            arrows: [
              { orig: 'c7', dest: 'c6', brush: 'green' },
              { orig: 'c6', dest: 'd5', brush: 'blue' },
              { orig: 'c8', dest: 'f5', brush: 'yellow' },
            ],
          },
          {
            san: 'Nf3',
            note: 'Beyaz e5 karesini kontrol ederek gelişiyor.',
            arrows: [{ orig: 'g1', dest: 'f3', brush: 'red' }],
          },
          {
            san: 'Nf6',
            note: 'Doğal gelişim; d5’i destekleyip e4 sürüşünü zorlaştırıyoruz.',
            arrows: [
              { orig: 'g8', dest: 'f6', brush: 'green' },
              { orig: 'f6', dest: 'e4', brush: 'blue' },
            ],
          },
          {
            san: 'Nc3',
            note: 'Beyaz d5 baskısını artırıyor.',
            arrows: [{ orig: 'c3', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'dxc4',
            note: 'Ana Slav fikri! c4 piyonunu alıp ...b5 ile koruma tehdidi yaratarak Beyazı a4 oynamaya zorluyoruz.',
            arrows: [
              { orig: 'd5', dest: 'c4', brush: 'green' },
              { orig: 'b7', dest: 'b5', brush: 'yellow' },
            ],
          },
          {
            san: 'a4',
            note: 'Beyaz ...b5 hamlesini engelliyor ama b4 karesini kalıcı olarak zayıflatıyor.',
            arrows: [
              { orig: 'a2', dest: 'a4', brush: 'red' },
              { orig: 'b4', brush: 'yellow' },
            ],
          },
          {
            san: 'Bf5',
            note: 'Mükemmel kare! Fil zincirin dışına çıktı ve Beyazın e4 sürüşünü doğrudan durduruyor; sırada ...e6 ve ...Bb4 var.',
            arrows: [
              { orig: 'c8', dest: 'f5', brush: 'green' },
              { orig: 'f5', dest: 'e4', brush: 'blue' },
              { orig: 'f8', dest: 'b4', brush: 'yellow' },
            ],
          },
        ],
      },
      {
        chapter: 'Slav — Değişme (3. cxd5)',
        steps: [
          {
            san: 'd4',
            note: 'Beyaz d4 oynuyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Merkezde simetrik duruş.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'green' }],
          },
          {
            san: 'c4',
            note: 'Vezir Gambiti.',
            arrows: [{ orig: 'c4', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Slav Savunması.',
            arrows: [{ orig: 'c7', dest: 'c6', brush: 'green' }],
          },
          {
            san: 'cxd5',
            note: 'Değişme Slav: Beyaz açık c-hattında simetrik oyun seçiyor.',
            arrows: [{ orig: 'c4', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'cxd5',
            note: 'Simetrik alış; b8 atı için c6 karesi ve tüm taşlarımız için serbest hatlar açıldı.',
            arrows: [
              { orig: 'c6', dest: 'd5', brush: 'green' },
              { orig: 'b8', dest: 'c6', brush: 'blue' },
            ],
          },
          {
            san: 'Nc3',
            note: 'Beyaz gelişimine devam ediyor.',
            arrows: [{ orig: 'b1', dest: 'c3', brush: 'red' }],
          },
          {
            san: 'Nf6',
            note: 'En esnek gelişim hamlesi.',
            arrows: [{ orig: 'g8', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'Bf4',
            note: 'Beyaz filini c7 karesine yöneltiyor.',
            arrows: [{ orig: 'f4', dest: 'c7', brush: 'red' }],
          },
          {
            san: 'Nc6',
            note: 'Aktif at gelişimi! e5 ve d4 karelerini kontrol ediyor, ardından ...Bf5 ve ...e6 ile tam eşitlik sağlıyoruz.',
            arrows: [
              { orig: 'b8', dest: 'c6', brush: 'green' },
              { orig: 'c8', dest: 'f5', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Slav — Yavaş 3. Nc3 & 4. e3',
        steps: [
          {
            san: 'd4',
            note: 'Beyaz d4 oynuyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Merkezi tutuyoruz.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'green' }],
          },
          {
            san: 'c4',
            note: 'Vezir Gambiti.',
            arrows: [{ orig: 'c4', dest: 'd5', brush: 'red' }],
          },
          {
            san: 'c6',
            note: 'Slav Savunması.',
            arrows: [{ orig: 'c7', dest: 'c6', brush: 'green' }],
          },
          {
            san: 'Nc3',
            note: 'Beyaz 3. Nf3 yerine önce 3. Nc3 oynuyor.',
            arrows: [{ orig: 'b1', dest: 'c3', brush: 'red' }],
          },
          {
            san: 'Nf6',
            note: 'Merkez kontrolünü koruyoruz (3...e6 yerine filin yolunu açık tutuyoruz).',
            arrows: [{ orig: 'g8', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'e3',
            note: 'Beyaz sakin bir yapı kuruyor ama c1 filini içeride bırakıyor.',
            arrows: [{ orig: 'e2', dest: 'e3', brush: 'red' }],
          },
          {
            san: 'Bf5',
            note: 'Beyaz 4. e3 ile yavaşladığı anda c8 filini hemen zincirin dışına çıkarıyoruz! Sonrasında ...e6 ile harika bir Slav yapımız olacak.',
            arrows: [
              { orig: 'c8', dest: 'f5', brush: 'green' },
              { orig: 'e7', dest: 'e6', brush: 'blue' },
            ],
          },
        ],
      },
      {
        chapter: 'Anti-London (2. Bf4)',
        isMainline: true,
        steps: [
          {
            san: 'd4',
            note: 'Beyaz d4 ile başlıyor.',
            arrows: [{ orig: 'd2', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'd5',
            note: 'Merkezde sağlam duruş.',
            arrows: [{ orig: 'd7', dest: 'd5', brush: 'green' }],
          },
          {
            san: 'Bf4',
            note: 'Londra Sistemi: Beyaz c4 yerine fili hemen dışarı çıkarıyor.',
            arrows: [{ orig: 'c1', dest: 'f4', brush: 'red' }],
          },
          {
            san: 'Nf6',
            note: 'Esnek gelişimle e4 karesini tutuyoruz.',
            arrows: [{ orig: 'g8', dest: 'f6', brush: 'green' }],
          },
          {
            san: 'e3',
            note: 'Beyaz standart Londra piramidini kuruyor.',
            arrows: [{ orig: 'e2', dest: 'e3', brush: 'red' }],
          },
          {
            san: 'c5',
            note: 'Anti-London’un kalbi! c6 yerine doğrudan c5 ile d4 merkezine vurup ...Qb6 ile zayıflayan b2 piyonunu hedefliyoruz.',
            arrows: [
              { orig: 'c7', dest: 'c5', brush: 'green' },
              { orig: 'c5', dest: 'd4', brush: 'yellow' },
              { orig: 'd8', dest: 'b6', brush: 'blue' },
            ],
          },
          {
            san: 'c3',
            note: 'Beyaz klasik d4-c3-e3 üçgenini tamamlıyor.',
            arrows: [{ orig: 'c3', dest: 'd4', brush: 'red' }],
          },
          {
            san: 'Nc6',
            note: 'd4 üzerindeki baskıyı büyütüyoruz! Sıradaki fikirlerimiz ...Qb6 (b2 baskısı) veya ...Bf5 ile aktif karşı oyun.',
            arrows: [
              { orig: 'b8', dest: 'c6', brush: 'green' },
              { orig: 'c6', dest: 'd4', brush: 'yellow' },
              { orig: 'd8', dest: 'b6', brush: 'blue' },
            ],
          },
        ],
      },
    ],
  },
];

export interface BuiltSeedData {
  repertoires: Repertoire[];
  nodes: RepertoireNode[];
  fsrsCards: FsrsCardRecord[];
}

export function buildValidatedStarterData(now = Date.now()): BuiltSeedData {
  const repertoires: Repertoire[] = [];
  const nodes: RepertoireNode[] = [];
  const fsrsCards: FsrsCardRecord[] = [];
  let cursor = now;

  for (const pack of STARTER_PACKS) {
    repertoires.push({
      id: pack.id,
      name: pack.name,
      side: pack.side,
      description: pack.description,
      accent: pack.accent,
      isStarter: true,
      createdAt: now,
      updatedAt: now,
    });

    const nodeMap = new Map<string, RepertoireNode>();
    const rootId = makeNodeId(pack.id, null, null);
    nodeMap.set(rootId, {
      id: rootId,
      repertoireId: pack.id,
      parentId: null,
      chapter: 'Başlangıç',
      fen: START_FEN,
      normalizedFen: normalizeFen(START_FEN),
      moveSan: null,
      moveUci: null,
      ply: 0,
      sideToMove: 'w',
      note: pack.description,
      arrows: [],
      isMainline: true,
      createdAt: cursor++,
    });

    for (const line of pack.lines) {
      const chess = new Chess();
      let parentId = rootId;

      for (let i = 0; i < line.steps.length; i++) {
        const step = line.steps[i];
        const move = chess.move(step.san);
        if (!move) {
          throw new Error(
            `Geçersiz başlangıç hamlesi: pack="${pack.id}", chapter="${line.chapter}", ply=${i + 1}, san="${step.san}"`,
          );
        }

        const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
        const nodeId = makeNodeId(pack.id, parentId, uci);
        const existing = nodeMap.get(nodeId);

        if (!existing) {
          const node: RepertoireNode = {
            id: nodeId,
            repertoireId: pack.id,
            parentId,
            chapter: line.chapter,
            fen: chess.fen(),
            normalizedFen: normalizeFen(chess.fen()),
            moveSan: move.san,
            moveUci: uci,
            ply: i + 1,
            sideToMove: chess.turn() as 'w' | 'b',
            note: step.note,
            arrows: step.arrows ?? [],
            isMainline: Boolean(line.isMainline),
            createdAt: cursor++,
          };
          nodeMap.set(nodeId, node);

          if (isTrainableNode(node, pack.side)) {
            fsrsCards.push(createInitialFsrsRecord(node, now));
          }
        } else if (line.isMainline && !existing.isMainline) {
          existing.isMainline = true;
        }

        parentId = nodeId;
      }
    }

    for (const n of nodeMap.values()) {
      nodes.push(n);
    }
  }

  return { repertoires, nodes, fsrsCards };
}

export async function ensureStarterRepertoiresSeeded(): Promise<boolean> {
  const existingCount = await db.repertoires.count();
  if (existingCount > 0) return false;

  await resetStarterRepertoires(false);
  return true;
}

export async function resetStarterRepertoires(preserveCustom = true): Promise<void> {
  const built = buildValidatedStarterData();
  const starterIds = new Set(built.repertoires.map((r) => r.id));

  await db.transaction('rw', [db.repertoires, db.nodes, db.fsrsCards, db.settings], async () => {
    if (!preserveCustom) {
      await db.repertoires.clear();
      await db.nodes.clear();
      await db.fsrsCards.clear();
    } else {
      for (const repId of starterIds) {
        await db.nodes.where('repertoireId').equals(repId).delete();
        await db.fsrsCards.where('repertoireId').equals(repId).delete();
        await db.repertoires.delete(repId);
      }
    }

    await db.repertoires.bulkPut(built.repertoires);
    await db.nodes.bulkPut(built.nodes);
    await db.fsrsCards.bulkPut(built.fsrsCards);
    await db.settings.put({ key: 'seededVersion', value: SEED_VERSION });
  });
}
