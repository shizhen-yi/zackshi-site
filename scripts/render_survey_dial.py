"""Bake the title instrument. Run with Blender in background mode.
After building the site, pass its generated basin-chart.svg and an output directory:
blender -b --python scripts/render_survey_dial.py -- CHART.svg public/images/adventure
"""
import bpy, math, re, sys
import xml.etree.ElementTree as ET
from pathlib import Path

chart_arg, output_arg = sys.argv[sys.argv.index("--") + 1:]
CHART = Path(chart_arg)
OUT = Path(output_arg)
OUT.mkdir(parents=True, exist_ok=True)
RES = 1024

def mat(name, color, metallic=0.0, rough=.45, emission=None):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Metallic'].default_value = metallic
    bs.inputs['Roughness'].default_value = rough
    if emission:
        bs.inputs['Emission Color'].default_value = (*emission, 1)
        bs.inputs['Emission Strength'].default_value = 1.2
    return m

bronze=mat('worn brushed bronze',(0.34,.18,.065),.88,.26)
bronze_hi=mat('engraved brass',(0.72,.42,.12),.92,.2)
bronze_dark=mat('bronze shadow',(.11,.055,.022),.85,.34)
petrol=mat('dark petrol enamel',(.018,.075,.083),.72,.23)
petrol2=mat('petrol inset',(.025,.12,.125),.62,.32)
ivory=mat('warm engraving',(.78,.58,.28),.82,.3, (.23,.12,.03))
needle_m=mat('needle bronze',(.91,.58,.18),.95,.18)
needle_hi=mat('needle edge',(.98,.83,.45),.8,.14, (.42,.25,.07))
black=mat('bearing shadow',(.006,.01,.009),.35,.28)

chart_major = mat('incised silver bronze', (.34,.28,.15), .65, .40)
chart_minor = mat('oxidised survey ink', (.12,.215,.18), .43, .49)

def brushed_finish(material, fine, low, high):
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    shader = nodes.get('Principled BSDF')
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = fine
    grain.inputs['Detail'].default_value = 2.0
    range_node = nodes.new('ShaderNodeMapRange')
    range_node.inputs['To Min'].default_value = low
    range_node.inputs['To Max'].default_value = high
    links.new(grain.outputs['Fac'], range_node.inputs['Value'])
    links.new(range_node.outputs['Result'], shader.inputs['Roughness'])
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = .012
    bump.inputs['Strength'].default_value = .16
    links.new(grain.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], shader.inputs['Normal'])

brushed_finish(bronze, 280, .19, .48)
brushed_finish(petrol, 335, .24, .41)

def smooth(obj, bevel=0):
    if bevel:
        mod = obj.modifiers.new('micro bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
    if hasattr(obj.data,'polygons'):
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj

def cyl(name, radius, depth, loc, material, verts=96, bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc
    )
    o = bpy.context.object
    o.name = name
    o.data.materials.append(material)
    return smooth(o, bevel)

def torus(name, major, minor, z, material):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major,
        minor_radius=minor,
        major_segments=128,
        minor_segments=16,
        location=(0, 0, z),
    )
    o = bpy.context.object
    o.name = name
    o.data.materials.append(material)
    return o

def cube(name, scale, loc, material, bevel=.01, rot=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=(0, 0, rot))
    o = bpy.context.object
    o.name = name
    o.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(material)
    return smooth(o, bevel)

def label(text, x, y, size=.28, material=ivory):
    cu = bpy.data.curves.new('engraved lettering', 'FONT')
    cu.body = text
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.size = size
    cu.extrude = .012
    cu.bevel_depth = .004
    cu.resolution_u = 8
    ob = bpy.data.objects.new('engraved ' + text, cu)
    bpy.context.collection.objects.link(ob)
    ob.location = (x, y, .51)
    ob.data.materials.append(material)
    return ob

MAP_SCALE = 3.2 / 44

