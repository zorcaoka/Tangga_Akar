/*
 * hero2d.js: karakter "petualang berjubah" sebagai sprite 2D bergaya 1-bit.
 *
 * Cara kerja:
 *  1. Setiap frame, Hero2D.update() menghitung pose (kaki, badan, lengan, tudung, lentera,
 *     peti di punggung, jubah) dalam "unit desain", lalu menggambarnya ke buffer RGBA W x H
 *     memakai rasterizer sendiri (tanpa anti-alias).
 *  2. Buffer itu menjadi DataTexture yang ditempel di quad (Hero2D.quad) sebagai anak kamera,
 *     sehingga karakter selalu menghadap kamera.
 *  3. Shader post-process di index.html mengubah hasil itu menjadi dither 1-bit.
 *
 * Yang diekspor: K, W, H, AX, AY, QOFF, dan kelas Hero2D.
 * Input dari index.html dijelaskan di komentar Hero2D.update().
 */
import * as THREE from 'three';

// K: faktor skala unit desain ke piksel buffer.
// W, H: ukuran buffer. AX, AY: posisi titik asal desain (0,0) di buffer (AY diukur dari bawah).
// QOFF: selisih pinggul terhadap pusat quad, dipakai index.html untuk menempatkan quad.
export const K = 1.2, W = 352, H = 272, AX = 176, AY = 232, QOFF = AY - H / 2;
// buf: piksel RGBA hasil gambar frame ini. Diisi ulang setiap update(), lalu dikirim ke GPU.
const buf = new Uint8Array(W * H * 4);
// b32: tampilan 32-bit atas buf. Tidak dipakai saat ini (sisa).
const b32 = new Uint32Array(buf.buffer);

// Helper matematika: cl = jepit ke [a,b], lerp = interpolasi linear, sm/ss = smoothstep, rot = putar titik 2D.
const cl = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const sm = x => { x = cl(x, 0, 1); return x * x * (3 - 2 * x) };
const ss = (a, b, x) => sm((x - a) / (b - a));
const rot = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c] };

// nilai tekstur agar setelah post-process dither tingkat terangnya sesuai keinginan (0..1)
// LUMT: tabel konversi nilai terang -> nilai tekstur. Disiapkan untuk pengaturan tingkat terang, tetapi tidak dipakai saat ini (sisa).
const LUMT = (() => {
  const t = new Uint8Array(256), g = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const f = i / 255; let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; (ss(.2, .88, m) < f) ? lo = m : hi = m }
    t[i] = Math.round(255 * lo * lo);
  }
  for (let i = 0; i < 256; i++) g[i] = t[Math.round(255 * Math.pow(i / 255, 1.75))];
  return g;
})();

// LAMP: posisi dan kedipan lentera dalam piksel layar. Ditulis di update(), tetapi index.html
// tidak membacanya. Index.html membaca posisi lentera lewat Hero2D.lantern (sisa, bisa dihapus).
const LAMP = { x: 0, y: 80, on: 1 };

// ---------- rasterizer 1-bit ----------
// Tiap piksel sprite hanya hitam atau putih. Nada (0..1) diubah jadi pola tetap:
// putih, arsir diagonal terang, kotak-kotak 50%, arsir gelap, hitam.
// Tiap bentuk punya id; bentuk yang digambar belakangan mendapat garis tinta 1 px
// di tepi yang menumpuk bentuk lain, sehingga bagian tubuh tidak melebur.
// idb: id bentuk per piksel, untuk garis tinta. gmap: pemetaan nama grup (grp) ke id.
// cid: penghitung id bentuk, direset setiap frame.
const idb = new Uint16Array(W * H), gmap = new Map(); let cid = 0;
// putaran seluruh tubuh (berguling) diterapkan pada titik bentuk sebelum dirasterisasi, agar pola 1-bit tetap tajam
let XF = null;
const xfp = (x, y) => { if (!XF) return [x, y]; const dx = x - XF.px, dy = y - XF.py; return [XF.px + dx * XF.c - dy * XF.s, XF.py + dx * XF.s + dy * XF.c] };
const newId = k => k.noid ? 0 : k.grp ? (gmap.get(k.grp) || (gmap.set(k.grp, ++cid), cid)) : ++cid;
function bit(v, x, y) {
  if (v >= .82) return 1;
  if (v >= .64) return ((x + y) & 3) ? 1 : 0;   // arsir diagonal terang
  if (v >= .46) return (x ^ y) & 1;             // kotak-kotak
  if (v >= .3) return ((x - y) & 3) ? 0 : 1;    // arsir gelap: garis putih tipis di atas hitam
  return 0;
}
// wr: tulis satu piksel. x,y = koordinat desain (titik asal di AX,AY, sumbu y ke atas).
// f = tingkat terang 0..1 yang diubah ke pola 1-bit oleh bit(). id = id bentuk untuk garis tinta.
function wr(x, y, f, id = 0) {
  const cx = AX + x, cy = AY - y;
  if (cx < 0 || cy < 0 || cx >= W || cy >= H) return;
  const j = (H - 1 - cy) * W + cx, i = j * 4, v = bit(f, cx, cy) ? 255 : 0;
  buf[i] = buf[i + 1] = buf[i + 2] = v; buf[i + 3] = 255; if (id) idb[j] = id;
}
// bayangan "cel": hanya dua pita (terang / gelap), cahaya dari atas-depan
// capPx: gambar kapsul (ruas garis dengan ujung membulat, radius r0 ke r1). Dipakai untuk paha,
// betis, lengan, dan batang. Shading cel: dua pita terang/gelap menurut arah cahaya dari atas-depan.
// k.flat = tanpa shading. k.grp = gabungkan dengan bentuk lain yang grp-nya sama.
function capPx(ax, ay, bx, by, r0, r1, base, k) {
  if (XF) { [ax, ay] = xfp(ax, ay); [bx, by] = xfp(bx, by) }
  const r = Math.max(r0, r1), id = newId(k);
  const x0 = Math.floor(Math.min(ax, bx) - r), x1 = Math.ceil(Math.max(ax, bx) + r);
  const y0 = Math.floor(Math.min(ay, by) - r), y1 = Math.ceil(Math.max(ay, by) + r);
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-6;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + .5, py = y + .5;
    const t = cl(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
    const cx = ax + dx * t, cy = ay + dy * t, rr = r0 + (r1 - r0) * t;
    const vx = (px - cx) / rr, vy = (py - cy) / rr, d2 = vx * vx + vy * vy;
    if (d2 > 1) continue;
    if (k.flat) { wr(x, y, base, id); continue }
    const sh = .42 * vx + .62 * vy + .66 * Math.sqrt(1 - d2);
    wr(x, y, sh > .3 ? base : base - .2, id);
  }
}
// cap: kapsul dalam unit desain (dikali K).
// line: garis tipis rata, tanpa id, untuk detail (jahitan, lipatan, tali).
// circ: lingkaran.
const cap = (ax, ay, bx, by, r0, r1, base, k = {}) => capPx(ax * K, ay * K, bx * K, by * K, r0 * K, r1 * K, base, k);
const line = (ax, ay, bx, by, f, th = 1) => { const r = Math.max(.5, th / 2) + .01; capPx(ax * K, ay * K, bx * K, by * K, r, r, f, { flat: true, noid: true }) };
const circ = (cx, cy, r, base, k = {}) => cap(cx, cy, cx, cy, r, r, base, k);

