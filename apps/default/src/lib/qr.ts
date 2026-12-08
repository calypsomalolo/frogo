/**
 * Minimal QR Code generator — renders to an HTMLCanvasElement.
 * Supports byte mode, error-correction level M, versions 1-20.
 *
 * Public API:
 *   drawQR(canvas, text, { fg, bg, padding })
 */

// ── GF(256) for Reed-Solomon ─────────────────────────────────────────────────
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function () {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x = x < 128 ? x << 1 : (x << 1) ^ 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsPoly(n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const f = [1, EXP[i]];
    const r = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++)
      for (let k = 0; k < f.length; k++) r[j + k] ^= mul(g[j], f[k]);
    g = r;
  }
  return g;
}

function rsEC(data: number[], n: number): number[] {
  const g = rsPoly(n);
  const out = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const c = out[i];
    if (c) for (let j = 0; j < g.length; j++) out[i + j] ^= mul(g[j], c);
  }
  return out.slice(data.length);
}

// ── Version table: [totalDC, ecPerBlock, numBlocks, maxBytes] ─────────────────
// Error level M
const VT: [number, number, number, number][] = [
  [0,0,0,0],
  [16,10,1,14],[28,16,1,26],[44,26,2,42],[64,18,2,62],
  [86,24,2,84],[108,16,4,106],[124,18,4,122],[154,22,4,152],
  [182,22,5,180],[216,26,5,213],[254,30,5,251],[290,22,8,287],
  [334,22,9,331],[365,24,9,362],[415,24,10,412],[453,28,10,450],
  [507,28,11,504],[563,26,13,560],[627,26,14,624],[669,26,16,666],
];
const pickVer = (n: number) => {
  for (let v = 1; v <= 20; v++) if (VT[v][3] >= n) return v;
  throw new Error('Text too long for QR');
};

// ── Alignment centres (version 2-20) ─────────────────────────────────────────
const ALIGN: Record<number, number[]> = {
  2:[6,18],3:[6,22],4:[6,26],5:[6,30],6:[6,34],
  7:[6,22,38],8:[6,24,42],9:[6,26,46],10:[6,28,50],
  11:[6,30,54],12:[6,32,58],13:[6,34,62],14:[6,26,46,66],
  15:[6,26,48,70],16:[6,26,50,74],17:[6,30,54,78],
  18:[6,30,56,82],19:[6,30,58,86],20:[6,34,62,90],
};

// ── Format strings for EC level M, masks 0-7 (pre-XOR with 101010000010010) ──
const FMT = [
  0b101010000010010,0b101000100100101,0b101111001111100,0b101101101001011,
  0b100010111111001,0b100000011001110,0b100111110010111,0b100101010100000,
];

// ── Matrix helpers ────────────────────────────────────────────────────────────
type Mat = number[][];   // 0=light, 1=dark, -1=unset data region

const newMat = (sz: number): Mat => Array.from({length:sz}, () => new Array(sz).fill(-1));

function setFinder(m: Mat, r: number, c: number) {
  for (let dr = -1; dr <= 7; dr++)
    for (let dc = -1; dc <= 7; dc++) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= m.length || nc < 0 || nc >= m.length) continue;
      const dark = dr===0||dr===6||dc===0||dc===6||
                   (dr>=2&&dr<=4&&dc>=2&&dc<=4)||
                   dr===-1||dr===7||dc===-1||dc===7;
      m[nr][nc] = dark ? 1 : 0;
    }
}

function setAlignment(m: Mat, centres: number[]) {
  for (const r of centres) for (const c of centres) {
    // Skip if overlaps a finder
    if ((r <= 8 && c <= 8)||(r <= 8 && c >= m.length-8)||(r >= m.length-8 && c <= 8)) continue;
    for (let dr = -2; dr <= 2; dr++)
      for (let dc = -2; dc <= 2; dc++)
        m[r+dr][c+dc] = (Math.abs(dr)===2||Math.abs(dc)===2||(!dr&&!dc)) ? 1 : 0;
  }
}

