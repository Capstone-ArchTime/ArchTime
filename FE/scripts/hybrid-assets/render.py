"""
Renders the Hybrid Edition illustrations: 3D miniatures with one camera, one light rig and one set of materials.

  py -3.11 -m venv <venv> && <venv>/python -m pip install bpy==4.5.18 pillow
  <venv>/python render.py <out-dir> [name ...] [--size 512] [--samples 96]

Every picture is modelled here from primitives, so it can be redrawn, recoloured or replaced by name. The output is a
transparent WebP per asset; src/hybrid/assets/registry.ts maps architecture elements to these names.
"""
import math, os, sys
import bpy

argv = sys.argv[1:]
def opt(name, default):
    if name in argv:
        i = argv.index(name); v = int(argv[i + 1]); del argv[i:i + 2]; return v
    return default
SIZE, SAMPLES = opt('--size', 512), opt('--samples', 96)
OUT, ONLY = os.path.abspath(argv[0]), set(argv[1:])
os.makedirs(OUT, exist_ok=True)

def lin(hexs):
    c = [int(hexs[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)

M = {}
def material(name, color, rough=0.42, metal=0.0, coat=0.0, trans=0.0, emit=0.0, ior=1.45, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; s = b.inputs
    s['Base Color'].default_value = lin(color); s['Roughness'].default_value = rough; s['Metallic'].default_value = metal
    s['Coat Weight'].default_value = coat; s['Coat Roughness'].default_value = 0.18
    s['Transmission Weight'].default_value = trans; s['IOR'].default_value = ior; s['Alpha'].default_value = alpha
    if emit: s['Emission Color'].default_value = lin(color); s['Emission Strength'].default_value = emit
    M[name] = m

def materials():
    material('graphite', '#3b3f49', 0.38, 0.55, 0.25)
    material('graphite-dark', '#23262d', 0.42, 0.5, 0.2)
    material('graphite-light', '#6a707d', 0.36, 0.55, 0.2)
    material('slot', '#0d0e11', 0.6)
    material('ivory', '#efe7db', 0.45, 0, 0.25)
    material('ivory-dim', '#c9c0b3', 0.55)
    material('steel', '#c9ced8', 0.3, 0.85, 0.2)
    material('coral', '#ff5f43', 0.34, 0.05, 0.4)
    material('coral-deep', '#c9402a', 0.4, 0.1, 0.3)
    material('mint', '#4fcf9f', 0.34, 0.05, 0.4)
    material('mint-deep', '#1f8a67', 0.4, 0.15, 0.3)
    material('violet', '#9474f5', 0.34, 0.05, 0.4)
    material('blue', '#4b93f7', 0.34, 0.05, 0.4)
    material('amber', '#f0b04a', 0.34, 0.1, 0.4)
    material('glass', '#b9cdf0', 0.16, 0, 0.5, 0.82, ior=1.2)
    material('glass-violet', '#a78bfa', 0.2, 0, 0.5, 0.72, ior=1.2)
    material('glass-mint', '#7fe6c0', 0.2, 0, 0.5, 0.72, ior=1.2)
    material('glass-coral', '#ff8a72', 0.2, 0, 0.5, 0.72, ior=1.2)
    material('led', '#fff1dc', 0.4, emit=5.0)
    material('led-mint', '#7dffcf', 0.4, emit=3.2)
    material('led-coral', '#ff6a4c', 0.4, emit=2.6)

ROOT = None
def add(obj, mat, bevel=0.0, seg=5, smooth=True):
    obj.data.materials.clear(); obj.data.materials.append(M[mat])
    if bevel:
        b = obj.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40)
    if smooth and obj.type == 'MESH':
        for p in obj.data.polygons: p.use_smooth = True
        n = obj.modifiers.new('n', 'WEIGHTED_NORMAL'); n.keep_sharp = True
    obj.parent = ROOT
    return obj
def box(size, at, mat, bevel=0.06, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot); o = bpy.context.object
    o.scale = size; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return add(o, mat, min(bevel, min(size) * 0.49))
def slab(w, d, h, r, at, mat, bevel=0.04, rot=(0, 0, 0)):
    """A box whose vertical edges are rounded by r (a tile), then all edges softened by bevel."""
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for k in range(9):
            a = math.radians(a0 + 90 * k / 8); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return prism(pts, h, at, mat, bevel, rot)
def prism(pts, h, at, mat, bevel=0.03, rot=(0, 0, 0)):
    n = len(pts)
    v = [(x, y, -h / 2) for x, y in pts] + [(x, y, h / 2) for x, y in pts]
    f = [tuple(reversed(range(n))), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new('p'); me.from_pydata(v, [], f); me.update()
    o = bpy.data.objects.new('p', me); bpy.context.collection.objects.link(o); o.location = at; o.rotation_euler = rot
    return add(o, mat, bevel, 4)
def cyl(r, h, at, mat, bevel=0.05, rot=(0, 0, 0), verts=96):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=at, rotation=rot)
    return add(bpy.context.object, mat, bevel)
def ball(r, at, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r, location=at)
    return add(bpy.context.object, mat)
def ring(R, r, at, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=96, minor_segments=24, location=at, rotation=rot)
    return add(bpy.context.object, mat)
def tube(points, r, mat, cyclic=False, smooth=False):
    cu = bpy.data.curves.new('t', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 8; cu.use_fill_caps = True
    if smooth:
        s = cu.splines.new('BEZIER'); s.bezier_points.add(len(points) - 1)
        for p, c in zip(s.bezier_points, points): p.co = c; p.handle_left_type = p.handle_right_type = 'AUTO'
    else:
        s = cu.splines.new('POLY'); s.points.add(len(points) - 1)
        for p, c in zip(s.points, points): p.co = (*c, 1)
    s.use_cyclic_u = cyclic
    o = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(o); cu.materials.append(M[mat]); o.parent = ROOT
    for p in points if not smooth and not cyclic else []: ball(r, p, mat)
    return o
F = (math.radians(90), 0, 0)  # stand a flat piece up, facing the front (-Y)

def code_mark(at, s, mat, t=0.07):
    """</> on the front plane."""
    x, y, z = at
    tube([(x - .26 * s, y, z + .26 * s), (x - .52 * s, y, z), (x - .26 * s, y, z - .26 * s)], t * s, mat)
    tube([(x + .26 * s, y, z + .26 * s), (x + .52 * s, y, z), (x + .26 * s, y, z - .26 * s)], t * s, mat)
    tube([(x + .1 * s, y, z + .34 * s), (x - .1 * s, y, z - .34 * s)], t * s, mat)

# ---- the miniatures (about 2.4 units across, standing on z = 0) ----
def web_app():
    slab(2.5, 1.9, .34, .24, (0, 0, .98), 'glass', .05, F)
    slab(2.5, .52, .36, .2, (0, -.01, 1.68), 'graphite', .05, F)
    for i, m in enumerate(('coral', 'amber', 'mint')): ball(.085, (-.95 + i * .27, -.2, 1.68), m)
    code_mark((0, -.24, .86), 1.12, 'ivory', .075)
def mobile_app():
    slab(1.28, 2.4, .26, .27, (0, 0, 1.22), 'graphite', .06, F); slab(1.1, 2.18, .06, .2, (0, -.13, 1.22), 'glass', .02, F)
    slab(.8, .52, .1, .1, (0, -.2, 1.74), 'coral', .03, F); slab(.8, .16, .08, .07, (0, -.19, 1.24), 'ivory', .03, F); slab(.8, .16, .08, .07, (0, -.19, .97), 'ivory-dim', .03, F)
    slab(.36, .06, .06, .028, (0, -.18, .42), 'ivory', .02, F)
def rack(z, top=False, w=1.95, d=1.55, h=.5, leds='led'):
    slab(w, d, h, .2, (0, 0, z + h / 2), 'graphite', .055)
    slab(w * .98, d * .98, .05, .19, (0, 0, z + h + .012), 'graphite-dark', .015)
    for i in range(5): box((.045, .03, .2), (-w / 2 + .32 + i * .12, -d / 2 - .002, z + h / 2), 'slot', .015)
    for i in (0, 1): ball(.055, (w / 2 - .5 + i * .2, -d / 2 - .012, z + h / 2), leds)
    for i in range(4): box((.03, .05, .2), (w / 2 + .002, -d / 2 + .5 + i * .16, z + h / 2), 'slot', .01)
def backend_api():
    for i in range(3): rack(i * .62)
    slab(1.97, 1.57, .2, .2, (0, 0, 1.94), 'coral', .05)
def server():
    for i in range(4): rack(i * .56, h=.46)
def database(a='mint', b='steel', led='led-mint'):
    for i in range(3):
        cyl(.98, .48, (0, 0, .26 + i * .62), b, .07); cyl(.9, .16, (0, 0, .57 + i * .62), a + '-deep' if a in ('mint', 'coral') else a, .02)
    cyl(1.0, .12, (0, 0, 1.86), a, .05)
    for i in range(3):
        for k in (0, 1): ball(.045, (.3 + k * .19, -.965 + .06 * k, .26 + i * .62), led)
def cache():
    cyl(.95, .4, (0, 0, .22), 'graphite', .07); cyl(.88, .1, (0, 0, .46), 'led-coral', .02); cyl(.95, .4, (0, 0, .74), 'graphite', .07); cyl(.96, .1, (0, 0, .99), 'coral', .04)
    prism([(.12, .62), (-.34, -.08), (-.03, -.08), (-.12, -.62), (.36, .1), (.04, .1)], .2, (0, -.1, 1.72), 'amber', .035, F)
def worker():
    slab(1.75, 1.75, .3, .16, (0, 0, .5), 'mint-deep', .05); slab(1.05, 1.05, .22, .1, (0, 0, .74), 'ivory', .05); slab(.62, .62, .04, .06, (0, 0, .865), 'graphite-light', .01)
    for i in range(4):
        p = -.57 + i * .38
        for s in (-1, 1): box((.16, .34, .12), (p, s * 1.0, .42), 'steel', .04); box((.34, .16, .12), (s * 1.0, p, .42), 'steel', .04)
def message_queue():
    slab(2.6, 1.0, .2, .16, (0, 0, .12), 'graphite', .05)
    for s in (-1, 1): box((2.5, .09, .2), (0, s * .45, .3), 'graphite-light', .035)
    for i, m in enumerate(('ivory', 'coral', 'ivory')):
        x = -.82 + i * .82; slab(.62, .56, .44, .09, (x, 0, .5), m, .04)
        tube([(x - .24, -.02 - .27, .66), (x, -.02 - .27, .48), (x + .24, -.02 - .27, .66)], .022, 'graphite-dark')
def external_api():
    slab(1.8, 1.8, .5, .3, (0, 0, 1.0), 'glass-violet', .08, F)
    tube([(-.36, -.34, 1.0), (.4, -.34, 1.36)], .055, 'ivory'); tube([(-.36, -.34, 1.0), (.4, -.34, .64)], .055, 'ivory')
    ball(.2, (-.4, -.34, 1.0), 'ivory'); ball(.17, (.42, -.34, 1.37), 'violet'); ball(.17, (.42, -.34, .63), 'violet')
def git_repository():
    slab(1.8, 1.8, .5, .3, (0, 0, 1.0), 'graphite', .08, F)
    tube([(-.3, -.34, .6), (-.3, -.34, 1.42)], .06, 'ivory'); tube([(.36, -.34, 1.3), (.34, -.34, 1.02), (.1, -.34, .9), (-.3, -.34, .84)], .06, 'coral', smooth=True)
    ball(.17, (-.3, -.34, .56), 'ivory'); ball(.17, (-.3, -.34, 1.44), 'ivory'); ball(.17, (.36, -.34, 1.36), 'coral')
def star(at, s, mat):
    pts = []
    for i in range(48):
        a = 2 * math.pi * i / 48; r = s * (.34 + .66 * abs(math.cos(2 * a)) ** 5); pts.append((r * math.cos(a), r * math.sin(a)))
    prism(pts, .24 * max(s, .5), at, mat, .035, F)
def ai_service():
    slab(1.85, 1.85, .46, .34, (0, .05, 1.0), 'glass-violet', .08, F); star((-.12, -.28, .94), .66, 'ivory'); star((.5, -.3, 1.52), .3, 'coral')
def cloud():
    for r, x, z, y in ((.62, -.62, .66, 0), (.82, .12, .95, .04), (.55, .82, .62, 0)): ball(r, (x, y, z), 'ivory')
    slab(2.35, .95, .72, .4, (.08, 0, .42), 'ivory', .3); tube([(.1, -.92, .34), (.1, -.92, .92)], .055, 'coral'); tube([(-.14, -.92, .7), (.1, -.92, .94), (.34, -.92, .7)], .055, 'coral')
def authentication():
    pts = [(0, 1.05)] + [(.86 * math.sin(t) if False else x, y) for t, x, y in ((0, .42, .9), (0, .88, .8), (0, .88, .1), (0, .72, -.42), (0, .38, -.8), (0, 0, -1.02), (0, -.38, -.8), (0, -.72, -.42), (0, -.88, .1), (0, -.88, .8), (0, -.42, .9))]
    prism(list(reversed(pts)), .4, (0, .06, 1.1), 'graphite', .08, F); prism([(x * .8, y * .8) for x, y in reversed(pts)], .12, (0, -.17, 1.1), 'glass-coral', .03, F)
    cyl(.2, .14, (0, -.28, 1.24), 'ivory', .03, F); prism([(-.09, .2), (-.15, -.36), (.15, -.36), (.09, .2)], .14, (0, -.28, 1.02), 'ivory', .02, F)
def file_storage():
    slab(1.9, 1.15, .42, .1, (0, 0, .22), 'graphite', .05)
    slab(1.9, 1.3, .1, .14, (0, .42, .92), 'coral-deep', .035, F); slab(.72, .3, .1, .1, (-.55, .42, 1.6), 'coral-deep', .035, F)
    for i, (m, z) in enumerate((('ivory', 1.14), ('ivory-dim', 1.04))): slab(1.55, 1.25, .05, .08, (.05, .2 - i * .18, z), m, .015, F)
    slab(1.95, 1.05, .12, .14, (0, -.34, .8), 'coral', .045, (math.radians(76), 0, 0))
def iso_cube(s, at, mat): slab(s, s, s, .14 * s, (at[0], at[1], at[2] + s / 2), mat, .07 * s)
def module():
    iso_cube(.92, (-.5, .5, 0), 'graphite'); iso_cube(.92, (.5, .5, 0), 'graphite-light'); iso_cube(.92, (-.5, -.5, 0), 'graphite-light'); iso_cube(.92, (.5, -.5, 0), 'graphite'); iso_cube(.92, (0, 0, .98), 'coral')
def component():
    slab(1.75, 1.45, 1.35, .22, (.12, 0, .72), 'graphite', .08); slab(1.77, 1.47, .16, .22, (.12, 0, 1.44), 'coral', .05)
    for z in (.42, .98): box((.62, .5, .26), (-.8, -.42, z), 'ivory', .06)
def source_code():
    slab(1.7, 2.15, .14, .16, (.2, .22, 1.16), 'graphite', .04, F); slab(1.7, 2.15, .14, .16, (0, 0, 1.1), 'ivory', .04, F)
    code_mark((0, -.13, 1.32), 1.0, 'coral', .08)
    for i, w in enumerate((1.0, .7)): slab(w, .1, .05, .045, (-.55 + w / 2, -.09, .62 - i * .24), 'graphite-light', .015, F)
def book_page(side, lift=0.0, mat='ivory', w=1.42, d=1.9, t=.035, z=0.0):
    n, v, f = 18, [], []
    for i in range(n + 1):
        u = i / n; x = side * u * w; zz = z + .34 * math.sin(math.pi * min(1, u * 1.02) ** .62) * (1 - .32 * u) + lift * u
        v += [(x, -d / 2, zz), (x, d / 2, zz)]
    for i in range(n): f.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) if side > 0 else (2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    me = bpy.data.meshes.new('pg'); me.from_pydata(v, [], f); me.update(); o = bpy.data.objects.new('pg', me); bpy.context.collection.objects.link(o)
    s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = t; s.offset = -1
    for p in me.polygons: p.use_smooth = True
    me.materials.append(M[mat]); o.parent = ROOT
    return lambda u: z + .34 * math.sin(math.pi * min(1, u * 1.02) ** .62) * (1 - .32 * u) + lift * u
def book(big=True):
    """An open book leaning towards the reader; its right page carries </>."""
    slab(3.1, 2.12, .1, .12, (0, 0, .02), 'graphite', .04); slab(3.16, 2.18, .05, .13, (0, 0, -.04), 'coral', .02)
    for i in range(5):
        for s in (-1, 1): h = book_page(s, .015 * i, 'ivory-dim' if i < 4 else 'ivory', 1.42 - .012 * i, 1.94 - .012 * i, .03, .07 + i * .036)
    top = h
    for i, w in enumerate((.92, .78, .88, .6, .8)):
        y = .62 - i * .27; a = -1.2; tube([(a + w * k / 8, y, top(-(a + w * k / 8) / 1.42) + .012) for k in range(9)], .024, 'graphite-light')
    c = [(-.27, .3), (-.52, 0), (-.27, -.3)], [(.27, .3), (.52, 0), (.27, -.3)], [(.09, .4), (-.09, -.4)]
    for line in c: 
        pts = [(x + .74, y, top((x + .74) / 1.42) + .045) for x, y in line]; tube(pts, .062, 'coral')
    prism([(-.12, .5), (-.12, -.42), (0, -.3), (.12, -.42), (.12, .5)], .03, (.34, -1.24, .02), 'coral', .008, (math.radians(24), 0, 0))
def documentation():
    book()
    ROOT.rotation_euler = (math.radians(26), 0, math.radians(-4)); ROOT.location = (0, 0, .62)  # propped up, as on a stand
def learning_path():
    slab(2.4, 1.9, .24, .24, (0, 0, .12), 'graphite', .05)
    tube([(-.86, -.6, .28), (-.2, -.62, .28), (.3, -.2, .28), (-.3, .2, .28), (.1, .56, .28), (.62, .46, .28)], .05, 'ivory', smooth=True)
    for x, y, m in ((-.86, -.6, 'mint'), (.24, -.3, 'mint'), (-.24, .16, 'ivory')): cyl(.17, .12, (x, y, .32), m, .03)
    cyl(.035, 1.35, (.66, .46, .95), 'steel', .01); prism([(0, .28), (.74, .02), (0, -.26)], .07, (.68, .46, 1.36), 'coral', .02, F)
def timeline():
    cyl(1.0, .42, (0, 0, 1.08), 'coral-deep', .1, F); ring(1.0, .085, (0, -.2, 1.08), 'coral', F); cyl(.86, .06, (0, -.22, 1.08), 'ivory', .02, F)
    for i in range(12):
        a = math.radians(30 * i); big = i % 3 == 0; tube([(math.sin(a) * (.62 if big else .7), -.265, 1.08 + math.cos(a) * (.62 if big else .7)), (math.sin(a) * .77, -.265, 1.08 + math.cos(a) * .77)], .022 if big else .013, 'graphite')
    tube([(0, -.29, 1.08), (.3, -.29, 1.36)], .036, 'graphite-dark'); tube([(0, -.31, 1.08), (-.02, -.31, 1.62)], .028, 'coral'); ball(.07, (0, -.32, 1.08), 'graphite-dark')
    cyl(.13, .22, (0, 0, 2.22), 'steel', .03); cyl(.23, .16, (0, 0, 2.38), 'coral', .04); cyl(.1, .24, (.74, 0, 1.86), 'steel', .03, (0, math.radians(45), 0))
def email():
    slab(2.3, 1.55, .36, .2, (0, 0, .9), 'ivory', .06, F); tube([(-.98, -.23, 1.46), (0, -.23, .84), (.98, -.23, 1.46)], .045, 'coral')
def payment():
    slab(2.3, 1.45, .14, .18, (.12, .32, 1.16), 'graphite', .04, (math.radians(90), math.radians(-7), 0)); slab(2.3, 1.45, .16, .18, (0, 0, .92), 'glass-violet', .04, F)
    box((2.26, .05, .24), (0, -.09, 1.26), 'graphite-dark', .02); slab(.42, .32, .06, .07, (-.72, -.11, .72), 'amber', .02, F); slab(.7, .1, .05, .045, (.56, -.1, .58), 'ivory', .015, F)

# ---- the moments of a journey: what a step does, not where it is ----
def arrow_head(at, s, mat, ang=0.0, t=.2):
    c, n = math.cos(ang), math.sin(ang)
    prism([(x * c - y * n, x * n + y * c) for x, y in ((.62 * s, 0), (-.3 * s, .5 * s), (-.3 * s, -.5 * s))], t, at, mat, .05, F)
def click():
    """A button on a page, and the pointer that presses it."""
    slab(2.5, 1.7, .22, .24, (0, .16, 1.0), 'graphite', .05, F); slab(1.86, .74, .34, .33, (0, -.08, 1.06), 'coral', .08, F); slab(.92, .13, .06, .06, (0, -.27, 1.06), 'ivory', .02, F)
    p = [(0, 0), (0, -1.12), (.27, -.86), (.45, -1.26), (.65, -1.17), (.47, -.78), (.84, -.76)]
    prism([(x * 1.02, y * 1.02) for x, y in p], .2, (.42, -.62, 1.0), 'ivory', .045, F)
def page_open():
    """A page as it opens: nobody presses anything, it starts by itself."""
    slab(2.5, 1.9, .34, .24, (0, 0, .98), 'glass', .05, F); slab(2.5, .52, .36, .2, (0, -.01, 1.68), 'graphite', .05, F)
    for i, m in enumerate(('coral', 'amber', 'mint')): ball(.085, (-.95 + i * .27, -.2, 1.68), m)
    tube([(.44 * math.cos(math.radians(a)), -.26, .8 + .44 * math.sin(math.radians(a))) for a in range(110, 396, 6)], .085, 'coral'); arrow_head((.4, -.26, 1.06), .36, 'coral', math.radians(112), .2)
def request():
    """An envelope of data on its way: it leads to the right, as every line on the stage does."""
    slab(1.7, 1.2, .4, .18, (.3, 0, 1.0), 'ivory', .07, F); tube([(-.4, -.25, 1.42), (.3, -.25, .94), (1.0, -.25, 1.42)], .05, 'coral')
    for z, w in ((1.4, .5), (1.0, .8), (.6, .5)): slab(w, .13, .13, .06, (-.86 - w / 2 + .2, 0, z), 'coral', .04, F)
def intake():
    """The server's door: a tray that takes what comes in."""
    rack(0, h=.5); slab(1.97, 1.57, .14, .2, (0, 0, .6), 'coral', .05)
    slab(1.15, .8, .1, .1, (0, .06, 1.02), 'ivory', .04, (math.radians(12), 0, 0)); tube([(0, .0, 2.3), (0, .0, 1.66)], .11, 'mint'); prism([(-.36, .1), (.36, .1), (0, -.38)], .22, (0, 0, 1.6), 'mint', .05, F)
def gear(R, r, n, h, at, mat, hub):
    pts = []
    for i in range(n):
        for a, q in ((-.27, r), (-.17, R), (.17, R), (.27, r)):
            t = 2 * math.pi * (i + a) / n; pts.append((q * math.cos(t), q * math.sin(t)))
    prism(pts, h, at, mat, .045, F); cyl(r * .5, h * 1.16, at, hub, .04, F); cyl(r * .24, h * 1.3, at, 'slot', .02, F)
def gears():
    """The work itself."""
    gear(1.0, .78, 10, .42, (-.24, 0, 1.16), 'coral', 'ivory'); gear(.62, .46, 8, .42, (1.12, -.02, .62), 'graphite-light', 'ivory')
def hub():
    """One part that hands the work to others."""
    slab(1.1, 1.1, .5, .24, (-.62, 0, 1.0), 'coral', .08, F)
    for z, m in ((1.72, 'ivory'), (1.0, 'graphite-light'), (.28, 'ivory')):
        tube([(-.1, -.02, 1.0), (.3, -.02, 1.0), (.42, -.02, z), (.7, -.02, z)], .055, 'steel', smooth=False); slab(.62, .5, .42, .13, (1.0, 0, z), m, .06, F)
def callback():
    """Handed over, and called when it is needed: a loop that comes back."""
    pts = [(.86 * math.cos(math.radians(a)), 0, 1.05 + .86 * math.sin(math.radians(a))) for a in range(-40, 236, 6)]
    tube(pts, .13, 'violet', smooth=False); arrow_head((.7, 0, .42), .62, 'violet', math.radians(-118), .3); slab(.72, .72, .4, .16, (0, 0, 1.05), 'ivory', .06, F)
def later():
    """Runs on its own time."""
    cyl(.92, .3, (0, 0, 1.0), 'graphite', .08, F); cyl(.78, .06, (0, -.16, 1.0), 'ivory', .02, F); tube([(0, -.24, 1.0), (0, -.24, 1.5)], .045, 'graphite-dark'); tube([(0, -.24, 1.0), (.32, -.24, .86)], .045, 'amber'); ball(.07, (0, -.24, 1.0), 'graphite-dark')
    for i in range(3): ball(.12, (1.2 + i * .32, 0, .3), 'amber')
def unknown():
    """The code does not say what is here: an empty case, never a guess."""
    slab(1.8, 1.8, .5, .3, (0, 0, 1.0), 'glass', .08, F)
    pts = [(-.34, 1.32), (-.24, 1.56), (0, 1.66), (.26, 1.56), (.34, 1.32), (.24, 1.1), (.04, .98), (0, .76)]
    tube([(x, -.32, z) for x, z in pts], .075, 'amber', smooth=True); ball(.1, (0, -.32, .48), 'amber')
def answer():
    """The end of the way: the question, answered and checked."""
    slab(1.8, 2.2, .16, .18, (-.1, .1, 1.12), 'ivory', .05, F); slab(.8, .24, .16, .1, (-.1, .0, 2.2), 'graphite', .05, F)
    for z in (1.72, 1.36, 1.0): slab(1.06, .11, .05, .05, (-.16, -.02, z), 'graphite-light', .015, F)
    cyl(.56, .22, (.74, -.2, .56), 'mint', .07, F); tube([(.48, -.36, .56), (.68, -.36, .36), (1.02, -.36, .78)], .075, 'ivory')

ASSETS = {f.__name__.replace('_', '-'): f for f in (web_app, mobile_app, backend_api, server, database, cache, worker, message_queue, external_api, git_repository, ai_service, cloud, authentication, file_storage, module, component, source_code, documentation, learning_path, timeline, email, payment,
    click, page_open, request, intake, gears, hub, callback, later, unknown, answer)}
#: Seen from higher up, so what lies flat reads.
HIGH = {'documentation': 34, 'learning-path': 40, 'message-queue': 34, 'worker': 40}
WIDTH = {'documentation': 896}

def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials()
    s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles
    c.samples = SAMPLES; c.use_denoising = True; c.max_bounces = 10; c.transmission_bounces = 8; c.film_transparent_glass = True; c.film_transparent_roughness = 0.0; c.caustics_refractive = False; c.caustics_reflective = False
    s.render.film_transparent = True; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'; s.view_settings.look = 'None'; s.view_settings.exposure = 0.0
    p = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA'):
        try:
            p.compute_device_type = kind; p.get_devices()
            if any(d.type == kind for d in p.devices):
                for d in p.devices: d.use = d.type == kind
                c.device = 'GPU'; break
        except TypeError: pass
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = lin('#aeb6c8'); w.node_tree.nodes['Background'].inputs[1].default_value = .42
    def area(at, size, power, color, target=(0, 0, .9), shine=True):
        l = bpy.data.lights.new('l', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power; l.color = lin(color)[:3]
        o = bpy.data.objects.new('l', l); bpy.context.collection.objects.link(o); o.location = at; o.visible_glossy = shine
        from mathutils import Vector
        o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    area((-3.4, -3.6, 5.6), 3.2, 430, '#fff4e8'); area((4.6, -1.2, 2.6), 2.4, 130, '#ffb7a4'); area((-2.0, 4.6, 3.6), 3.0, 170, '#c9d8ff', shine=False); area((0.6, -5.2, 1.4), 2.6, 70, '#ffffff')
    global ROOT
    ROOT = bpy.data.objects.new('root', None); bpy.context.collection.objects.link(ROOT)
    return s

def render(name):
    s = scene(); ASSETS[name]()
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, -.07)); floor = bpy.context.object; floor.is_shadow_catcher = True; floor.visible_glossy = False
    bpy.context.view_layer.update()
    from mathutils import Vector, Euler
    el, az = math.radians(HIGH.get(name, 24)), math.radians(33)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); s.camera = cam
    cam.data.type = 'ORTHO'; cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); q = cam.rotation_euler.to_matrix().transposed()
    # Frame every object alike: its projected bounds, with room for the shadow.
    deps = bpy.context.evaluated_depsgraph_get(); xs, ys = [], []
    for o in ROOT.children_recursive:
        e = o.evaluated_get(deps)
        if o.type not in ('MESH', 'CURVE'): continue
        me = e.to_mesh()  # a curve's bound box is not its drawn extent
        for vert in me.vertices:
            v = q @ (e.matrix_world @ vert.co); xs.append(v.x); ys.append(v.y)
        e.to_mesh_clear()
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2; span = max(max(xs) - min(xs), max(ys) - min(ys)) * 1.14
    cam.data.ortho_scale = span; centre = cam.rotation_euler.to_matrix() @ Vector((cx, cy - span * .02, 0)); cam.location = centre + d * 20
    px = WIDTH.get(name, SIZE); s.render.resolution_x = s.render.resolution_y = px
    png = os.path.join(OUT, name + '.png'); s.render.filepath = png; bpy.ops.render.render(write_still=True)
    from PIL import Image
    im = Image.open(png).convert('RGBA'); im.save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=88, method=6); os.remove(png)
    print('rendered', name, flush=True)

for n in ASSETS:
    if not ONLY or n in ONLY: render(n)
