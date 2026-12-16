// One animated triangle with an embedded buffer. No Blender install needed.
export function triangle(edit = () => {}, texture = false) {
  const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  const json = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: data.byteLength }],
    bufferViews: [
      [0, 36],
      [36, 8],
      [44, 24],
    ].map(([byteOffset, byteLength]) => ({ buffer: 0, byteOffset, byteLength })),
    accessors: [
      { bufferView: 0, componentType: 5126, type: "VEC3", count: 3, min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, type: "SCALAR", count: 2, min: [0], max: [1] },
      { bufferView: 2, componentType: 5126, type: "VEC3", count: 2 },
    ],
    animations: [
      {
        name: "Hover",
        channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
        samplers: [{ input: 1, output: 2 }],
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0, name: "Triangle" }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  if (texture) {
    json.bufferViews.push({ buffer: 0, byteOffset: data.byteLength, byteLength: png.length });
    json.buffers[0].byteLength += png.length;
    json.images = [{ mimeType: "image/png", bufferView: 3 }];
    json.textures = [{ source: 0 }];
    json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
    json.meshes[0].primitives[0].material = 0;
  }
  edit(json);
  const text = Buffer.from(JSON.stringify(json));
  const size = Math.ceil(text.length / 4) * 4;
  const binSize = Math.ceil((data.byteLength + (texture ? png.length : 0)) / 4) * 4;
  const bytes = Buffer.alloc(20 + size + 8 + binSize, 32);
  [0x46546c67, 2, bytes.length, size, 0x4e4f534a].forEach((word, i) => bytes.writeUInt32LE(word, 4 * i));
  text.copy(bytes, 20);
  bytes.writeUInt32LE(binSize, 20 + size);
  bytes.writeUInt32LE(0x004e4942, 24 + size);
  Buffer.from(data.buffer).copy(bytes, 28 + size);
  if (texture) png.copy(bytes, 28 + size + data.byteLength);
  return bytes;
}
