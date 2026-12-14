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

  const crackStair = new THREE.MeshStandardMaterial({
    color: 0x727272,
    roughness: 1,
    map: textures.crack,
    bumpMap: textures.crack,
    bumpScale: 4.5,
    flatShading: true,
  });

  const mossStair = new THREE.MeshStandardMaterial({
    color: 0xdcdcdc,
    emissive: 0x161616,
    roughness: 0.8,
    flatShading: true,
  });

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
    emissive: 0x181818,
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