function setTiming(m: Mat) {
  const sz = m.length;
  for (let i = 8; i < sz-8; i++) {
    if (m[6][i] < 0) m[6][i] = i%2===0 ? 1 : 0;
    if (m[i][6] < 0) m[i][6] = i%2===0 ? 1 : 0;
  }
}

function reserveFormat(m: Mat) {
  const sz = m.length;
  for (let i = 0; i < 9; i++) {
    if (m[8][i] < 0) m[8][i] = 0;
    if (m[i][8] < 0) m[i][8] = 0;
  }
  for (let i = 0; i < 8; i++) {
    if (m[8][sz-1-i] < 0) m[8][sz-1-i] = 0;
    if (m[sz-1-i][8] < 0) m[sz-1-i][8] = 0;
  }
  m[sz-8][8] = 1; // dark module
}

function writeFormat(m: Mat, mask: number) {
  const sz = m.length;
  const bits = FMT[mask];
  const seq = Array.from({length:15}, (_,i) => (bits>>i)&1); // LSB first
  // horizontal top (cols 0-8)
  for (let i = 0; i <= 5; i++) m[8][i] = seq[i];
  m[8][7] = seq[6]; // skip col 6
  m[8][8] = seq[7];
  // vertical left (rows 0-8)
  for (let i = 0; i <= 5; i++) m[i][8] = seq[14-i];
  m[7][8] = seq[8];
  // right side
  for (let i = 0; i < 7; i++) m[8][sz-7+i] = seq[7+i];
  // bottom side
  for (let i = 0; i < 7; i++) m[sz-7+i][8] = seq[6-i];
}

// ── Data placement ────────────────────────────────────────────────────────────
function placeData(m: Mat, bits: number[]) {
  const sz = m.length;
  let bi = 0;
  let up = true;
  for (let col = sz-1; col >= 1; col -= 2) {
    if (col === 6) col--; // skip timing column
    for (let row = 0; row < sz; row++) {
      const r = up ? sz-1-row : row;
      for (let d = 0; d < 2; d++) {
        const c = col - d;
        if (m[r][c] === -1) {
          m[r][c] = bi < bits.length ? bits[bi] : 0;
          bi++;
        }
      }
    }
    up = !up;
  }
}

// ── Mask functions ────────────────────────────────────────────────────────────
const MASKS: ((r:number,c:number)=>boolean)[] = [
  (r,c) => (r+c)%2===0,
  (r,_c) => r%2===0,
  (_r,c) => c%3===0,
  (r,c) => (r+c)%3===0,
  (r,c) => (Math.floor(r/2)+Math.floor(c/3))%2===0,
  (r,c) => (r*c)%2+(r*c)%3===0,
  (r,c) => ((r*c)%2+(r*c)%3)%2===0,
  (r,c) => ((r+c)%2+(r*c)%3)%2===0,
];

function applyMask(m: Mat, mask: number) {
  const fn = MASKS[mask];
  const sz = m.length;
  for (let r = 0; r < sz; r++)
    for (let c = 0; c < sz; c++)
      if (m[r][c] === 0 || m[r][c] === 1)
        if (fn(r,c)) m[r][c] ^= 1;
}

function penalty(m: Mat): number {
  const sz = m.length;
  let p = 0;
  for (let r = 0; r < sz; r++) {
    for (let c = 0; c < sz-4; c++) {
      const v = m[r][c];
      if (v===m[r][c+1]&&v===m[r][c+2]&&v===m[r][c+3]&&v===m[r][c+4]) p+=3;
    }
    for (let c = 0; c < sz-4; c++) {
      const v = m[c][r];
      if (v===m[c+1][r]&&v===m[c+2][r]&&v===m[c+3][r]&&v===m[c+4][r]) p+=3;
    }
  }
  for (let r = 0; r < sz-1; r++)
    for (let c = 0; c < sz-1; c++)
      if (m[r][c]===m[r+1][c]&&m[r][c]===m[r][c+1]&&m[r][c]===m[r+1][c+1]) p+=3;
  return p;
}

