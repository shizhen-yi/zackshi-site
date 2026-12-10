import bpy
import json
import shutil
import tempfile
from pathlib import Path

repo = Path(__file__).resolve().parents[1]
asset = repo / "public/models/adventure/rock-scans/rock_face_01"
source = asset / "rock_face_01_2k.gltf"
# A unique working directory keeps other conversion runs and user files intact.
temporary = tempfile.TemporaryDirectory(prefix="zackshi-rock-lod-")
temp = Path(temporary.name)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
before = sum(len(o.data.polygons) for o in meshes)
for obj in meshes:
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    modifier = obj.modifiers.new(name="Rock Face LOD Decimate", type="DECIMATE")
    modifier.decimate_type = 'COLLAPSE'
    modifier.ratio = 0.25
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(False)

after = sum(len(o.data.polygons) for o in meshes)
for obj in meshes:
    obj.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.export_scene.gltf(
    filepath=str(temp / "rock_face_01_lod.gltf"),
    export_format='GLTF_SEPARATE',
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
    export_materials='EXPORT',
    export_image_format='JPEG',
    export_keep_originals=True,
    export_apply=False,
)
print(json.dumps({"blender": bpy.app.version_string, "before_triangles": before, "after_polygons": after}, sort_keys=True))

# Keep the original 2K maps. Blender may emit absolute source-image paths;
# normalize those to the asset's existing browser-safe relative references.
gltf_path = temp / "rock_face_01_lod.gltf"
gltf = json.loads(gltf_path.read_text())
for image in gltf.get("images", []):
    name = image.get("name", "").lower()
    suffix = "nor_gl" if "nor" in name else "diff" if "diff" in name else "arm"
    image["uri"] = f"textures/rock_face_01_{suffix}_2k.jpg"
    assert (asset / image["uri"]).is_file()
for buffer in gltf.get("buffers", []):
    shutil.copy2(temp / buffer["uri"], asset / buffer["uri"])
(asset / "rock_face_01_lod.gltf").write_text(json.dumps(gltf, indent=2) + "\n")

# Keep the JPEG diffuse as the core texture source and advertise the smaller
# WebP through the Khronos EXT_texture_webp extension. GLTFLoader can use the
# extension when supported and falls back to the core JPEG image otherwise.
runtime = json.loads(json.dumps(gltf))
diffuse_index = next(i for i, image in enumerate(runtime["images"]) if "_diff_" in image["uri"])
webp_uri = "textures/rock_face_01_diff_2k_runtime.webp"
assert (asset / webp_uri).is_file()
webp_index = len(runtime["images"])
runtime["images"].append({"mimeType": "image/webp", "name": "rock_face_01_diff_runtime", "uri": webp_uri})
diffuse_texture = next((texture for texture in runtime["textures"] if texture.get("source") == diffuse_index), None)
assert diffuse_texture is not None, f"No texture references diffuse image index {diffuse_index}"
diffuse_texture.setdefault("extensions", {})["EXT_texture_webp"] = {"source": webp_index}
runtime["extensionsUsed"] = sorted(set(runtime.get("extensionsUsed", [])) | {"EXT_texture_webp"})
(asset / "rock_face_01_runtime.gltf").write_text(json.dumps(runtime, indent=2) + "\n")
temporary.cleanup()
