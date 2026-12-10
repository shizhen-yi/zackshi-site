import bpy
import json
import shutil
import tempfile
from pathlib import Path

repo = Path(__file__).resolve().parents[1]
asset = repo / "public/models/adventure/rock-scans/boulder_01"
source = asset / "boulder_01_2k.gltf"
temporary = tempfile.TemporaryDirectory(prefix="zackshi-boulder-lod-")
temp = Path(temporary.name)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
before = sum(len(obj.data.polygons) for obj in meshes)
for obj in meshes:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    weld = obj.modifiers.new(name="Boulder LOD Weld", type="WELD")
    weld.merge_threshold = 1e-5
    bpy.ops.object.modifier_apply(modifier=weld.name)
    modifier = obj.modifiers.new(name="Boulder LOD Decimate", type="DECIMATE")
    modifier.decimate_type = "COLLAPSE"
    modifier.ratio = .04
    modifier.use_collapse_triangulate = False
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    if len(obj.data.polygons) > 15000:
        polish = obj.modifiers.new(name="Boulder LOD Budget", type="DECIMATE")
        polish.decimate_type = "COLLAPSE"
        polish.ratio = .45
        polish.use_collapse_triangulate = False
        bpy.ops.object.modifier_apply(modifier=polish.name)
    obj.select_set(False)

after = sum(len(obj.data.polygons) for obj in meshes)
for obj in meshes:
    obj.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.export_scene.gltf(
    filepath=str(temp / "boulder_01_lod.gltf"),
    export_format="GLTF_SEPARATE",
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
    export_materials="EXPORT",
    export_image_format="JPEG",
    export_keep_originals=True,
    export_apply=False,
)

gltf_path = temp / "boulder_01_lod.gltf"
gltf = json.loads(gltf_path.read_text())
for image in gltf.get("images", []):
    name = image.get("name", "").lower()
    suffix = "nor_gl" if "nor" in name else "diff" if "diff" in name else "arm"
    image["uri"] = f"textures/boulder_01_{suffix}_2k.jpg"
    assert (asset / image["uri"]).is_file(), image["uri"]
for buffer in gltf.get("buffers", []):
    shutil.copy2(temp / buffer["uri"], asset / buffer["uri"])
(asset / "boulder_01_lod.gltf").write_text(json.dumps(gltf, indent=2) + "\n")
print(json.dumps({"blender": bpy.app.version_string, "before_triangles": before, "after_polygons": after}, sort_keys=True))
temporary.cleanup()