// inPoly: uji titik di dalam poligon (aturan even-odd).
function inPoly(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// poly: isi poligon P (titik desain) dengan tingkat terang base. Dipakai untuk jubah, ransel, sepatu, peti.
function poly(P, base, k = {}) {
  const pts = P.map(([x, y]) => xfp(x * K, y * K)), id = newId(k);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++)
    if (inPoly(pts, x + .5, y + .5)) wr(x, y, base, id);
}
// ell: elips berputar (k.rot), dipakai untuk mantel bahu.
function ell(cx, cy, rx, ry, base, k = {}) {
  cx *= K; cy *= K; rx *= K; ry *= K; [cx, cy] = xfp(cx, cy);
  const a = (k.rot || 0) + (XF ? XF.a : 0), ca = Math.cos(a), sa = Math.sin(a), R = Math.max(rx, ry) + 1, id = newId(k);
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
    const px = x + .5 - cx, py = y + .5 - cy, u = (px * ca + py * sa) / rx, v = (-px * sa + py * ca) / ry, d2 = u * u + v * v;
    if (d2 > 1) continue;
    if (k.flat) { wr(x, y, base, id); continue }
    const sh = .42 * u + .62 * v + .66 * Math.sqrt(1 - d2);
    wr(x, y, sh > .3 ? base : base - .2, id);
  }
}
// garis tinta: piksel bentuk yang lebih depan, yang bersebelahan dengan bentuk di belakangnya, dibuat hitam
function ink() {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const j = y * W + x, d = idb[j]; if (!d) continue;
    const l = x > 0 ? idb[j - 1] : 0, r = x < W - 1 ? idb[j + 1] : 0, u = y > 0 ? idb[j - W] : 0, b = y < H - 1 ? idb[j + W] : 0;
    if ((l && l < d) || (r && r < d) || (u && u < d) || (b && b < d)) buf[j * 4] = buf[j * 4 + 1] = buf[j * 4 + 2] = 0;
  }
}
// rr: titik persegi panjang membulat (ransel, tutup, kantong, gesper), diputar sebesar a.
function rr(cx, cy, w, h, r, a = 0) {
  const pts = [], hw = w / 2 - r, hh = h / 2 - r;
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]])
    for (let i = 0; i <= 3; i++) { const t = (a0 + i * 30) * Math.PI / 180, [x, y] = rot(sx * hw + Math.cos(t) * r, sy * hh + Math.sin(t) * r, a); pts.push([cx + x, cy + y]) }
  return pts;
}

// Sp: pegas-redaman 2D untuk gerak yang halus (ujung jubah, tiang lentera, tangan memegang peti).
// step(tx, ty, k, c, dt) mengejar target tx,ty dengan kekakuan k dan redaman c.
class Sp {
  constructor(x = 0, y = 0) { this.x = x; this.y = y; this.vx = 0; this.vy = 0 }
  step(tx, ty, k, c, dt) {
    dt = Math.min(dt, .033); const n = Math.ceil(dt / .008), h = dt / n;
    for (let i = 0; i < n; i++) { this.vx += ((tx - this.x) * k - this.vx * c) * h; this.vy += ((ty - this.y) * k - this.vy * c) * h; this.x += this.vx * h; this.y += this.vy * h }
  }
}
// ik: IK dua segmen (pinggul ke kaki, bahu ke tangan). l1 dan l2 panjang segmen.
// Mengembalikan k = posisi siku atau lutut, dan e = posisi ujung. pick menentukan sisi tekuk:
// 'fwd' = ke depan, 'up' = ke atas, 'down' = ke bawah.
function ik(hx, hy, ax, ay, l1, l2, pick) {
  let dx = ax - hx, dy = ay - hy, d = Math.hypot(dx, dy) || 1e-3;
  const dm = l1 + l2 - .5; if (d > dm) { dx *= dm / d; dy *= dm / d; d = dm }
  const lo = Math.abs(l1 - l2) + 1; if (d < lo) { dx *= lo / d; dy *= lo / d; d = lo }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), ux = dx / d, uy = dy / d;
  const k1 = [hx + ux * a - uy * h, hy + uy * a + ux * h], k2 = [hx + ux * a + uy * h, hy + uy * a - ux * h];
  const k = pick === 'fwd' ? (k1[0] > k2[0] ? k1 : k2) : pick === 'up' ? (k1[1] > k2[1] ? k1 : k2) : (k1[1] < k2[1] ? k1 : k2);
  return { k, e: [hx + dx, hy + dy] };
}
// reach: batasi jarak dari bahu (sx,sy) ke tangan (hx,hy) agar tidak lebih dari maxd.
function reach(sx, sy, hx, hy, maxd) { const d = Math.hypot(hx - sx, hy - sy); return d > maxd ? [sx + (hx - sx) * maxd / d, sy + (hy - sy) * maxd / d] : [hx, hy] }
// campuran dua pose kunci (null = pose normal)
const fmix = (A, B, w, nv, f) => lerp(A ? f(A) : nv, B ? f(B) : nv, w);
// bez: kurva Bezier kubik. Dipakai untuk melengkungkan tiang lentera.
const bez = (p0, p1, p2, p3, t) => { const u = 1 - t; return [0, 1].map(i => u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i]) };

// ---------- bagian tubuh ----------
const FOOT = [[-17, 0], [-17.5, 7], [-14.5, 18.5], [-5, 18.5], [-4.5, 13], [-3, 8.5], [1.5, 6], [3.5, 3], [3, 0]];
// boot: sepatu dengan ujung di toe dan kemiringan pitch (jinjit saat melangkah).
function boot(toe, pitch, tone) {
  const P = (x, y) => { const [rx, ry] = rot(x, y, -pitch); return [toe[0] + rx, toe[1] + ry] };
  poly(FOOT.map(([x, y]) => P(x, y)), tone);
  poly([P(-17, 0), P(3, 0), P(3.2, 2.4), P(-16.8, 3)], .05, { noid: 1 });          // sol
  poly([P(-17.6, 0), P(-13, 0), P(-13, 4), P(-17.6, 5)], .05, { noid: 1 });        // hak
  line(...P(-14.5, 15.5), ...P(-5, 15.5), .05, 1.2);                               // lipatan mata kaki
  line(...P(-4.4, 11), ...P(-1.5, 8), .05); line(...P(-4.2, 13.5), ...P(-0.5, 10.2), .05);   // tali sepatu
  line(...P(-12, 5.5), ...P(1, 5.5), .05);                                         // jahitan atas sol
}
// leg: satu tungkai = paha + betis (kapsul) + sepatu. far = kaki yang jauh: lebih gelap dan tanpa tambalan lutut.
function leg(hip, knee, ankle, toe, pitch, far) {
  const b = far ? .55 : .74, g = far ? 'legF' : 'legN';
  cap(hip[0], hip[1], knee[0], knee[1], 9, 7, b, { grp: g });
  cap(knee[0], knee[1], ankle[0], ankle[1], 6.8, 5, b, { grp: g });
  const dx = ankle[0] - knee[0], dy = ankle[1] - knee[1], d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
  if (!far) circ(knee[0] + 1, knee[1], 3.6, .95);                                  // tambalan lutut
  for (const t of far ? [.6, .78] : [.48, .62, .76]) { const cx = knee[0] + dx * t, cy = knee[1] + dy * t; line(cx - nx * 5.5, cy - ny * 5.5, cx + nx * 5.5, cy + ny * 5.5, .05) }  // balutan betis
  boot(toe, pitch, far ? .74 : .95);
}

