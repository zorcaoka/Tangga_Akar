import * as THREE from 'three';
import type { SharedTextures } from './textures';

export interface WorldMaterials {
  bark: THREE.MeshStandardMaterial;
  barkDark: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  moss: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  shroom: THREE.MeshStandardMaterial;
  vine: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
  win: THREE.MeshBasicMaterial;
  cyc: THREE.MeshBasicMaterial;
  claw: THREE.MeshStandardMaterial;
  clawNail: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createWorldMaterials(
  textures: SharedTextures,
  cyclopsTexture: THREE.Texture,
): WorldMaterials {
  const bark = new THREE.MeshStandardMaterial({
    color: 0xc6bfb4,
    roughness: 0.88,
    metalness: 0.03,
    map: textures.bark,
    bumpMap: textures.bark,
    bumpScale: 2.0,
  });

  const barkDark = new THREE.MeshStandardMaterial({
    color: 0x5e5852,
    roughness: 0.92,
    map: textures.bark,
  });

  const stone = new THREE.MeshStandardMaterial({
    color: 0xd2d2d2,
    roughness: 0.9,
    map: textures.stone,
    bumpMap: textures.stone,
    bumpScale: 2.0,
    flatShading: true,
  });
  // Value structure for the stairs (1-bit readability): upward faces become bright treads with a
  // faint self-glow so the spiral reads as a white line even past the lantern; risers and
  // undersides sink toward black. Pure shader math, no extra passes.
  stone.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUpW;')
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvUpW = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUpW;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\nfloat topF = smoothstep(0.55, 0.8, vUpW);\ndiffuseColor.rgb *= mix(0.42, 1.25, topF);\ntotalEmissiveRadiance += vec3(0.16 * topF);',
      );
  };

  const moss = new THREE.MeshStandardMaterial({
    color: 0x9a9a9a,
    roughness: 1,
    flatShading: true,
  });

  const wall = new THREE.MeshStandardMaterial({
    color: 0x646464,
    roughness: 1,
    map: textures.brick,
    bumpMap: textures.brick,
    bumpScale: 4,
    side: THREE.BackSide,
  });

  const shroom = new THREE.MeshStandardMaterial({
    color: 0xe6e6e6,
    roughness: 0.65,
    emissive: 0x4a4a4a, // jamur berpendar samar: penanda cahaya yang memudar dalam kabut (kedalaman)
  });

  // Tanaman menggantung / lumut tebal: abu gelap, kasar.
  const vine = new THREE.MeshStandardMaterial({
    color: 0x4a4a4a,
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
  });

  // Tanaman berpendar: tidak terpengaruh cahaya (selalu terang), berdenyut lewat warna di engine.
  const glow = new THREE.MeshBasicMaterial({ color: 0xb4b4b4 }); // di bawah 0,95 agar tidak jadi gumpalan putih solid

  const win = new THREE.MeshBasicMaterial({
    map: textures.windowPane,
    fog: false,
  });

  const cyc = new THREE.MeshBasicMaterial({
    map: cyclopsTexture,
    fog: false,
  });

  const claw = new THREE.MeshStandardMaterial({
    color: 0x989898,
    emissive: 0x242424,
    roughness: 0.85,
    flatShading: true,
    fog: false,
  });

  const clawNail = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x686868,
    roughness: 0.45,
    flatShading: true,
    fog: false,
  });

  const all = [
    bark,
    barkDark,
    stone,
    moss,
    wall,
    shroom,
    vine,
    glow,
    win,
    cyc,
    claw,
    clawNail,
  ];
  return {
    bark,
    barkDark,
    stone,
    moss,
    wall,
    shroom,
    vine,
    glow,
    win,
    cyc,
    claw,
    clawNail,
    dispose: () => {
      for (const mat of all) mat.dispose();
    },
  };
}
