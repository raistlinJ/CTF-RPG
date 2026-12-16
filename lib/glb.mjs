// Only self-contained binary glTF is portable. Use the same checks before
// importing, storing and loading a model in the browser.
import { GLB_FILE_LIMIT } from "./pack-limits.mjs";

export function inspectGLB(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 40 || bytes.length > GLB_FILE_LIMIT)
    throw Error("Choose a binary GLB file up to 16 MB.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const word = (offset) => view.getUint32(offset, true);
  const bin = 20 + word(12);
  if (
    word(0) !== 0x46546c67 ||
    word(4) !== 2 ||
    word(8) !== bytes.length ||
    word(16) !== 0x4e4f534a ||
    bin % 4 ||
    bin + 8 > bytes.length ||
    word(bin + 4) !== 0x004e4942 ||
    word(bin) + bin + 8 !== bytes.length
  )
    throw Error("Expected a GLB 2.0 file with embedded mesh data.");
  const json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, bin)));
  if (
    json.asset?.version !== "2.0" ||
    json.buffers?.length !== 1 ||
    json.buffers[0].byteLength > word(bin) ||
    !json.meshes?.length ||
    !json.scenes?.length ||
    !json.nodes?.length
  )
    throw Error("Export a glTF 2.0 scene with at least one mesh.");
  const unsupported = (name) => /draco|meshopt|basisu|gpu_instancing/i.test(name);
  const pending = [json];
  while (pending.length) {
    const obj = pending.pop();
    if (Object.hasOwn(obj, "uri") || Object.hasOwn(obj, "__proto__"))
      throw Error("External files and data URLs are unsupported. Embed textures in the GLB.");
    if (obj.extensions && Object.keys(obj.extensions).some(unsupported))
      throw Error("Export without compression or GPU instancing.");
    for (const child of Object.values(obj)) if (child && typeof child === "object") pending.push(child);
  }
  if (
    json.extensionsRequired?.some(
      (s) =>
        ![
          "KHR_materials_unlit",
          "KHR_texture_transform",
          "KHR_mesh_quantization",
          "KHR_materials_emissive_strength",
          "EXT_texture_webp",
        ].includes(s),
    ) ||
    json.extensionsUsed?.some(unsupported)
  )
    throw Error("Export standard GLB materials without mesh or texture compression.");
  if (
    json.nodes.length > 1500 ||
    (json.images?.length || 0) > 32 ||
    json.scenes.length > 16 ||
    (json.animations?.length || 0) > 64
  )
    throw Error("Simplify the model to 1,500 nodes, 32 textures, 16 scenes and 64 animations.");
  const index = (arr, i) => {
    if (!Number.isInteger(i) || !arr?.[i]) throw Error("Broken GLB reference.");
    return arr[i];
  };
  for (const b of json.bufferViews || []) {
    if (
      b.buffer !== 0 ||
      !Number.isSafeInteger(b.byteLength) ||
      b.byteLength <= 0 ||
      !Number.isSafeInteger(b.byteOffset ?? 0) ||
      (b.byteOffset ?? 0) < 0 ||
      (b.byteOffset ?? 0) + b.byteLength > word(bin)
    )
      throw Error("Invalid GLB data range.");
  }
  let elements = 0;
  for (const a of json.accessors || []) {
    if (!Number.isSafeInteger(a.count) || a.count < 1 || (elements += a.count) > 4000000 || a.sparse)
      throw Error("Simplify the mesh or export without sparse accessors.");
    const buffer = index(json.bufferViews, a.bufferView);
    const offset = a.byteOffset ?? 0;
    const width = new Map([
      [5120, 1],
      [5121, 1],
      [5122, 2],
      [5123, 2],
      [5125, 4],
      [5126, 4],
    ]).get(a.componentType);
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }[a.type];
    const size = width * components;
    const stride = buffer.byteStride ?? size;
    if (
      !size ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(stride) ||
      stride < size ||
      stride > 252 ||
      offset + stride * (a.count - 1) + size > buffer.byteLength
    )
      throw Error("Invalid GLB accessor range.");
  }
  for (const clip of json.animations || []) {
    if (clip.name !== undefined && typeof clip.name !== "string") throw Error("Invalid animation name.");
  }
  for (const image of json.images || []) {
    index(json.bufferViews, image.bufferView);
    if (!["image/png", "image/jpeg", "image/webp"].includes(image.mimeType))
      throw Error("Use embedded PNG, JPEG or WebP textures.");
  }
  let triangles = 0,
    nodes = 0,
    draws = 0;
  function count(id, depth) {
    if (depth > 80 || ++nodes > 3000) throw Error("Invalid or overly complex GLB scene graph.");
    const node = index(json.nodes, id);
    if (node.mesh !== undefined) {
      for (const p of index(json.meshes, node.mesh).primitives) {
        if (++draws > 512 || (p.mode ?? 4) !== 4)
          throw Error("Use triangle meshes with up to 512 primitives.");
        const vertices = index(json.accessors, p.attributes.POSITION);
        const corners = index(json.accessors, p.indices ?? p.attributes.POSITION).count;
        if (vertices.type !== "VEC3" || corners % 3) throw Error("Invalid triangle mesh.");
        triangles += corners / 3;
        if (![...(vertices.min || []), ...(vertices.max || [])].every(Number.isFinite))
          throw Error("Invalid vertex bounds.");
      }
    }
    for (const child of node.children || []) count(child, depth + 1);
  }
  for (const scene of json.scenes) for (const id of scene.nodes || []) count(id, 0);
  if (triangles < 1 || triangles > 150000) throw Error("Use a model with 1 to 150,000 triangles.");
  return {
    triangles: Math.ceil(triangles),
    textures: json.images?.length || 0,
    clips: (json.animations || []).map((a, i) => a.name || "Animation " + (i + 1)),
  };
}
