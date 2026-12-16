"""Build one validated Studio shape list in a disposable Blender process."""
import bpy
import json
import math
import sys

source, destination = sys.argv[-2:]
with open(source, encoding="utf-8") as stream:
    parts = json.load(stream)

bpy.ops.wm.read_factory_settings(use_empty=True)
materials = {}
for part in parts:
    shape = part["shape"]
    if shape == "box":
        bpy.ops.mesh.primitive_cube_add(size=1)
    elif shape == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.5)
    elif shape == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.5, radius2=0.12, depth=1)
    else:
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.5, depth=1)
    obj = bpy.context.object
    obj.location = part["at"]
    obj.scale = part["size"]
    obj.rotation_euler = [math.radians(v) for v in part["rotate"]]
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if shape == "sphere":
        bpy.ops.object.shade_smooth()
    elif part["bevel"]:
        bevel = obj.modifiers.new("Chamfer", "BEVEL")
        bevel.width = min(part["bevel"], min(part["size"]) * 0.35)
        bevel.segments = 2
        bevel.harden_normals = True
        bpy.ops.object.modifier_apply(modifier=bevel.name)
    key = (part["color"], part["finish"])
    if key not in materials:
        mat = bpy.data.materials.new(part["finish"])
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get("Principled BSDF")
        color = tuple((int(part["color"][i:i+2], 16) / 255) ** 2.2 for i in (1, 3, 5)) + (1,)
        shader.inputs["Base Color"].default_value = color
        shader.inputs["Metallic"].default_value = 0.55 if part["finish"] == "metal" else 0
        shader.inputs["Roughness"].default_value = 0.44
        if part["finish"] == "light":
            shader.inputs["Emission Color"].default_value = color
            shader.inputs["Emission Strength"].default_value = 1.0
        materials[key] = mat
    obj.data.materials.append(materials[key])

# A single mesh lets the exporter batch parts with a common material.
bpy.ops.object.select_all(action="SELECT")
if len(parts) > 1:
    bpy.ops.object.join()
bpy.context.object.name = "Studio model"
bpy.ops.export_scene.gltf(filepath=destination, export_format="GLB", export_animations=False,
                          export_extras=False, export_cameras=False, export_lights=False)