def real_contours():
    # Each SVG path is one elevation band. Use every segment of the selected
    # bands so the short marching-squares edges retain their neighbours.
    root = ET.parse(CHART).getroot()
    contours = root.find(".//{*}g[@id='contours']")
    for index, path in enumerate(contours):
        major = path.get('stroke') == '#b7ba9b'
        if not major and index % 2: continue
        curve = bpy.data.curves.new('surveyed elevation band', 'CURVE')
        curve.dimensions = '3D'
        curve.bevel_depth = .011 if major else .006
        curve.bevel_resolution = 1
        for x1, z1, x2, z2 in re.findall(r'M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)', path.get('d')):
            pts = [(float(x)*MAP_SCALE, -float(z)*MAP_SCALE) for x, z in ((x1,z1),(x2,z2))]
            if any(math.hypot(x, y) > 2.69 for x,y in pts): continue
            segment = curve.splines.new('POLY')
            segment.points.add(1)
            for point,(x,y) in zip(segment.points, pts):
                point.co = (x, y, .45, 1)
        obj = bpy.data.objects.new('surveyed elevation band', curve)
        bpy.context.collection.objects.link(obj)
        curve.materials.append(chart_major if major else chart_minor)

def add_tick(angle, length, width, radius, z, material):
    # tick long axis points radially
    x, y = math.cos(angle) * radius, math.sin(angle) * radius
    return cube(
        'engraved radial station',
        (width, length, .032),
        (x, y, z),
        material,
        .008,
        angle - math.pi / 2,
    )

def pin(x,y, label):
    # beveled brass station pin with dark socket and jewel cap
    cyl(label + ' socket', .075, .055, (x, y, .47), black, 48, .012)
    cyl(label + ' star pin', .052, .16, (x, y, .57), bronze_hi, 32, .01)
    cyl(label + ' ruby cap', .026, .018, (x, y, .66), ivory, 24, .004)

