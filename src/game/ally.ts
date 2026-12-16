import * as THREE from 'three';
import { stairPosition } from './constants';
import type { Ally } from './types';

// Mitra kunang-kunang: sprite piksel kecil. Tersangkut = bergetar di tangga, mengikuti = mengorbit lentera.
export class AllyFx {
  private readonly sprite: THREE.Sprite;
  private readonly tex: THREE.CanvasTexture;
  private readonly base = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = '#fff';
      // Badan 2x2, sayap kiri/kanan, antena.
      g.fillRect(7, 7, 2, 3);
      g.fillRect(4, 5, 3, 2);
      g.fillRect(9, 5, 3, 2);
      g.fillRect(3, 4, 1, 1);
      g.fillRect(12, 4, 1, 1);
      g.fillRect(7, 5, 1, 1);
      g.fillRect(8, 11, 1, 1);
    }
    this.tex = new THREE.CanvasTexture(c);
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    const mat = new THREE.SpriteMaterial({
      map: this.tex,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.scale.set(0.62, 0.62, 1);
    this.sprite.visible = false;
    this.sprite.frustumCulled = false;
    scene.add(this.sprite);
  }

  public update(t: number, ally: Ally | null, lamp: THREE.Vector3): void {
    if (!ally) {
      this.sprite.visible = false;
      return;
    }
    this.sprite.visible = true;
    if (ally.state === 'stuck') {
      stairPosition(ally.k, this.base);
      this.sprite.position.set(
        this.base.x * 0.97 + Math.sin(t * 38) * 0.05,
        this.base.y + 0.55 + Math.sin(t * 9) * 0.05,
        this.base.z * 0.97 + Math.cos(t * 31) * 0.05,
      );
    } else {
      this.sprite.position.set(
        lamp.x + Math.cos(t * 1.7) * 0.75,
        lamp.y + 0.5 + Math.sin(t * 2.6) * 0.18,
        lamp.z + Math.sin(t * 1.7) * 0.75,
      );
    }
    // Kepak: sprite berkedip tipis agar terasa hidup.
    this.sprite.material.opacity = 0.75 + 0.25 * Math.sin(t * 22);
  }

  public dispose(): void {
    this.sprite.parent?.remove(this.sprite);
    this.sprite.material.dispose();
    this.tex.dispose();
  }
}
