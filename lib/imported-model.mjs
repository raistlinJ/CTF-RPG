import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { inspectGLB } from "./glb.mjs";

export async function parseModel(bytes) {
  const stats = inspectGLB(bytes);
  const manager = new T.LoadingManager();
  // GLTFLoader can recover from a broken texture by silently dropping it.
  let missingTexture = false;
  manager.onError = () => {
    missingTexture = true;
  };
  manager.setURLModifier((url) => {
    if (!url.startsWith("blob:")) throw Error("Models must embed all textures.");
    return url;
  });
  const gltf = await new GLTFLoader(manager).parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    "",
  );
  if (missingTexture) {
    disposeModel(gltf);
    throw Error("A texture could not be decoded. Re-export with embedded PNG or JPEG images.");
  }
  // Ignore lights and cameras authored in the source scene.
  const remove = [];
  gltf.scene.traverse((node) => {
    if (node.isMesh) node.castShadow = node.receiveShadow = true;
    if (node.isLight || node.isCamera) remove.push(node);
  });
  for (const node of remove) node.removeFromParent();
  const box = new T.Box3().setFromObject(gltf.scene);
  const size = box.getSize(new T.Vector3());
  const extent = Math.max(size.x, size.z, size.y / 2);
  if (!Number.isFinite(extent) || extent <= 0) {
    disposeModel(gltf);
    throw Error("The default scene has no visible mesh.");
  }
  return { ...gltf, stats, extent, center: box.getCenter(new T.Vector3()).setY(box.min.y) };
}

export function disposeModel(asset) {
  const resources = new Set();
  for (const scene of asset.scenes)
    scene.traverse((node) => {
      if (!node.isMesh) return;
      resources.add(node.geometry);
      if (node.skeleton) resources.add(node.skeleton);
      for (const mat of [node.material].flat()) {
        resources.add(mat);
        for (const value of Object.values(mat)) if (value?.isTexture) resources.add(value);
      }
    });
  for (const resource of resources) {
    resource.dispose();
    if (resource.isTexture) resource.image?.close?.();
  }
}

async function load(src, media, signal) {
  if (media) return parseModel(media[src]);
  const response = await fetch(src, { signal, redirect: "error" });
  if (!response.ok) throw Error("Could not load model.");
  return parseModel(new Uint8Array(await response.arrayBuffer()));
}

// Per viewport: reuse mesh and texture buffers, but give every placed copy
// its own pose, skeleton and playback clock.
export function importedKit(media) {
  const cache = new Map(),
    live = new Set(),
    controller = new AbortController();
  function make(binding, ready, fail) {
    const group = new T.Group();
    let mixer, body, previous;
    const model = {
      group,
      animated: binding.clip >= 0,
      pose(time) {
        if (mixer) mixer.update(previous === undefined ? 0 : Math.min(0.1, time - previous));
        previous = time;
      },
      dispose() {
        live.delete(model);
        group.removeFromParent();
        mixer?.stopAllAction();
        body?.traverse((node) => {
          if (node.isSkinnedMesh) node.skeleton.dispose();
        });
      },
    };
    live.add(model);
    if (!cache.has(binding.src)) cache.set(binding.src, load(binding.src, media, controller.signal));
    cache
      .get(binding.src)
      .then((asset) => {
        if (!live.has(model)) return;
        body = clone(asset.scene);
        const pivot = new T.Group(),
          offset = new T.Group();
        offset.position.copy(asset.center).negate();
        offset.add(body);
        pivot.scale.setScalar((0.94 * binding.scale) / asset.extent);
        pivot.position.set(binding.x, binding.lift, binding.z);
        pivot.rotation.y = (binding.yaw * Math.PI) / 180;
        pivot.add(offset);
        group.add(pivot);
        const clip = asset.animations[binding.clip];
        if (clip) {
          mixer = new T.AnimationMixer(body);
          mixer.clipAction(clip).play();
        }
        ready(pivot);
      })
      .catch((error) => {
        if (live.has(model)) fail(error);
      });
    return model;
  }
  return {
    make,
    dispose() {
      controller.abort();
      for (const m of live) m.dispose();
      for (const task of cache.values()) task.then(disposeModel, () => {});
      cache.clear();
    },
  };
}
