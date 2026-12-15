import * as T from "three";

// One handle per object, shared by all of its instanced parts and glow sprites.
// Keep model materials local to the obstruction even when its kit is shared
// with the player or other characters.
export function fadeObject(solid) {
  const bounds = new T.Box3();
  const instances = [],
    sprites = [],
    models = [];
  const copies = new Map();
  return {
    bounds,
    solid,
    opacity: 1,
    instance(update) {
      instances.push(update);
    },
    sprite(sprite) {
      sprites.push({ sprite, opacity: sprite.material.opacity });
    },
    model(group) {
      bounds.expandByObject(group);
      group.traverse((mesh) => {
        if (mesh.isMesh) models.push({ mesh, original: mesh.material });
      });
    },
    fade(opacity) {
      for (const update of instances) update(opacity);
      for (const s of sprites) s.sprite.material.opacity = s.opacity * opacity;
      for (const { mesh, original } of models) {
        if (opacity === 1) {
          mesh.material = original;
          continue;
        }
        if (!copies.has(original)) {
          const copy = original.clone();
          copy.transparent = true;
          copy.depthWrite = false;
          copies.set(original, copy);
        }
        mesh.material = copies.get(original);
        mesh.material.opacity = original.opacity * opacity;
      }
    },
    dispose() {
      for (const material of copies.values()) material.dispose();
    },
  };
}

// Keep solid parts in the depth buffer. Each part belongs to exactly one
// pass, even while fading. Only draw the second pass if a part is translucent.
export function fadingBatch(batch, material, resources) {
  const count = batch.list.length;
  function pass(transparent) {
    const geometry = batch.shape.clone();
    const colors = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    colors.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("color", colors);
    const surface = material.clone();
    surface.vertexColors = true;
    surface.alphaTest = 0.001;
    surface.transparent = transparent;
    surface.depthWrite = !transparent;
    resources.push(geometry, surface);
    return new T.InstancedMesh(geometry, surface, count);
  }
  const solid = pass(false),
    blend = pass(true);
  blend.receiveShadow = !batch.lit;
  blend.visible = false;
  blend.instanceMatrix = solid.instanceMatrix;
  solid.add(blend);
  const opaque = solid.geometry.attributes.color;
  const translucent = blend.geometry.attributes.color;
  let active = 0;
  batch.list.forEach(({ matrix, color, object }, i) => {
    solid.setMatrixAt(i, matrix);
    opaque.setXYZW(i, color.r, color.g, color.b, 1);
    translucent.setXYZW(i, color.r, color.g, color.b, 0);
    object.instance((alpha) => {
      const fading = alpha < 1;
      const wasFading = opaque.getW(i) === 0;
      if (fading !== wasFading) {
        active += fading ? 1 : -1;
        blend.visible = active > 0;
        opaque.setW(i, fading ? 0 : 1);
        opaque.needsUpdate = true;
      }
      translucent.setW(i, fading ? alpha : 0);
      translucent.needsUpdate = true;
    });
  });
  return solid;
}