// peti kayu kecil (unit desain): pusat, sudut, ukuran
// crateSprite: peti kayu di unit desain. sz = skala, tone = kecerahan, q = kualitas 0..1.
// Makin rendah q makin banyak retak, dan peti tampak lebih gelap (dibuat di index.html lewat tone).
function crateSprite(cx, cy, ang, sz = 1, tone = .74, q = 1) {
  const w = 19 * sz, h = 17 * sz, P = (u, v) => { const [x, y] = rot(u, v, ang); return [cx + x, cy + y] };
  poly(rr(cx, cy, w, h, 1.2, ang), tone, { gx: -.012, gy: .008 });
  for (const q of [-h / 6, h / 6]) line(...P(-w / 2 + 1, q), ...P(w / 2 - 1, q), .16);                 // sambungan papan
  line(...P(-w / 2 + 2, -h / 2 + 2), ...P(w / 2 - 2, h / 2 - 2), .2); line(...P(-w / 2 + 2, h / 2 - 2), ...P(w / 2 - 2, -h / 2 + 2), .24); // palang silang
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const q = P(u * (w / 2 - 2), v * (h / 2 - 2)); circ(q[0], q[1], .9, .06, { flat: 1 }) } // paku
  if (q < .9) { line(...P(-w / 2 + 3, 1), ...P(-1, -3), .03, 1.3); line(...P(-1, -3), ...P(w / 2 - 3, 3), .03, 1.3); line(...P(2, h / 2 - 2), ...P(4, -2), .03, 1.1); if (q < .5) line(...P(-4, h / 2 - 1), ...P(-6, -h / 2 + 2), .03, 1.3) }  // retak
  const c = [P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2)];
  for (let i = 0; i < 4; i++) line(...c[i], ...c[(i + 1) % 4], .08, 1.4);                              // bingkai gelap
}
// susunan tumpukan peti dengan ukuran berbeda: kolom diisi dari bawah
function layout(sizes) {
  const out = []; let col = 0, cur = 0;
  for (const sz of sizes) { const h = 17 * sz + .6; if (cur > 0 && cur + h > 96) { col++; cur = 0 } out.push({ u: -38 - col * 21 + ((out.length * 7 + col * 3) % 3 - 1) * .9, v: 6.5 + cur + h / 2, sz, col }); cur += h }
  return out;
}
// (tidak dipakai) posisi slot peti versi lama. Boleh dihapus.
const slotUV_old = n => { const col = n < 5 ? 0 : 1, row = n % 5; return [-38 - col * 20 + ((row * 7 + col * 3) % 3 - 1) * .9, 15 + row * 17.6] };

