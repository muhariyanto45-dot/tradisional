import { EnemyKind, RtsUnitRole } from '../types/game';

const OUTLINE = '#483730';

function makeCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function stampMatrix(
  ctx: CanvasRenderingContext2D,
  rows: string[],
  palette: Record<string, string>,
  ox = 0,
  oy = 0
): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') continue;
      const col = palette[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}

function drawOutlinedEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: string,
  highlight?: string,
  shade?: string
): void {
  const x0 = Math.floor(cx - rx - 1);
  const x1 = Math.ceil(cx + rx + 1);
  const y0 = Math.floor(cy - ry - 1);
  const y1 = Math.ceil(cy + ry + 1);

  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const nx = (px - cx) / rx;
      const ny = (py - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d <= 1.0) {
        if (shade && ny > 0.35) {
          ctx.fillStyle = shade;
        } else if (highlight && nx + ny < -0.55) {
          ctx.fillStyle = highlight;
        } else {
          ctx.fillStyle = fill;
        }
        ctx.fillRect(px, py, 1, 1);
      } else if (d <= 1.38) {
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(px, py, 1, 1);
      }
    }
  }
}

function tintHex(hex: string, factor: number): string {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(cleaned.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(cleaned.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(cleaned.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

export class PixelSpriteAtlas {
  private cache = new Map<string, HTMLCanvasElement>();

  private cached(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
    const existing = this.cache.get(key);
    if (existing) return existing;
    const { canvas, ctx } = makeCanvas(w, h);
    draw(ctx);
    this.cache.set(key, canvas);
    return canvas;
  }

  /**
   * Cozy witch/adventurer chibi hero sprite (28x34 logical pixels).
   * Anchor: feet near bottom center (14, 31).
   */
  public getHeroSprite(
    facing: 'down' | 'up' | 'left' | 'right',
    stepFrame: 0 | 1 | 2,
    cloakColor: string,
    hitFlash: boolean
  ): HTMLCanvasElement {
    const key = `hero_${facing}_${stepFrame}_${cloakColor}_${hitFlash ? 1 : 0}`;
    return this.cached(key, 28, 34, (ctx) => {
      if (hitFlash) {
        const base = this.getHeroSprite(facing, stepFrame, cloakColor, false);
        ctx.drawImage(base, 0, 0);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 28, 34);
        return;
      }

      const p: Record<string, string> = {
        O: OUTLINE,
        H: '#273146', // witch hat indigo
        h: '#3B4866', // witch hat highlight
        B: '#A33E3E', // hat ribbon crimson
        G: '#F5C451', // gold buckle
        S: '#FDE0C6', // warm skin
        s: '#EBC0A0', // skin shade
        P: '#F48A82', // rosy cheeks
        E: '#3B2B26', // eyes
        R: '#7F4D34', // chestnut hair
        r: '#A66B4C', // hair highlight
        C: cloakColor || '#2F6F5E', // cozy cloak
        c: tintHex(cloakColor || '#2F6F5E', 1.2), // cloak highlight
        d: tintHex(cloakColor || '#2F6F5E', 0.72), // cloak shade
        T: '#3F2D28', // dress / tunic
        K: '#5B3A29', // boots / leather
      };

      const stepLift = stepFrame === 0 ? 0 : -1;

      if (facing === 'down') {
        const body = [
          '..........OOOOOO............',
          '.........OhhhhhhO...........',
          '........OhHHHHHHHO..........',
          '........OHHHHHHHHHO.........',
          '.......OOBBBBBBBBOO.........',
          '......OHHHHHHHHHGGHO........',
          '....OOOHHHHHHHHHHHHOOO......',
          '...OChhhhhhhhhhhhhhhhCO.....',
          '...OOOOOOOOOOOOOOOOOOOO.....',
          '.....ORrSSSSSSSSSSrRO.......',
          '....ORrSSSSSSSSSSSSrRO......',
          '....ORrSSESSSSSSESSrRO......',
          '....ORrSPSSSSSSSSPSrRO......',
          '....ORrSSsSSSSSSsSSrRO......',
          '.....ORrOOSSSSSSOOrrO.......',
          '....ORrOCcCCCCCCcCOrRO......',
          '....OROCCcCCCCCCcCCORO......',
          '.....OOCdCCCCCCCCdCOO.......',
          '......OCddTTTTTTddCO........',
          '......OdddTTTTTTdddO........',
          '.......OOTTTTTTTTOO.........',
        ];
        stampMatrix(ctx, body, p, 0, 4 + stepLift);
      } else if (facing === 'up') {
        const body = [
          '..........OOOOOO............',
          '.........OhhhhhhO...........',
          '........OhHHHHHHHO..........',
          '........OHHHHHHHHHO.........',
          '.......OOBBBBBBBBBO.........',
          '......OHHHHHHHHHHHHO........',
          '....OOOHHHHHHHHHHHHOOO......',
          '...OChhhhhhhhhhhhhhhhCO.....',
          '...OOOOOOOOOOOOOOOOOOOO.....',
          '.....ORrRRRRRRRRRRrRO.......',
          '....ORrrRRRRRRRRRRrrRO......',
          '....ORRRRRRRRRRRRRRRRO......',
          '....ORrRRRRRRRRRRRRrRO......',
          '.....ORRRRRRRRRRRRRRO.......',
          '.....OORRRRRRRRRRRROO.......',
          '....OROCcCCCCCCCCcCORO......',
          '....OROCCcCCCCCCcCCORO......',
          '.....OOCddddddddddCOO.......',
          '......OCddddddddddCO........',
          '......OddddddddddddO........',
          '.......OOOOOOOOOOOO.........',
        ];
        stampMatrix(ctx, body, p, 0, 4 + stepLift);
      } else {
        const isRight = facing === 'right';
        const sideRows = [
          '.........OOOOOO.............',
          '........OhhhhhhO............',
          '.......OhHHHHHHHO...........',
          '.......OHHHHHHHHHO..........',
          '......OOBBBBBBBBO...........',
          '.....OHHHHHHHHGGHO..........',
          '...OOOHHHHHHHHHHHHOOO.......',
          '..OChhhhhhhhhhhhhhhhCO......',
          '..OOOOOOOOOOOOOOOOOOOO......',
          '.....ORrSSSSSSSSrRO.........',
          '....ORrSSSSSSSSSSrRO........',
          '....ORrSSSSSSSSESrRO........',
          '....ORrSSSSSSSPSSrRO........',
          '....ORrSSsSSSSSSsRO.........',
          '.....OROOSSSSSSOO...........',
          '......OCcCCCCCCcCO..........',
          '.....OCCcCCCCCCcCCO.........',
          '.....OCdCCCCCCCCdCO.........',
          '......OCddTTTTddCO..........',
          '......OdddTTTTdddO..........',
          '.......OOTTTTTTOO...........',
        ];
        const finalRows = isRight
          ? sideRows
          : sideRows.map((row) => row.split('').reverse().join(''));
        stampMatrix(ctx, finalRows, p, 0, 4 + stepLift);
      }

      // Boots with 2-frame step stride
      const leftY = stepFrame === 1 ? 24 : 25;
      const rightY = stepFrame === 2 ? 24 : 25;
      const leftX = facing === 'left' ? 10 : 9;
      const rightX = facing === 'right' ? 15 : 15;
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(leftX, leftY, 4, 4);
      ctx.fillRect(rightX, rightY, 4, 4);
      ctx.fillStyle = '#5B3A29';
      ctx.fillRect(leftX + 1, leftY + 1, 2, 2);
      ctx.fillRect(rightX + 1, rightY + 1, 2, 2);
    });
  }

  /**
   * Lively RTS unit sprites (24x28 logical pixels).
   */
  public getRtsUnitSprite(role: RtsUnitRole, stepFrame: 0 | 1 | 2, hitFlash: boolean): HTMLCanvasElement {
    const key = `unit_${role}_${stepFrame}_${hitFlash ? 1 : 0}`;
    return this.cached(key, 24, 28, (ctx) => {
      if (hitFlash) {
        const base = this.getRtsUnitSprite(role, stepFrame, false);
        ctx.drawImage(base, 0, 0);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 24, 28);
        return;
      }

      const paletteMap: Record<RtsUnitRole, { body: string; hat: string; trim: string }> = {
        worker: { body: '#3B82A6', hat: '#E6BD74', trim: '#7C4D33' },
        scout: { body: '#6D4BB3', hat: '#4B8B5C', trim: '#EAB308' },
        knight: { body: '#C44536', hat: '#94A3B8', trim: '#F5C451' },
        archer: { body: '#46824B', hat: '#36653A', trim: '#8B5A2B' },
      };
      const cfg = paletteMap[role];
      const p: Record<string, string> = {
        O: OUTLINE,
        H: cfg.hat,
        h: tintHex(cfg.hat, 1.18),
        B: cfg.body,
        b: tintHex(cfg.body, 0.75),
        T: cfg.trim,
        S: '#FDE0C6',
        P: '#F48A82',
        E: '#3B2B26',
        K: '#5A3B2B',
      };

      const lift = stepFrame === 0 ? 0 : -1;
      const rows = [
        '.......OOOOOOOO.........',
        '......OhhhhhhhhO........',
        '.....OHHHHHHHHHHO.......',
        '.....OOTTTTTTTTOO.......',
        '......OSSSSSSSSO........',
        '.....OSSSSSSSSSSO.......',
        '.....OSESSSSSSESO.......',
        '.....OSPSSSSSSPSO.......',
        '......OOSSSSSSOO........',
        '.....OBBBBBBBBBBO.......',
        '....OBBTTBBBBTTBBO......',
        '....OBbBBBBBBBBbBO......',
        '.....OOBbBBBBbBOO.......',
        '......OBbbbbbbBO........',
        '.......OOOOOOOO.........',
      ];
      stampMatrix(ctx, rows, p, 0, 4 + lift);

      // Role emblem / tool on side
      if (role === 'knight') {
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(16, 12 + lift, 5, 7);
        ctx.fillStyle = '#CBD5E1';
        ctx.fillRect(17, 13 + lift, 3, 5);
        ctx.fillStyle = '#F5C451';
        ctx.fillRect(18, 14 + lift, 1, 3);
      } else if (role === 'archer') {
        ctx.fillStyle = '#78350F';
        ctx.fillRect(17, 10 + lift, 2, 9);
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(16, 11 + lift, 1, 7);
      } else if (role === 'worker') {
        ctx.fillStyle = '#92400E';
        ctx.fillRect(4, 12 + lift, 3, 6);
      }

      // Feet
      const ly = stepFrame === 1 ? 19 : 20;
      const ry = stepFrame === 2 ? 19 : 20;
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(7, ly, 4, 4);
      ctx.fillRect(13, ry, 4, 4);
      ctx.fillStyle = '#5A3B2B';
      ctx.fillRect(8, ly + 1, 2, 2);
      ctx.fillRect(14, ry + 1, 2, 2);
    });
  }

  /**
   * Expressive storybook creature/enemy sprites (26x26 logical pixels).
   */
  public getEnemySprite(kind: EnemyKind, frame: 0 | 1, hitFlash: boolean): HTMLCanvasElement {
    const key = `enemy_${kind}_${frame}_${hitFlash ? 1 : 0}`;
    return this.cached(key, 26, 26, (ctx) => {
      if (hitFlash) {
        const base = this.getEnemySprite(kind, frame, false);
        ctx.drawImage(base, 0, 0);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 26, 26);
        return;
      }

      const squish = frame === 1 ? 1 : 0;

      if (kind === 'slime') {
        drawOutlinedEllipse(ctx, 13, 16 + squish, 9 + squish, 7 - squish, '#7BB661', '#BCE68E', '#4F8241');
        // Gloss highlight & cute fierce eyes
        ctx.fillStyle = '#ECFCCB';
        ctx.fillRect(8, 12 + squish, 3, 2);
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(9, 15 + squish, 2, 3);
        ctx.fillRect(15, 15 + squish, 2, 3);
        ctx.fillStyle = '#F472B6';
        ctx.fillRect(7, 17 + squish, 2, 1);
        ctx.fillRect(17, 17 + squish, 2, 1);
        return;
      }

      if (kind === 'automaton') {
        const p: Record<string, string> = {
          O: OUTLINE,
          M: '#7E8696',
          m: '#A9B0BE',
          d: '#586070',
          G: '#5E9E52', // moss patch
          Y: '#FDE047', // glowing visor
        };
        const rows = [
          '......OOOOOOOOOO........',
          '.....OGGmmmmmmmmO.......',
          '.....OMMMMMMMMMMO.......',
          '....OMMOOYYYYOOMMO......',
          '....OMMMMMMMMMMMMO......',
          '...OOMdMMMMMMMMdMOO.....',
          '..OmmMMMMMMMMMMMMmmO....',
          '..OMMMdMMMMMMMMdMMMO....',
          '..OMMMdMMMMMMMMdMMMO....',
          '...OOdMMMMMMMMMMdOO.....',
          '.....OdddddddddddO......',
          '......OOOO...OOOO.......',
          '......OmmO...OmmO.......',
          '......OOOO...OOOO.......',
        ];
        stampMatrix(ctx, rows, p, 1, 7 + squish);
        return;
      }

      // Raider: horned woodland imp/bandit
      const p: Record<string, string> = {
        O: OUTLINE,
        R: '#B8423E',
        r: '#D96459',
        d: '#802725',
        H: '#E7D5B8', // horns
        E: '#FEF08A',
        K: '#4A312A',
      };
      const rows = [
        '.....OO........OO.......',
        '....OHHO......OHHO......',
        '.....OO.OOOOOO.OO.......',
        '......OORrrrrROO........',
        '.....ORRRRRRRRRRO.......',
        '.....ORROERROEERO.......',
        '.....ORRRRRRRRRRO.......',
        '......OORdddddOO........',
        '.....OKKRRRRRRKKO.......',
        '.....OKddddddddKO.......',
        '......OOKKKKKKOO........',
        '.......OOO..OOO.........',
        '.......OKO..OKO.........',
        '.......OOO..OOO.........',
      ];
      stampMatrix(ctx, rows, p, 1, 7 + squish);
    });
  }

  /**
   * Lush multi-layer oak, pine, or palm trees matching Little Witch in the Woods.
   */
  public getTreeSprite(kind: 'tree_oak' | 'tree_pine' | 'tree_palm'): HTMLCanvasElement {
    return this.cached(kind, 46, 54, (ctx) => {
      if (kind === 'tree_oak') {
        // Rooted sturdy trunk
        const trunk: Record<string, string> = {
          O: OUTLINE,
          W: '#7C4B30',
          w: '#9D6443',
          d: '#59331F',
        };
        const trunkRows = [
          '.......OOOOOO.......',
          '......OwWWWWWO......',
          '......OwWWWWdO......',
          '......OwWWWWdO......',
          '......OwWWWWdO......',
          '.....OwwWWWWddO.....',
          '....OwWWdOOdWWdO....',
          '...OOdddO..OdddOO...',
        ];
        stampMatrix(ctx, trunkRows, trunk, 13, 39);

        // Multi-lobed leafy canopy
        drawOutlinedEllipse(ctx, 16, 26, 12, 10, '#4E824D', '#6CA664', '#39623A');
        drawOutlinedEllipse(ctx, 30, 26, 12, 10, '#4E824D', '#6CA664', '#39623A');
        drawOutlinedEllipse(ctx, 23, 28, 13, 10, '#5A9456', '#7CB86D', '#417041');
        drawOutlinedEllipse(ctx, 23, 17, 13, 11, '#68A360', '#8EC77A', '#4B7E4A');

        // Crisp leaf cluster highlight pixels
        ctx.fillStyle = '#A7DC8A';
        ctx.fillRect(16, 12, 3, 2);
        ctx.fillRect(22, 10, 4, 2);
        ctx.fillRect(11, 21, 3, 2);
        ctx.fillRect(27, 18, 3, 2);
        return;
      }

      if (kind === 'tree_pine') {
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(19, 40, 8, 10);
        ctx.fillStyle = '#70422A';
        ctx.fillRect(20, 40, 6, 9);

        const layers = [
          { y: 31, halfW: 16, h: 11 },
          { y: 21, halfW: 13, h: 11 },
          { y: 12, halfW: 9, h: 10 },
          { y: 5, halfW: 5, h: 8 },
        ];
        for (const layer of layers) {
          for (let row = 0; row < layer.h; row++) {
            const w = Math.max(1, Math.round(((row + 1) / layer.h) * layer.halfW));
            ctx.fillStyle = OUTLINE;
            ctx.fillRect(23 - w - 1, layer.y + row, (w + 1) * 2, 1);
            ctx.fillStyle = row >= layer.h - 2 ? '#2B5335' : row < 3 ? '#5A945A' : '#3E7147';
            ctx.fillRect(23 - w, layer.y + row, w * 2, 1);
          }
        }
        return;
      }

      // Palm tree
      for (let i = 0; i < 24; i++) {
        const cx = Math.round(22 + Math.sin(i * 0.14) * 4);
        const cy = 22 + i;
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(cx - 3, cy, 6, 1);
        ctx.fillStyle = i % 3 === 0 ? '#78472E' : '#965D3E';
        ctx.fillRect(cx - 2, cy, 4, 1);
      }
      drawOutlinedEllipse(ctx, 13, 18, 10, 4, '#5E9E52', '#82C06D', '#3F733B');
      drawOutlinedEllipse(ctx, 32, 18, 10, 4, '#5E9E52', '#82C06D', '#3F733B');
      drawOutlinedEllipse(ctx, 17, 13, 9, 4, '#6CAE5E', '#94CF7E', '#488244');
      drawOutlinedEllipse(ctx, 29, 13, 9, 4, '#6CAE5E', '#94CF7E', '#488244');
      drawOutlinedEllipse(ctx, 23, 15, 6, 4, '#79B969', '#A3D88B');
    });
  }

  /**
   * Handcrafted village & wilderness props.
   */
  public getPropSprite(type: string, variant = 0): HTMLCanvasElement {
    const key = `prop_${type}_${variant}`;
    if (type === 'fence') {
      return this.cached(key, 32, 26, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          R: '#B3433E', // terracotta shingled fence rail
          r: '#D46056',
          d: '#862E2B',
          W: '#8D5839', // warm oak pickets
          w: '#AE724E',
          B: '#663B24',
        };
        const rows = [
          '....OOOOOO............OOOOOO....',
          '...OrrrrrrO..........OrrrrrrO...',
          '..ORRRRRRRROOOOOOOOOORRRRRRRRO..',
          '..ORrrrrrrrRRRRRRRRRRrrrrrrrRO..',
          '..OdRRRRRRRddddddddddRRRRRRRdO..',
          '...OWWWWWWWWWWWWWWWWWWWWWWWWO...',
          '...OWwBOOWwBOOWwBOOWwBOOWwBWO...',
          '...OWwBOOWwBOOWwBOOWwBOOWwBWO...',
          '...OWwBOOWwBOOWwBOOWwBOOWwBWO...',
          '...OBBBWWBBBWWBBBWWBBBWWBBBBO...',
          '....OOOOOOOOOOOOOOOOOOOOOOOO....',
        ];
        stampMatrix(ctx, rows, p, 0, 10);
      });
    }

    if (type === 'stepping_stone') {
      return this.cached(key, 28, 20, (ctx) => {
        drawOutlinedEllipse(ctx, 14, 10, 10, 6, '#968778', '#B7A796', '#6F6155');
        ctx.fillStyle = '#739D5B';
        ctx.fillRect(6, 12, 3, 2);
        ctx.fillRect(19, 7, 2, 2);
      });
    }

    if (type === 'wildflower') {
      return this.cached(key, 26, 20, (ctx) => {
        const blossoms =
          variant % 3 === 0
            ? ['#FFF7ED', '#FDE047']
            : variant % 3 === 1
            ? ['#F9A8D4', '#FFF7ED']
            : ['#FDE047', '#FB923C'];
        const pts = [
          [6, 12],
          [13, 9],
          [19, 13],
          [10, 15],
        ];
        pts.forEach(([fx, fy], idx) => {
          ctx.fillStyle = '#4B7D44';
          ctx.fillRect(fx, fy + 2, 2, 3);
          ctx.fillStyle = OUTLINE;
          ctx.fillRect(fx - 1, fy - 1, 4, 4);
          ctx.fillStyle = blossoms[idx % blossoms.length];
          ctx.fillRect(fx, fy, 2, 2);
        });
      });
    }

    if (type === 'barrel') {
      return this.cached(key, 24, 28, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          W: '#9A603C',
          w: '#BD7D53',
          d: '#6E4025',
          I: '#525866',
          G: '#78B659', // leafy greens
          V: '#FDE6C4', // turnips/produce
          v: '#E8A87C',
        };
        const rows = [
          '......OOOOOOOOOO......',
          '....OOVvVVGVVvVVOO....',
          '...OOVVVGGVVGGVVVOO...',
          '...OIIIIIIIIIIIIIIO...',
          '..OWwWWWWWWWWWWWWddO..',
          '..OWwWWdWWWWWWdWWddO..',
          '..OWwWWdWWWWWWdWWddO..',
          '..OIIIIIIIIIIIIIIIIO..',
          '..OWwWWdWWWWWWdWWddO..',
          '..OWwWWdWWWWWWdWWddO..',
          '..OIIIIIIIIIIIIIIIIO..',
          '...OWdWWWWWWWWWWdWO...',
          '...OddddddddddddddO...',
          '....OOOOOOOOOOOOOO....',
        ];
        stampMatrix(ctx, rows, p, 1, 9);
      });
    }

    if (type === 'crate') {
      return this.cached(key, 26, 24, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          W: '#9E6642',
          w: '#C2855C',
          d: '#6F4226',
          C: '#EFE4CE', // parchment cloth drape
          c: '#D8C7AB',
        };
        const rows = [
          '...OOOOOOOOOOOOOOOOOO...',
          '..OwwwwwwwwCCCCCCwwwwO..',
          '..OWWWWWWWCCCCCCCCWWWO..',
          '..OOOOOOOOcCCCCCCcOOOO..',
          '..OWwWWWWcCCCCCCCCddWO..',
          '..OWwWdWWcCCCCCCCCddWO..',
          '..OWwWWdWWccccccccddWO..',
          '..OWwWWWdWWWWWWWWdddWO..',
          '..OWwWWWWdWWWWWWddddWO..',
          '..OWddddddddddddddddWO..',
          '...OOOOOOOOOOOOOOOOOO...',
        ];
        stampMatrix(ctx, rows, p, 1, 9);
      });
    }

    if (type === 'streetlamp') {
      return this.cached(key, 22, 42, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          I: '#46373B',
          i: '#695459',
          G: '#FDE047',
          W: '#FEF9C3',
        };
        const rows = [
          '.......OOOOOO.......',
          '......OiiiiiiO......',
          '.....OIIIIIIIIO.....',
          '......OOWWWWO.......',
          '.....OOGGGGGGOO.....',
          '.....OOGWWWWGOO.....',
          '.....OOGGGGGGOO.....',
          '......OIIIIIIO......',
          '.......OOIIOO.......',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '........OIIO........',
          '.......OIIIIO.......',
          '......OIIIIIIO......',
          '.....OOOOOOOOOO.....',
        ];
        stampMatrix(ctx, rows, p, 1, 12);
      });
    }

    if (type === 'bush') {
      return this.cached(key, 28, 22, (ctx) => {
        drawOutlinedEllipse(ctx, 10, 13, 7, 5, '#548E4D', '#76B366', '#3B6B3A');
        drawOutlinedEllipse(ctx, 18, 13, 7, 5, '#548E4D', '#76B366', '#3B6B3A');
        drawOutlinedEllipse(ctx, 14, 10, 8, 6, '#64A159', '#88C476', '#437841');
        // Pink & cream blossom berries
        ctx.fillStyle = '#F9A8D4';
        ctx.fillRect(9, 8, 2, 2);
        ctx.fillRect(17, 10, 2, 2);
        ctx.fillStyle = '#FEF9C3';
        ctx.fillRect(13, 6, 2, 2);
      });
    }

    if (type === 'bench') {
      return this.cached(key, 32, 22, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          W: '#A36B46',
          w: '#C4885F',
          d: '#704429',
          I: '#434A54',
        };
        const rows = [
          '...OOOOOOOOOOOOOOOOOOOOOO...',
          '..OwwwwwwwwwwwwwwwwwwwwwwO..',
          '..OWWWWWWWWWWWWWWWWWWWWWWO..',
          '..OIIIIIIIIIIIIIIIIIIIIIIO..',
          '..OwwwwwwwwwwwwwwwwwwwwwwO..',
          '..OddddddddddddddddddddddO..',
          '...OIIO..............OIIO...',
          '...OOOO..............OOOO...',
        ];
        stampMatrix(ctx, rows, p, 2, 10);
      });
    }

    if (type === 'fountain') {
      return this.cached(key, 36, 34, (ctx) => {
        drawOutlinedEllipse(ctx, 18, 20, 15, 9, '#C7BEB3', '#E3DBD0', '#8F867C');
        drawOutlinedEllipse(ctx, 18, 19, 11, 6, '#4396B8', '#7DD3FC', '#2A6F8E');
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(15, 8, 6, 12);
        ctx.fillStyle = '#D6CEC3';
        ctx.fillRect(16, 9, 4, 10);
        ctx.fillStyle = '#BAE6FD';
        ctx.fillRect(17, 6, 2, 4);
      });
    }

    if (type === 'bridge_deck') {
      return this.cached(key, 44, 28, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          W: '#9B6542',
          w: '#BE845B',
          d: '#6E4228',
          S: '#A39E96',
        };
        const rows = [
          '..OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO..',
          '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO.',
          '.OSwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwSO.',
          '..OWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWO..',
          '..OdWWdWWdWWdWWdWWdWWdWWdWWdWWdWWdWWdWWdWO..',
          '..OWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWO..',
          '.OSddddddddddddddddddddddddddddddddddddddSO.',
          '.OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO.',
          '..OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO..',
        ];
        stampMatrix(ctx, rows, p, 0, 9);
      });
    }

    if (type === 'pond_basin') {
      return this.cached(key, 42, 30, (ctx) => {
        drawOutlinedEllipse(ctx, 21, 16, 18, 11, '#8C857A', '#B5AEA2', '#5F584F');
        drawOutlinedEllipse(ctx, 21, 16, 15, 8, '#3B82A6', '#7DD3FC', '#255F80');
        ctx.fillStyle = '#4D8B4E';
        ctx.fillRect(14, 15, 4, 3);
        ctx.fillRect(25, 13, 3, 2);
        ctx.fillStyle = '#F472B6';
        ctx.fillRect(15, 15, 2, 1);
      });
    }

    if (type === 'sports_field') {
      return this.cached(key, 48, 32, (ctx) => {
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(2, 4, 44, 24);
        ctx.fillStyle = '#4B8E4A';
        ctx.fillRect(3, 5, 42, 22);
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(5, 7, 38, 1);
        ctx.fillRect(5, 24, 38, 1);
        ctx.fillRect(5, 7, 1, 18);
        ctx.fillRect(42, 7, 1, 18);
        ctx.fillRect(23, 7, 1, 18);
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(4, 13, 2, 6);
        ctx.fillRect(42, 13, 2, 6);
      });
    }

    if (type === 'monument') {
      return this.cached(key, 32, 44, (ctx) => {
        drawOutlinedEllipse(ctx, 16, 35, 11, 5, '#9E968C', '#C4BCB1', '#6D665D');
        const p: Record<string, string> = {
          O: OUTLINE,
          S: '#B6AFA5',
          s: '#DBD4C9',
          d: '#7B746C',
          G: '#F59E0B',
          g: '#FDE047',
        };
        const rows = [
          '.......OO.......',
          '......OgGO......',
          '......OGGO......',
          '.....OssssO.....',
          '.....OSSSSO.....',
          '....OssssddO....',
          '....OSSSSddO....',
          '....OSSSSddO....',
          '...OssssssddO...',
          '...OSSSSSSddO...',
          '..OssssssssddO..',
          '..OSSSSSSSSddO..',
          '.OddddddddddddO.',
          '.OOOOOOOOOOOOOO.',
        ];
        stampMatrix(ctx, rows, p, 8, 16);
      });
    }

    if (type === 'rice_hut') {
      return this.cached(key, 34, 34, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          T: '#C89B54',
          t: '#E6BE76',
          d: '#946A34',
          W: '#7C4D31',
        };
        const rows = [
          '.........OOOO.........',
          '.......OOttttOO.......',
          '.....OOttttttttOO.....',
          '...OOttttTTTTttttOO...',
          '..OttttTTTTTTTTddddO..',
          '.OTTTTTTTTTTTTTdddddO.',
          '.OddddddddddddddddddO.',
          '..OOOWWOOOOOOOOWWOOO..',
          '....OWWO......OWWO....',
          '....OWWO......OWWO....',
          '....OWWOOOOOOOOOWO....',
          '....OWWWWWWWWWWWWO....',
          '....OOOOOOOOOOOOOO....',
        ];
        stampMatrix(ctx, rows, p, 6, 12);
      });
    }

    if (type === 'orchard_tree') {
      return this.cached(key, 38, 44, (ctx) => {
        ctx.fillStyle = OUTLINE;
        ctx.fillRect(16, 26, 6, 14);
        ctx.fillStyle = '#8B573A';
        ctx.fillRect(17, 27, 4, 12);
        drawOutlinedEllipse(ctx, 19, 17, 13, 11, '#4C8B48', '#74B865', '#326332');
        drawOutlinedEllipse(ctx, 13, 15, 7, 6, '#5EA055', '#87C874', '#3D753D');
        ctx.fillStyle = '#F97316';
        ctx.fillRect(11, 13, 3, 3);
        ctx.fillRect(22, 11, 3, 3);
        ctx.fillRect(17, 19, 3, 3);
        ctx.fillStyle = '#FDE047';
        ctx.fillRect(12, 13, 1, 1);
        ctx.fillRect(23, 11, 1, 1);
      });
    }

    if (type === 'pier_dock') {
      return this.cached(key, 40, 28, (ctx) => {
        const p: Record<string, string> = {
          O: OUTLINE,
          W: '#9B6542',
          w: '#BD8158',
          d: '#6B3E23',
        };
        const rows = [
          '..OOOOOOOOOOOOOOOOOOOOOOOOOOOO..',
          '.OwwwwwwwwwwwwwwwwwwwwwwwwwwwwO.',
          '.OWWWWWWWWWWWWWWWWWWWWWWWWWWWWO.',
          '.OWWdWWdWWdWWdWWdWWdWWdWWdWWdWO.',
          '.OddddddddddddddddddddddddddddO.',
          '..OdddO.......OdddO......OdddO..',
          '..OdddO.......OdddO......OdddO..',
          '..OOOOO.......OOOOO......OOOOO..',
        ];
        stampMatrix(ctx, rows, p, 4, 10);
      });
    }

    // rock, iron_ore, crystal_node
    return this.cached(key, 28, 24, (ctx) => {
      const isCrystal = type === 'crystal_node';
      const isOre = type === 'iron_ore';
      if (isCrystal) {
        drawOutlinedEllipse(ctx, 14, 15, 9, 5, '#64748B', '#94A3B8', '#475569');
        const p: Record<string, string> = { O: OUTLINE, C: '#38BDF8', c: '#BAE6FD', d: '#0284C7' };
        const shards = [
          '.....OO.....',
          '....OcCO....',
          '...OccCCO...',
          '...OCCdCO...',
          '..OOCddCOO..',
          '.OccCCddCCO.',
          '.OCCddCCddO.',
          '..OOOOOOOO..',
        ];
        stampMatrix(ctx, shards, p, 8, 6);
        return;
      }
      drawOutlinedEllipse(ctx, 14, 14, 10, 7, '#7D7974', '#A5A09A', '#56524E');
      if (isOre) {
        ctx.fillStyle = '#D97706';
        ctx.fillRect(9, 11, 3, 2);
        ctx.fillRect(16, 13, 3, 2);
        ctx.fillStyle = '#FCD34D';
        ctx.fillRect(10, 11, 1, 1);
        ctx.fillRect(17, 13, 1, 1);
      }
    });
  }
}

export const sharedPixelAtlas = new PixelSpriteAtlas();