def setup_world():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    world = bpy.context.scene.world or bpy.data.worlds.new('World')
    bpy.context.scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (.002, .004, .005, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = .16

def build_body():
    # plate stack from base to face
    cyl('case underside', 5.02, .34, (0, 0, -.15), bronze_dark, 128, .08)
    cyl('case bronze housing', 4.92, .3, (0, 0, .02), bronze, 128, .08)
    torus('lower worn rim', 4.67, .17, .19, bronze_dark)
    cyl('inner recess', 4.57, .18, (0, 0, .22), black, 128, .04)
    cyl('petrol enamel chart', 4.36, .14, (0, 0, .34), petrol, 128, .035)
    # concentric survey rings, like engraved latitude arcs
    for r, w in [(4.08, .034), (3.55, .022), (2.88, .016), (2.2, .012)]:
        torus('engraved latitude arc', r, w, .43, ivory)
    real_contours()
    # ticks: 72 fine radial divisions and twelve heavy azimuth stations
    for i in range(72):
        add_tick(
            i * 2 * math.pi / 72,
            .17 if i % 6 else .34,
            .026 if i % 6 else .062,
            3.94,
            .45,
            ivory,
        )
    for i in range(12):
        a = i * math.pi / 6
        add_tick(a, .42, .09, 3.62, .46, bronze_hi)
    # cardinal marker diamonds and a subtle north index
    for a in (0,math.pi/2,math.pi,3*math.pi/2):
        x, y = math.cos(a) * 3.18, math.sin(a) * 3.18
        bpy.ops.mesh.primitive_cone_add(
            vertices=4,
            radius1=.15 if a == math.pi / 2 else .11,
            depth=.08,
            location=(x, y, .5),
            rotation=(0, 0, a + math.pi / 4),
        )
        o = bpy.context.object
        o.name = 'azimuth index'
        o.data.materials.append(bronze_hi)
    label('N', 0, 3.25, .35, bronze_hi)
    label('E', 3.25, 0, .35, bronze_hi)
    label('S', 0, -3.25, .35, bronze_hi)
    label('W', -3.25, 0, .35, bronze_hi)
    label('000°', 0, 2.99, .13, ivory)
    label('090°', 2.99, 0, .13, ivory)
    label('180°', 0, -2.99, .13, ivory)
    label('270°', -2.99, 0, .13, ivory)
    # 3 actual expedition locations mapped from world x/z into the chart.
    # x maps horizontal, world z maps vertical, range ±44 => radius 3.2.
    for x,z,station in [(-24,-17,'ECHO CHAMBER / 01'),(22,-24,'MEMORY ARCHIVE / 02'),(24,15,'DUALITY STATION / 03')]:
        px, py = x * MAP_SCALE, -z * MAP_SCALE
        pin(px, py, station)
        label(station[-2:], px + .145, py + .095, .11)
    # slotted screws around case, each with dark inset slot
    for i in range(8):
        a = i * math.pi / 4
        x, y = math.cos(a) * 4.65, math.sin(a) * 4.65
        cyl('case screw', .13, .07, (x, y, .44), bronze_hi, 32, .02)
        cube('screw slot', (.15, .028, .018), (x, y, .49), bronze_dark, .004, a)
    # center bearing recess, bevel and jewel cap
    cyl('center bearing shadow', .36, .12, (0, 0, .5), black, 64, .025)
    cyl('center bearing bronze', .24, .12, (0, 0, .59), bronze_hi, 64, .025)
    cyl('center jewel', .11, .08, (0, 0, .68), petrol2, 48, .018)

def build_needle():
    # separate needle only. A long arrow, counterweight and jewel bearing.
    # points toward +Y (north) in the top view.
    for sign, length in ((1, 3.69), (-1, 2.5)):
        vertices = [(-.16,0,.12),(0,sign*length,.12),(.16,0,.12),(0,sign*.42,.27)]
        mesh=bpy.data.meshes.new('cut brass needle')
        mesh.from_pydata(vertices, [], [(0,1,3),(3,1,2)])
        mesh.materials.append(needle_hi if sign==1 else bronze_dark)
        mesh.materials.append(needle_m if sign==1 else bronze)
        mesh.polygons[1].material_index=1
        obj=bpy.data.objects.new('compass needle facet',mesh)
        bpy.context.collection.objects.link(obj)
    cyl('needle jewel bearing', .28, .16, (0, 0, .2), black, 64, .025)
    cyl('needle jewel', .12, .12, (0, 0, .3), needle_hi, 48, .018)

def lights_camera():
    bpy.ops.object.light_add(type='AREA', location=(-4.5, 4.5, 8))
    key = bpy.context.object
    key.name = 'warm grazing key'
    key.data.energy = 950
    key.data.shape = 'DISK'
    key.data.size = 4.2
    key.data.color = (1, .57, .23)
    key.rotation_euler = (.32, 0, -.78)
    bpy.ops.object.light_add(type='POINT', location=(5, -3, 6))
    fill = bpy.context.object
    fill.name = 'cool petrol fill'
    fill.data.energy = 560
    fill.data.shadow_soft_size = 3.2
    fill.data.color = (.24, .52, .64)
    bpy.ops.object.light_add(type='POINT', location=(-1, -1, 4))
    rim = bpy.context.object
    rim.data.energy = 220
    rim.data.shadow_soft_size = 2.2
    rim.data.color = (.68, .78, 1)
    bpy.ops.object.camera_add(location=(0, 0, 15))
    cam = bpy.context.object
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 10.65
    cam.rotation_euler = (0, 0, 0)
    # Blender camera looks down local -Z by default, so top view from +Z is direct.
    bpy.context.scene.camera=cam

def render(name, needle=False):
    setup_world()
    if needle:
        build_needle()
    else:
        build_body()
    lights_camera()
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = RES
    sc.render.resolution_y = RES
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'WEBP'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '8'
    sc.render.image_settings.compression = 15
    sc.render.film_transparent = True
    sc.render.filepath = str(OUT / name)
    sc.render.image_settings.color_mode = 'RGBA'
    bpy.ops.render.render(write_still=True)

render('bronze-survey-dial.webp', False)
render('needle-jewel-overlay.webp', True)