// Hero2D: pemilik tekstur, quad, dan state animasi karakter. Dibuat sekali di index.html.
export class Hero2D {
  constructor(camera, scene) {
    // tekstur dari buf. NearestFilter agar piksel tetap tajam. quad: bidang yang menghadap kamera.
    this.tex = new THREE.DataTexture(buf, W, H, THREE.RGBAFormat);
    this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter; this.tex.generateMipmaps = false;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex, alphaTest: .5, fog: false, side: THREE.DoubleSide, toneMapped: false }));
    this.quad.frustumCulled = false; camera.add(this.quad); if (!camera.parent) scene.add(camera);
    // pegas: hem/hemB = ujung jubah, cape = kibaran jubah, tip = ujung tudung, pole = ayunan tiang, hN/hF = tangan dekat/jauh.
    this.sp = { hem: new Sp(), hemB: new Sp(), cape: new Sp(), tip: new Sp(-6, 27), pole: new Sp(), hN: new Sp(8, 40), hF: new Sp(8, 40) };
    // lan: ayunan lentera (th = sudut, w = kecepatan, px = posisi terakhir, ax = percepatan). lantern: posisi lentera, dibaca index.html.
    this.lan = { th: 0, w: 0, px: null, vx: 0, ax: 0 }; this.lantern = { x: 10, y: 120 };
    // hx,hy: posisi pinggul yang sudah dihaluskan. phx,phy: posisi frame sebelumnya. vx,vy: kecepatan pinggul.
    this.hx = null; this.hy = null; this.phx = 0; this.phy = 0; this.vx = 0; this.vy = 0;
    // idle/relax: waktu diam (memicu aksi dan rileksnya tangan). restPitch: sudut sepatu saat diam.
    this.idle = 0; this.relax = 9; this.restPitch = 0; this.startPitch = 0;
    // act: aksi saat diam ('lantern' = meraih lentera, 'look' = menoleh). actT: waktu aksi. blinkT/nextBlink: kedip.
    this.act = null; this.actT = 0; this.nextAct = 2.4; this.blinkT = 0; this.nextBlink = 2;
    // legStair: anak tangga tempat tiap kaki berpijak. sw = kaki yang sedang melangkah (0/1). ss/se = anak tangga awal/akhir langkah.
    // dir = arah (+1 naik, -1 turun). restLeg = kaki penopang saat diam.
    this.legStair = [0, -1]; this.stepId = -1; this.done = true; this.sw = 0; this.ss = -1; this.se = 0; this.ssw = -1; this.dir = 1; this.restLeg = 1;
  }

  // update(dt, t, c): menghitung dan menggambar satu frame.
  //   dt = detik sejak frame sebelumnya. t = waktu total (detik).
  //   c  = input dari index.html:
  //     idx, from, prog : indeks anak tangga, asal, dan progres langkah 0..1
  //     stepId          : id langkah (berubah saat langkah baru dimulai)
  //     sizes, quals    : ukuran dan kualitas tiap peti di punggung
  //     weight          : bobot total (membungkukkan badan, memperbesar goyangan)
  //     tilt            : kemiringan beban (negatif = kiri, positif = kanan)
  //     fall            : null, atau {mode (+ depan, - belakang), ph (fase), k (0..1), roll}
  //     dizzy, pain     : pusing (bintang berputar, mata silang) dan sakit
  //     pick            : {p 0..1, crate, cx, cy, sz, q} saat mengambil atau menaruh peti
  //     rootX, rootY    : posisi akar karakter di layar (untuk tiang lentera)
  //     stair(k)        : fungsi yang memberi posisi anak tangga k relatif terhadap karakter
  //     hit             : efek tumbukan (0..1)
  //     slip            : terpeleset. Selalu false di index.html, jadi cabang ini tidak pernah aktif
  update(dt, t, c) {
    const S = this, st = k => { const p = c.stair(k); return { x: p.x / K, y: p.y / K } };
    // moving: karakter sedang melangkah (prog belum 1).
    const { idx, from, prog } = c, moving = prog < 1;
    if (prog >= 1 && !S.done) { S.legStair[S.sw] = S.se; S.done = true; S.relax = 0 }
    if (c.stepId !== S.stepId) {   // langkah baru dimulai
      S.stepId = c.stepId;
      if (!S.done) S.legStair[S.sw] = S.se;
      const dir = Math.sign(idx - from) || 1, ssn = dir > 0 ? from : idx, se = dir > 0 ? idx : idx + dir;
      let sw = S.legStair[0] !== ssn ? 0 : 1;
      if (S.legStair[0] !== ssn && S.legStair[1] !== ssn) { sw = Math.abs(S.legStair[0] - ssn) > Math.abs(S.legStair[1] - ssn) ? 0 : 1; S.legStair[1 - sw] = ssn }
      Object.assign(S, { sw, ss: ssn, se, ssw: S.legStair[sw], dir, done: false, startPitch: S.restPitch, restLeg: 1 - sw });
    }
    // saat bergerak, aksi diam dibatalkan. saat diam, relax naik dan tangan kembali ke tali ransel.
    if (moving) { S.idle = 0; S.act = null; S.nextAct = 2.4 } else { S.idle += dt; S.relax += dt }
    S.restPitch = moving ? S.restPitch : .65 * Math.max(0, 1 - S.relax / .35);
    // qs, sizes: data peti. load: jumlah peti. tr: kemiringan visual. wob: besar goyangan. cr: kekuatan gerak mengangkat peti (0..1).
    const qs = c.quals || [], sizes = c.sizes || [], load = sizes.length, tr = (c.tilt || 0) * .45, pk = c.pick || null;
    const F = c.fall || null, dz = c.dizzy || 0, wob = Math.min(1.3, Math.abs(tr) / .45), wt = c.weight || load;
    let cr = 0; if (pk) { const p = pk.p; cr = p < .2 ? sm(p / .2) : p < .4 ? 1 : p < .65 ? lerp(1, .35, sm((p - .4) / .25)) : lerp(.35, 0, sm((p - .65) / .2)) }
    const slip = c.slip && S.dir > 0 ? Math.sin(Math.PI * cl((prog - .3) / .55, 0, 1)) : 0, hit = c.hit || 0;

    // aksi saat diam: setelah 2-3 detik diam, kadang meraih lentera atau menoleh. env = kekuatan aksi 0..1 (naik lalu turun).
    let env = 0;
    if (!moving) {
      if (!S.act) { S.nextAct -= dt; if (S.nextAct <= 0) { S.act = Math.random() < .55 ? 'lantern' : 'look'; S.actT = 0 } }
      else { S.actT += dt; const dur = S.act === 'lantern' ? 3 : 2.4; env = sm(S.actT / .55) * (1 - sm((S.actT - (dur - .55)) / .55)); if (S.actT > dur) { S.act = null; S.nextAct = 3.2 + Math.random() * 3 } }
    }
    S.nextBlink -= dt; if (S.nextBlink < 0) { S.blinkT = .13; S.nextBlink = 2 + Math.random() * 3.5 } S.blinkT -= dt;

    // ---- kaki ----
    // Saat melangkah, kaki yang bergerak (sw) berpindah dari ssw ke se dengan lengkung xs/ys.
    // Kaki penopang tetap di anak tangga ss. Saat diam, kedua kaki berpijak di legStair.
    const legs = [null, null];
    if (!S.done) {
      const a0 = st(S.ssw), a1 = st(S.se), sup = st(S.ss), s = ss(.04, .86, prog);
      let xs, ys; if (S.dir > 0) { ys = sm(s * 1.7); xs = ss(.12, 1, s) } else { xs = sm(s * 1.5); ys = ss(.4, 1, s) }
      const toe = [lerp(a0.x, a1.x, xs) + 14 - 20 * slip, lerp(a0.y, a1.y, ys) + (S.dir > 0 ? 7 : 5) * Math.sin(Math.PI * s) - 9 * slip];
      const pitch = S.startPitch * (1 - sm(s * 1.5)) - .16 * Math.sin(Math.PI * s) * (1 - slip) + .3 * slip;
      legs[S.sw] = { toe, pitch };
      legs[1 - S.sw] = { toe: [sup.x + 14, sup.y], pitch: .65 * ss(.45, .95, prog) };
    } else {
      for (let i = 0; i < 2; i++) { const p = st(S.legStair[i]); legs[i] = { toe: [p.x + 14, p.y], pitch: i === S.restLeg ? S.restPitch : 0 } }
    }
    // ---- pose jatuh (keyframe badan utuh, bukan memutar gambar) ----
    // ke depan: tersandung -> tersungkur tengkurap -> bertumpu tangan -> berlutut -> berdiri
    // ke belakang: terpeleset -> terduduk -> meringkuk berguling -> telentang -> duduk -> berlutut -> berdiri
    let FA = null, FB = null, FW = 0, fw = 0, roll = 0;
    if (F) {
      S.done = true; S.stepId = c.stepId; S.legStair = [idx, idx - 1]; S.relax = 9;
      for (let i = 0; i < 2; i++) { const p = st(S.legStair[i]); legs[i] = { toe: [p.x + 14, p.y], pitch: 0 } }
      const s0 = st(idx), s1 = st(idx + 1), m = Math.abs(s1.x - s0.x) > 1 ? cl((s1.y - s0.y) / (s1.x - s0.x), -.8, .8) : 0, al = Math.atan(m);
      const G = x => s0.y + m * (x - s0.x) + 3;   // garis lantai (mengikuti kemiringan tangga)
      const key = (hx, hy, lean, t0, p0, t1, p1, n, f) => ({ h: [hx, hy], lean, t: [t0, t1], p: [p0, p1], n, f });
      // KP: pose kunci jatuh. Setiap pose punya h (pinggul), lean (kemiringan badan),
      // t (tumit kiri dan kanan), p (sudut sepatu), n dan f (tangan dekat dan jauh). G(x) = tinggi lantai di x.
      const KP = {
        stumble: key(24, G(24) + 47, .85, [36, G(36) + 9], -.25, [-10, G(-10)], 1, [64, G(64) + 34], [58, G(58) + 28]),
        prone: key(6, G(6) + 11, 1.5 - al, [-58, G(-58) + 2], 1.8, [-52, G(-52) + 1], 1.7, [74, G(74) + 4], [66, G(66) + 3]),
        push: key(4, G(4) + 27, 1.05 - al * .6, [-46, G(-46) + 2], 1.7, [-40, G(-40) + 1], 1.6, [46, G(46) + 2], [40, G(40) + 2]),
        kneel: key(6, G(6) + 34, .35, [26, G(26)], 0, [-26, G(-26) + 2], 1.5, [30, G(30) + 40], [24, G(24) + 36]),
        slip: key(0, G(0) + 50, -.45, [42, G(42) + 30], -.8, [-2, G(-2)], .3, [26, G(0) + 118], [-18, G(0) + 112]),
        sit: key(-10, G(-10) + 13, -.55, [52, G(52) + 17], -1.2, [46, G(46) + 19], -1, [-28, G(-28) + 3], [-34, G(-34) + 2]),
        tuck: key(0, G(0) + 28, .25, [18, G(0) + 34], -.5, [14, G(0) + 31], -.5, [36, G(0) + 44], [32, G(0) + 40]),
        back: key(2, G(2) + 17, -1.5 - al, [70, G(70) + 17], -1.35, [64, G(64) + 15], -1.3, [-48, G(-48) + 3], [-40, G(-40) + 4]),
      };
      const kk = cl(F.k || 0, 0, 1), N = null;
      // seq: urutan pose tiap fase (ph). Fase 0 = jatuh, 1 = terbaring, 2 = diam, 3 = bangun.
      // mode > 0 = jatuh ke depan (tersandung, tersungkur, bertumpu tangan, berlutut).
      // mode < 0 = jatuh ke belakang (terduduk, meringkuk, berguling, telentang, lalu bangun).
      const seq = F.mode > 0
        ? [[[0, N], [.38, KP.stumble], [1, KP.prone, 'g']], [[0, KP.prone]], [[0, KP.prone]], [[0, KP.prone], [.3, KP.push], [.62, KP.kneel], [1, N]]][F.ph]
        : [[[0, N], [.4, KP.slip], [1, KP.sit, 'g']], [[0, KP.sit], [.18, KP.tuck], [.82, KP.tuck], [1, KP.back]], [[0, KP.back]], [[0, KP.back], [.32, KP.sit], [.66, KP.kneel], [1, N]]][F.ph];
      let i = 0; while (i < seq.length - 1 && kk > seq[i + 1][0]) i++;
      const A = seq[i], B = seq[Math.min(i + 1, seq.length - 1)], u = B === A ? 0 : cl((kk - A[0]) / (B[0] - A[0]), 0, 1);
      FA = A[1]; FB = B[1]; FW = B[2] === 'g' ? u * u : sm(u);
      fw = 1 - ((FA ? 0 : 1 - FW) + (FB ? 0 : FW));
      roll = F.roll || 0;
      for (let i = 0; i < 2; i++) { const l = legs[i]; l.toe = [fmix(FA, FB, FW, l.toe[0], k => k.t[i][0]), fmix(FA, FB, FW, l.toe[1], k => k.t[i][1])]; l.pitch = fmix(FA, FB, FW, l.pitch, k => k.p[i]) }
    }
    // a = posisi pergelangan, dihitung dari ujung jari (toe) dan kemiringan sepatu.
    for (const l of legs) { const [ox, oy] = rot(-9.5, 11, -l.pitch); l.a = [l.toe[0] + ox, l.toe[1] + oy] }

    // L1, L2: panjang paha dan betis. Lr: jangkauan maksimal kaki.
    // hxT, hyT: target pinggul. Pinggul naik turun mengikuti langkah dan beban.
    // capY: batas agar pinggul tidak melampaui jangkauan kaki.
    const L1 = 36, L2 = 36, Lr = .97 * (L1 + L2);
    let hxT = (legs[0].a[0] + legs[1].a[0]) / 2 + 10 + 4 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) + 7 * cr + Math.sin(t * 7) * 1.5 * wob * (load ? 1 : 0) + Math.sin(t * 3.2) * 4 * dz;
    let capY = 1e9; for (const l of legs) capY = Math.min(capY, l.a[1] + Math.sqrt(Math.max(1, Lr * Lr - (hxT - l.a[0]) ** 2)));
    const want = Math.max(legs[0].a[1], legs[1].a[1]) + 64;
    let hyT = Math.min(want, capY) - 13 * slip - 8 * hit - 27 * cr - 5 * wob * (load ? 1 : 0) - 7 * dz * (.5 + .5 * Math.sin(t * 3.2)) + Math.sin(t * 2.1) * .6;
    if (F) { hxT = fmix(FA, FB, FW, hxT, k => k.h[0]); hyT = fmix(FA, FB, FW, hyT, k => k.h[1]) }
    if (S.hx === null) { S.hx = hxT; S.hy = hyT; S.phx = hxT; S.phy = hyT }
    // pinggul mengejar target dengan pegas (cepat tetapi halus).
    const k = 1 - Math.exp(-dt * 38); S.hx += (hxT - S.hx) * k; S.hy += (hyT - S.hy) * k;
    S.vx = lerp(S.vx, (S.hx - S.phx) / Math.max(dt, 1e-3), .3); S.vy = lerp(S.vy, (S.hy - S.phy) / Math.max(dt, 1e-3), .3); S.phx = S.hx; S.phy = S.hy;
    const hip = [Math.round(S.hx), Math.round(S.hy)];

    // ---- badan ----
    // lean = kemiringan tubuh (positif = condong ke depan). T(u,v) = titik di tubuh: u ke depan, v ke atas dari pinggul.
    // sh = bahu, neck = leher, hc = pusat kepala dan tudung. pa = sudut ransel.
    const headUp = (S.act === 'look' ? .55 * env : 0) + (S.act === 'lantern' ? .5 * env : 0);
    let lean = (S.dir > 0 ? .17 : .06) + .1 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) - .42 * slip - .4 * hit - (S.act === 'look' ? .12 * env : 0) + Math.sin(t * 1.1) * .01 + .008 * wt - tr * .6 + .5 * cr + Math.sin(t * 3.2) * .08 * dz;
    if (F) lean = fmix(FA, FB, FW, lean, k => k.lean) + (FB === null || FA === null ? 0 : Math.sin(t * 23) * .03 * (F.ph === 0 ? 1 : 0));
    for (const l of legs) { const r = ik(hip[0], hip[1], l.a[0], l.a[1], L1, L2, F && !(lean > 0 || l.a[1] < hip[1] - 30) ? 'up' : 'fwd'); l.k = r.k; l.e = r.e }
    const ax = Math.sin(lean), ay = Math.cos(lean), fx = Math.cos(lean), fy = -Math.sin(lean);
    const T = (u, v) => [hip[0] + ax * v + fx * u, hip[1] + ay * v + fy * u];
    const breath = Math.round(Math.sin(t * 2.1) * .9);
    const sh = T(0, 42); sh[1] += breath;
    const neck = T(2, 44); neck[1] += breath;
    const hc = [neck[0] + rot(3, 13, headUp * .6)[0] - tr * 6 + Math.sin(t * 3.2 + 1) * 3 * dz, neck[1] + rot(3, 13, headUp * .6)[1]].map(Math.round);
    const TP = (u, v) => { const [x, y] = T(u, v), [rx, ry] = rot(x - hip[0], y - hip[1], -tr); return [hip[0] + rx, hip[1] + ry] }, pa = -lean - tr;
    const phi = headUp * .6, HP = (u, v) => { const [x, y] = rot(u, v, phi); return [hc[0] + x, hc[1] + y] };

    // ---- tiang lentera dari belakang ransel ----
    // Tiang dari ransel melengkung ke atas kepala. Ujungnya (poleE) menahan lentera.
    // Lentera berayun seperti bandul (ln.th), digerakkan oleh percepatan tangan (ln.ax).
    // Label beban dan gelembung ucapan di index.html TIDAK memakai posisi ini.
    S.sp.pole.step(cl(-S.vx * .035, -9, 9), cl(-S.vy * .02, -6, 6), 130, 9, dt);
    const poleE = TP(10, 104); poleE[0] += S.sp.pole.x; poleE[1] += S.sp.pole.y;
    const P0 = TP(-23, 22), P1 = TP(-40, 62), P2 = [TP(-30, 106)[0] + S.sp.pole.x * .5, TP(-30, 106)[1] + S.sp.pole.y * .5];
    const pv = [poleE[0] + 3, poleE[1] - 2], Ll = 15, ln = S.lan;
    const pva = [pv[0] + c.rootX / K, pv[1] - c.rootY / K];
    if (ln.px) { const vx = (pva[0] - ln.px[0]) / Math.max(dt, 1e-3), a_ = cl((vx - ln.vx) / Math.max(dt, 1e-3), -4000, 4000); ln.ax = lerp(ln.ax, a_, .5); ln.vx = vx }
    ln.px = pva;
    { const n = Math.ceil(Math.min(dt, .033) / .006), h = Math.min(dt, .033) / n;
      for (let i = 0; i < n; i++) { ln.w += (-(900 / Ll) * Math.sin(ln.th) - 1.4 * ln.w - (ln.ax / Ll) * Math.cos(ln.th)) * h; ln.th = cl(ln.th + ln.w * h, -1.2, 1.2) } }
    if (hit > .05) ln.w += hit * 6 * dt * 10;
    const lc = [pv[0] + Math.sin(ln.th) * (Ll + 7), pv[1] - Math.cos(ln.th) * (Ll + 7)];
    S.lantern.x = lc[0] * K; S.lantern.y = lc[1] * K; LAMP.x = lc[0] * K; LAMP.y = lc[1] * K; LAMP.on = 1 + Math.sin(t * 17) * .04;

    // ---- lengan ----
    // tN, tF = target tangan dekat dan jauh. Sumbernya: ayunan langkah, posisi diam (tali ransel),
    // memegang tali beban saat membawa peti, meraih lentera, atau lengan terentang saat oleng (wob).
    // Saat mengangkat peti: cpos = posisi peti. p 0-.4 = ambil dari tanah, .4-.65 = ke dada,
    // .65-.88 = ke punggung, .88-1 = masuk ke slot.
    const sn = [sh[0] + 2, sh[1] - 3], sf = [sh[0] - 3, sh[1] - 2];
    const ph = moving ? Math.sin(Math.PI * prog) : 0, sg = S.sw === 0 ? 1 : -1;
    let tN = [sn[0] + 7 + 12 * ph * sg * S.dir, sn[1] - 37 + 5 * Math.abs(ph)], tF = [sf[0] + 7 - 12 * ph * sg * S.dir, sf[1] - 37 + 5 * Math.abs(ph)];
    if (!moving) { tN = [sn[0] + 9, sn[1] - 31]; tF = [sf[0] + 10, sf[1] - 33] }          // tangan di tali ransel
    if (S.act === 'lantern') { tN = [lerp(tN[0], lc[0] - 10, env), lerp(tN[1], lc[1] - 12, env)] }  // meraih tiang/lentera
    if (load > 0) { const w = Math.abs(tr) / .45; tN = [sn[0] + 7 + 5 * w * Math.sign(tr), sn[1] - 24 + 16 * w + Math.sin(t * 17) * 1.5 * w]; tF = [sf[0] + 9 + 5 * w * Math.sign(tr), sf[1] - 26 + 18 * w - Math.sin(t * 17) * 1.5 * w] } // pegang tali beban
    if (load > 0 && wob > .3) { const f = Math.sin(t * 13) * 3 * wob; tN[1] += 8 * (wob - .3) + f; tF[1] += 12 * (wob - .3) - f; tN[0] += 6 * wob * Math.sign(-tr); tF[0] += 9 * wob * Math.sign(-tr) }   // lengan terentang menyeimbangkan
    if (F) {   // lengan mengikuti pose jatuh (menahan tubuh / terlempar / memeluk lutut)
      tN = [fmix(FA, FB, FW, tN[0], k => k.n[0]), fmix(FA, FB, FW, tN[1], k => k.n[1])]; tF = [fmix(FA, FB, FW, tF[0], k => k.f[0]), fmix(FA, FB, FW, tF[1], k => k.f[1])];
      if (FB && FB.n[1] > hip[1] + 60) { tN[0] += Math.sin(t * 21) * 5; tF[0] -= Math.sin(t * 19) * 5 }   // meronta saat terpeleset
    }
    tN[0] -= 8 * hit; tN[1] += 24 * hit; tF[0] -= 10 * hit; tF[1] += 20 * hit;
    let cpos = null, cang = 0;
    if (pk && pk.crate) {
      const p = pk.p, g = [pk.cx / K + 4, pk.cy / K + 9], chest = [hip[0] + 19, hip[1] + 31], over = TP(-10, 76), slot = TP(...(q => [q.u, q.v])(layout([...sizes, pk.sz || 1])[load]));
      if (p < .4) { cpos = [g[0], g[1] + 1.2 * Math.sin(p * 30) * (p > .2 ? 1 : 0)]; cang = 0 }
      else if (p < .65) { const q = sm((p - .4) / .25); cpos = [lerp(g[0], chest[0], q), lerp(g[1], chest[1], q) + 6 * Math.sin(Math.PI * q)]; cang = lerp(0, -.1, q) }
      else if (p < .88) { const q = sm((p - .65) / .23); cpos = [lerp(chest[0], over[0], q), lerp(chest[1], over[1], q) + 10 * Math.sin(Math.PI * q)]; cang = lerp(-.1, pa, q) }
      else { const q = sm((p - .88) / .12); cpos = [lerp(over[0], slot[0], q), lerp(over[1], slot[1], q)]; cang = pa }
      const wgt = p < .2 ? sm(p / .2) : p < .8 ? 1 : 1 - sm((p - .8) / .18);
      tN = [lerp(tN[0], cpos[0] + 5, wgt), lerp(tN[1], cpos[1] + 3, wgt)]; tF = [lerp(tF[0], cpos[0] - 5, wgt), lerp(tF[1], cpos[1] - 1, wgt)];
    } else if (pk) {   // menurunkan beban di pos: tangan ke bawah-depan
      const wgt = Math.sin(Math.PI * cl(pk.p, 0, 1)); tN = [lerp(tN[0], hip[0] + 30, wgt), lerp(tN[1], hip[1] - 4, wgt)]; tF = [lerp(tF[0], hip[0] + 24, wgt), lerp(tF[1], hip[1] - 8, wgt)];
    }
    S.sp.hN.step(tN[0], tN[1], 240, 28, dt); S.sp.hF.step(tF[0], tF[1], 240, 28, dt);
    const hN = reach(sn[0], sn[1], S.sp.hN.x, S.sp.hN.y, 50), hF = reach(sf[0], sf[1], S.sp.hF.x, S.sp.hF.y, 50);

    // ---- jubah (pegas) ----
    // hem/hemB = ujung jubah depan dan belakang (mengikuti lutut saat melangkah). cape = kibaran. tip = ujung tudung.
    const kn = legs[0].k[0] > legs[1].k[0] ? legs[0].k : legs[1].k;
    S.sp.hem.step(Math.max(0, kn[0] - (hip[0] + 12)) * .5 * (1 - fw), Math.max(0, kn[1] - (hip[1] - 28)) * .3 * (1 - fw), 220, 18, dt);
    S.sp.hemB.step(-Math.max(0, kn[0] - (hip[0] + 12)) * .25 * (1 - fw) - S.vx * .02, Math.sin(t * 1.7) * .8, 160, 14, dt);
    S.sp.cape.step(cl(-S.vx * .05, -10, 4) - 3 * hit, cl(S.vy * .03, -5, 5) + Math.sin(t * 1.3), 90, 7, dt);
    S.sp.tip.step(-6 - 4 * Math.sin(Math.PI * prog) * (moving ? 1 : 0) - headUp * 8, 27 - (moving ? 2 : 0) - headUp * 6, 150, 11, dt);

    // =============== GAMBAR (1-bit) ===============
    // Urutan gambar (belakang ke depan): jubah belakang, kaki (yang jauh dulu), peti di punggung (kolom jauh dulu),
    // ransel, tiang lentera, jubah depan, peti yang sedang diangkat, lengan, bahu, tudung dan mata, lentera,
    // bintang pusing. Setelah itu ink() menambahkan garis tinta, dan garis tepi ditambahkan di akhir.
    buf.fill(0); idb.fill(0); cid = 0; gmap.clear();
    // XF: putaran seluruh tubuh saat berguling ke belakang, dengan pivot di pinggul. Null jika tidak berguling.
    XF = Math.abs(roll) > .01 ? { a: -roll, c: Math.cos(-roll), s: Math.sin(-roll), px: (hip[0] + 12) * K, py: (hip[1] + 18) * K } : null;
    const hemY = hip[1] - 31, cp = S.sp.cape;
    const kav = [(legs[0].k[0] + legs[1].k[0]) / 2 - hip[0], (legs[0].k[1] + legs[1].k[1]) / 2 - hip[1]], kd = Math.hypot(...kav) || 1, td = [kav[0] / kd, kav[1] / kd], tp_ = [-td[1], td[0]];
    const Hm = (u, v, ox = 0, oy = 0) => [lerp(hip[0] + u, hip[0] - v * td[0] + u * tp_[0], fw) + ox, lerp(hip[1] + v, hip[1] - v * td[1] + u * tp_[1], fw) + oy];   // ujung jubah: menggantung saat berdiri, mengikuti arah paha saat jatuh
    // jubah belakang (menjuntai): arsir gelap
    poly([T(-10, 42), T(-17, 27), T(-18, 8), Hm(-26, -45, cp.x, cp.y), Hm(-22, -41, cp.x * .95, cp.y), Hm(-18, -51, cp.x * .9, cp.y), Hm(-12, -44, cp.x * .7, cp.y * .7), Hm(-8, -42, cp.x * .5, cp.y * .6), Hm(-1, -33), T(-1, 14), T(-2, 40)], .38);
    line(...T(-9, 32), ...Hm(-21, -44, cp.x, cp.y), .05); line(...T(-8, 18), ...Hm(-12, -46, cp.x * .7, cp.y * .8), .05);
    // kaki digambar: kaki yang jauh (i=1) dulu, lalu kaki yang dekat (i=0).
    for (const i of [1, 0]) { const l = legs[i], far = i === 1; leg(far ? [hip[0] - 2, hip[1] + 1] : hip, l.k.map(Math.round), l.e.map(Math.round), l.toe.map(Math.round), l.pitch, far) }

    // tumpukan peti di punggung (kolom jauh dulu)
    { const n = load;
      const L = layout(sizes), mc = L.reduce((m, o) => Math.max(m, o.col), 0);
      for (let col = mc; col >= 0; col--) for (let i = 0; i < n; i++) { const o = L[i]; if (o.col !== col) continue; const q = TP(o.u, o.v + Math.sin(t * 1.5 + i) * .2); crateSprite(q[0], q[1], pa + (((i * 37) % 7) - 3) * .012, o.sz, Math.max(.4, .95 - col * .14 - .3 * (1 - (qs[i] ?? 1))), qs[i] ?? 1) }
      if (n > 0) { const top = Math.min(100, L.reduce((m, o) => Math.max(m, o.v + 9 * o.sz), 0)); line(...TP(-6, 44), ...TP(-37, top), .95, 1.6); line(...TP(-5, 24), ...TP(-37, 22), .95, 1.6) } }   // tali pengikat (putih)
    // ransel: kanvas gelap, tutup & kantong terang, tali putih
    { const pk = TP(-17, 28);
      poly(rr(...TP(-27, 20), 9, 15, 3.5, pa), .55);                                  // kantong samping
      poly(rr(pk[0], pk[1], 27, 37, 8, pa), .38);                                      // badan ransel
      line(...TP(-9, 12), ...TP(-9, 42), .95, 2.2); line(...TP(-25, 12), ...TP(-25, 42), .95, 2.2);   // tali vertikal
      poly(rr(...TP(-17, 43), 29, 11, 4, pa), .74);                                    // tutup atas
      line(...TP(-30, 39), ...TP(-4, 39), .05, 1.2);
      for (const u of [-9, -25]) { const q = TP(u, 36); poly(rr(q[0], q[1], 4.5, 4.5, .8, pa), .95); circ(q[0], q[1], .9, .05, { flat: 1, noid: 1 }) }   // gesper
      poly(rr(...TP(-17, 17), 17, 12, 3, pa), .74);                                    // kantong bawah
      line(...TP(-23, 19), ...TP(-11, 19), .05); circ(...TP(-17, 20.5), 1.3, .05, { flat: 1, noid: 1 });
      const rc = TP(-16, 53);  // matras gulung: putih dengan spiral
      circ(rc[0], rc[1], 9.5, .95, { flat: 1 });
      let px = rc[0], py = rc[1]; for (let a = 0; a < 13; a += .35) { const r = 1 + a * .55, nx = rc[0] + Math.cos(a + lean) * r, ny = rc[1] + Math.sin(a + lean) * r; line(px, py, nx, ny, .05); px = nx; py = ny }
      for (const s of [-1, 1]) line(...TP(-16 + s * 6, 44), ...TP(-16 + s * 6, 62), .05, 1.6);   // tali matras
      const cu = TP(-29, 6); cap(cu[0], cu[1], cu[0], cu[1] - 6, 3.6, 3.2, .74); line(cu[0] - 3, cu[1] + 1, cu[0] + 3, cu[1] + 1, .05);   // cangkir
    }
    // tiang lentera (melengkung ke atas kepala): kayu putih bergaris tinta
    { let prev = P0; for (let i = 1; i <= 14; i++) { const q = bez(P0, P1, P2, poleE, i / 14); cap(prev[0], prev[1], q[0], q[1], 2, 2, .95, { grp: 'pole', flat: 1 }); prev = q }
      for (let i = 0; i < 3; i++) { const q = bez(P0, P1, P2, poleE, .08 + i * .04); circ(q[0], q[1], 2.6, .05, { flat: 1, noid: 1 }) }   // ikatan ke ransel
      for (const f of [.45, .7]) { const q = bez(P0, P1, P2, poleE, f); circ(q[0], q[1], 1, .05, { flat: 1, noid: 1 }) }   // mata kayu
      circ(poleE[0], poleE[1], 2.8, .95, { flat: 1 }); line(poleE[0] - 2, poleE[1] - 2, pv[0], pv[1], .05, 1.2);
    }
    // jubah depan: putih, sisi belakang diarsir, ujung bawah compang-camping
    // jubah depan: putih. Sisi belakang diarsir. Ujung bawah dibuat compang-camping.
    const hemB = Hm(-19, -31, S.sp.hemB.x, S.sp.hemB.y), hemF = Hm(16, -32, S.sp.hem.x, S.sp.hem.y);
    const hemP = [.16, .3, .44, .58, .72, .86].map((f, i) => [lerp(hemB[0], hemF[0], f), lerp(hemB[1], hemF[1], f) - 4 * Math.sin(Math.PI * f) + (i % 2 ? 3.5 : 0)]);
    poly([T(-12, 41), T(-14, 26), T(-11, 9), hemB, ...hemP, hemF, T(12, 9), T(13, 26), T(9, 41), T(2, 44)], .95, { grp: 'robe' });
    poly([T(-12, 41), T(-14, 26), T(-11, 9), hemB, hemP[0], hemP[1], T(-5, 12), T(-7, 26), T(-6, 40)], .72, { grp: 'robe' });
    line(...T(-4, 9), ...hemP[1], .05); line(...T(3, 9), ...hemP[3], .05); line(...T(8, 10), ...hemP[5], .05);   // lipatan rok jubah
    line(...T(6, 38), ...T(8, 24), .05); line(...T(1, 42), ...T(3, 13), .05);
    poly([T(-12, 10), T(13, 10), T(13, 5), T(-12, 5)], .05);                                      // sabuk
    poly(rr(...T(8, 7.5), 6, 6.5, 1, -lean), .95); poly(rr(...T(8, 7.5), 3, 3.5, .5, -lean), .05, { noid: 1 });   // gesper sabuk
    poly(rr(...T(-3, 0), 8, 9, 2, -lean), .55); line(...T(-7, 2.5), ...T(1, 2.5), .05); circ(...T(-3, 2.5), 1, .95, { flat: 1, noid: 1 });   // kantong di sabuk
    line(...T(3, 40), ...T(-12, 14), .05, 2);                                                     // tali ransel di dada

    if (cpos) crateSprite(cpos[0], cpos[1], cang, pk.sz || 1, .95 - .3 * (1 - (pk.q ?? 1)), pk.q ?? 1);   // peti yang sedang diangkat
    // lengan berjubah: lengan jauh diarsir, lengan dekat putih; manset & tangan bergaris tinta
    for (const [s0, h0, b, hb, g] of [[sf, hF, .52, .74, 'armF'], [sn, hN, .74, .95, 'armN']]) {
      const r = ik(s0[0], s0[1], h0[0], h0[1], 27, 26, 'down');
      cap(s0[0], s0[1], r.k[0], r.k[1], 7, 6, b, { grp: g }); cap(r.k[0], r.k[1], h0[0], h0[1], 6.5, 5, b, { grp: g });
      const ux = h0[0] - r.k[0], uy = h0[1] - r.k[1], ud = Math.hypot(ux, uy) || 1, mx = h0[0] - ux / ud * 5, my = h0[1] - uy / ud * 5, nx = -uy / ud, ny = ux / ud;
      line(mx - nx * 5.5, my - ny * 5.5, mx + nx * 5.5, my + ny * 5.5, .05, 1.4);                 // manset
      line(r.k[0] - 3, r.k[1] + 4, r.k[0] + 3, r.k[1] - 4, .05);                                 // lipatan siku
      circ(h0[0], h0[1], 4, hb, { flat: 1 });                                                     // tangan
      line(h0[0] + ux / ud * 1.5 - nx * 2, h0[1] + uy / ud * 1.5 - ny * 2, h0[0] + ux / ud * 3 + nx * 1, h0[1] + uy / ud * 3 + ny * 1, .05);   // jari
    }
    // mantel bahu
    ell(sh[0] + 2, sh[1] + 3, 14, 7, .95, { rot: -lean * .6 });
    line(sh[0] - 8, sh[1] + 2, sh[0] + 4, sh[1] - 3, .05); line(sh[0] - 3, sh[1] + 5, sh[0] + 8, sh[1] + 1, .05);
    // tudung: kain putih, sisi belakang diarsir, bukaan hitam, hanya mata putih
    { const tp = [hc[0] + S.sp.tip.x, hc[1] + S.sp.tip.y].map(Math.round);
      poly([HP(-14, -13), HP(-16, 2), HP(-12, 13), tp, HP(3, 18), HP(11, 11), HP(14, 0), HP(13, -9), HP(7, -15), HP(-3, -16)], .95, { grp: 'hood' });
      poly([HP(-14, -13), HP(-16, 2), HP(-12, 13), tp, HP(-2, 17), HP(-6, 8), HP(-8, -4), HP(-6, -14)], .72, { grp: 'hood' });
      line(...HP(-9, 12), tp[0], tp[1] - 1, .05); line(...HP(-14, -2), ...HP(-8, 10), .05); line(...HP(-11, -10), ...HP(-6, 5), .05);
      line(...HP(-3, -15), ...HP(5, -13), .05);                                                  // lipatan di bawah dagu
      poly([HP(1, -12), HP(-1, -3), HP(.5, 7), HP(5, 13), HP(11, 12), HP(15, 4), HP(15, -8), HP(11, -13)], 0);   // bukaan tudung
      const e = xfp(HP(8.5, 2.5)[0] * K, HP(8.5, 2.5)[1] * K), ex = Math.round(e[0]), ey = Math.round(e[1]), look = S.act ? Math.round(env * 1) : 0;
      if (fw > .3 || dz > .25 || c.pain) { for (const o of [-5, 3]) for (const [dx, dy] of [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]]) wr(ex + o + dx - 1, ey + dy - 1, 1) }   // mata silang: kesakitan / pusing
      else if (S.blinkT <= 0) { for (const o of [-5, 3]) for (let dy = -1; dy <= 1; dy++) { wr(ex + o, ey + look + dy, 1); wr(ex + o + 1, ey + look + dy, 1) } }
      else for (const o of [-5, 3]) { wr(ex + o, ey, 1); wr(ex + o + 1, ey, 1) }
    }
    // lentera menggantung di atas kepala
    { const a = ln.th, P = (u, v) => [lc[0] + Math.cos(a) * u - Math.sin(a) * v, lc[1] + Math.sin(a) * u + Math.cos(a) * v];
      line(pv[0], pv[1], ...P(0, 9), .05);
      circ(lc[0], lc[1], 8, 1, { flat: 1 });
      for (const q of [-4.5, 0, 4.5]) line(...P(q, -7), ...P(q * .7, 7), .05);
      line(...P(-8, 0), ...P(8, 0), .05);
      poly([P(-6.5, 7), P(6.5, 7), P(3, 11), P(-3, 11)], .05);
      poly(rr(...P(0, -8.5), 10, 3, 1, a), .05);
      const g = P(0, 12.5); circ(g[0], g[1], 2.2, .05, { flat: 1 }); circ(g[0], g[1], 1, .95, { flat: 1, noid: 1 });
    }

    // bintang pusing berputar di atas kepala
    if (dz > .05) for (let i = 0; i < 3; i++) { const a = t * 6 + i * 2.094, x = hc[0] + Math.cos(a) * 16, y = hc[1] + 21 + Math.sin(a) * 4;
      if (Math.sin(a) > -.2 || i === 0) { circ(x, y, 1.7, 1, { flat: 1 }); line(x - 3, y, x + 3, y, 1, 1); line(x, y - 3, x, y + 3, 1, 1) } }
    ink();
    // XF dimatikan agar bagian lain frame ini tidak ikut diputar.
    XF = null;
    // garis tepi: 2 piksel hitam lalu 1 piksel putih agar karakter menonjol dari latar
    for (let pass = 0; pass < 3; pass++) {
      const ov = pass < 2 ? 0 : 255;
      const a = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) a[i] = buf[i * 4 + 3];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (a[i]) continue;
        if ((x > 0 && a[i - 1]) || (x < W - 1 && a[i + 1]) || (y > 0 && a[i - W]) || (y < H - 1 && a[i + W])) { buf[i * 4] = buf[i * 4 + 1] = buf[i * 4 + 2] = ov; buf[i * 4 + 3] = 255 }
      }
    }
    // kirim buffer ke GPU.
    S.tex.needsUpdate = true;
  }
}
