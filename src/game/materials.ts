import * as THREE from 'three';
import type { SharedTextures } from './textures';

export interface WorldMaterials {
  bark: THREE.MeshStandardMaterial;
  barkDark: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  crackStair: THREE.MeshStandardMaterial;
  mossStair: THREE.MeshStandardMaterial;
  moss: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  shroom: THREE.MeshStandardMaterial;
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
    color: 0xd8d2c8,
    roughness: 0.82,
    metalness: 0.04,
    map: textures.bark,
    bumpMap: textures.bark,
    bumpScale: 1.8,
  });

  const barkDark = new THREE.MeshStandardMaterial({
    color: 0x7e7870,
    roughness: 0.9,
    map: textures.bark,
  });

  const stone = new THREE.MeshStandardMaterial({
    color: 0xd8d8d8,
    roughness: 0.88,
    map: textures.stone,
    bumpMap: textures.stone,
    bumpScale: 1.8,
    flatShading: true,
  });

  const crackStair = new THREE.MeshStandardMaterial({
    color: 0x7c7c7c,
    roughness: 1,
    map: textures.crack,
    bumpMap: textures.crack,
    bumpScale: 4,
    flatShading: true,
  });

  const mossStair = new THREE.MeshStandardMaterial({
    color: 0xe6e6e6,
    emissive: 0x222222,
    roughness: 0.75,
    flatShading: true,
  });

  const moss = new THREE.MeshStandardMaterial({
    color: 0xbdbdbd,
    roughness: 1,
    flatShading: true,
  });

  const wall = new THREE.MeshStandardMaterial({
    color: 0x9a9a9a,
    roughness: 1,
    map: textures.brick,
    bumpMap: textures.brick,
    bumpScale: 4,
    side: THREE.BackSide,
  });

  const shroom = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.55,
    emissive: 0x262626,
  });

  const win = new THREE.MeshBasicMaterial({
    map: textures.windowPane,
    fog: false,
  });

  const cyc = new THREE.MeshBasicMaterial({
    map: cyclopsTexture,
    fog: false,
  });

  const claw = new THREE.MeshStandardMaterial({
    color: 0xa6a6a6,
    emissive: 0x2c2c2c,
    roughness: 0.82,
    flatShading: true,
    fog: false,
  });

  const clawNail = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x6e6e6e,
    roughness: 0.45,
    flatShading: true,
    fog: false,
  });

  const all = [
    bark,
    barkDark,
    stone,
    crackStair,
    mossStair,
    moss,
    wall,
    shroom,
    win,
    cyc,
    claw,
    clawNail,
  ];
  return {
    bark,
    barkDark,
    stone,
    crackStair,
    mossStair,
    moss,
    wall,
    shroom,
    win,
    cyc,
    claw,
    clawNail,
    dispose: () => {
      for (const mat of all) mat.dispose();
    },
  };
}