// ── Encode ────────────────────────────────────────────────────────────────────
function encodeQR(text: string): Mat {
  const bytes = Array.from(new TextEncoder().encode(text));
  const ver = pickVer(bytes.length);
  const sz = 17+4*ver;
  const [totalDC, ecPerBlk, numBlks] = VT[ver];

  // Build data bits (byte mode, EC level M)
  const bits: number[] = [];
  const push = (val: number, n: number) => {
    for (let i = n-1; i >= 0; i--) bits.push((val>>i)&1);
  };
  push(0b0100, 4);                             // mode indicator
  push(bytes.length, ver < 10 ? 8 : 16);      // char count
  for (const b of bytes) push(b, 8);
  // terminator & padding
  for (let i=0;i<4&&bits.length<totalDC*8;i++) bits.push(0);
  while (bits.length%8) bits.push(0);
  const pad=[0xEC,0x11]; let pi=0;
  while (bits.length<totalDC*8) { const pb=pad[pi++%2]; push(pb,8); }

  // Codewords
  const cw = Array.from({length:totalDC}, (_,i) => {
    let b=0; for(let j=0;j<8;j++) b=(b<<1)|bits[i*8+j]; return b;
  });

  // Block / RS interleaving
  const dcBlks: number[][] = [];
  const ecBlks: number[][] = [];
  let off=0;
  const shortBlk = Math.floor(totalDC/numBlks);
  const longBlks = totalDC%numBlks;
  for (let b=0;b<numBlks;b++) {
    const len = b < numBlks-longBlks ? shortBlk : shortBlk+1;
    const blk = cw.slice(off, off+len);
    dcBlks.push(blk);
    ecBlks.push(rsEC(blk, ecPerBlk));
    off+=len;
  }

  const final: number[] = [];
  const maxDC = Math.max(...dcBlks.map(b=>b.length));
  for (let i=0;i<maxDC;i++) for (const blk of dcBlks) if (i<blk.length) final.push(blk[i]);
  for (let i=0;i<ecPerBlk;i++) for (const blk of ecBlks) final.push(blk[i]);

  // Convert final codewords to bits
  const dataBits: number[] = [];
  for (const byte of final) for (let i=7;i>=0;i--) dataBits.push((byte>>i)&1);

  // Build matrix
  const m = newMat(sz);
  setFinder(m, 0, 0);
  setFinder(m, 0, sz-7);
  setFinder(m, sz-7, 0);
  if (ALIGN[ver]) setAlignment(m, ALIGN[ver]);
  setTiming(m);
  reserveFormat(m);

  // Place data bits
  placeData(m, dataBits);

  // Pick best mask
  let bestMask=0, bestPen=Infinity;
  for (let mask=0;mask<8;mask++) {
    const copy = m.map(r=>[...r]);
    applyMask(copy, mask);
    const p = penalty(copy);
    if (p<bestPen) { bestPen=p; bestMask=mask; }
  }

  applyMask(m, bestMask);
  writeFormat(m, bestMask);

  return m;
}

// ── Canvas renderer ────────────────────────────────────────────────────────────
export interface DrawQROptions {
  fg?: string;
  bg?: string;
  padding?: number;
}

export function drawQR(
  canvas: HTMLCanvasElement,
  text: string,
  { fg='#000000', bg='#ffffff', padding=4 }: DrawQROptions = {},
) {
  const m = encodeQR(text);
  const sz = m.length;
  const total = sz + padding*2;
  const scale = Math.max(1, Math.floor(canvas.width / total));
  canvas.width  = total * scale;
  canvas.height = total * scale;

  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = fg;

  for (let r=0;r<sz;r++)
    for (let c=0;c<sz;c++)
      if (m[r][c]===1)
        ctx.fillRect((c+padding)*scale, (r+padding)*scale, scale, scale);
}
