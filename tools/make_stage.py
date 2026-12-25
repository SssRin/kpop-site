"""stage.glb をBlenderで作るスクリプト。
使い方: pip install bpy のあと  python tools/make_stage.py stage.glb [preview.png]
単位はメートル。x=左右、y=奥（舞台前端が0、客席は -y）、z=高さ。glTF では客席側が +z になる。"""
import math, sys
import bpy, bmesh
from mathutils import Matrix, Vector as V

OUT = sys.argv[1] if len(sys.argv) > 1 else 'stage.glb'
PREVIEW = sys.argv[2] if len(sys.argv) > 2 else None
W, D, DECK, TRUSS = 32, 10, 1.9, 14.5
FPS, FRAMES = 24, 96                      # 4秒 = 8拍のループ

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps, scene.frame_start, scene.frame_end = FPS, 0, FRAMES
lin = lambda h: tuple((c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4)
                      for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))
ACCENT, PALE, BLACK = lin('#ff5a36'), lin('#ffe9e2'), (0, 0, 0)


def material(name, base, emit=BLACK, strength=1.0, rough=.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Emission Color'].default_value = (*emit, 1)
    b.inputs['Emission Strength'].default_value = strength if any(emit) else 0
    m.use_backface_culling = True
    return m


dim = lambda k: tuple(c * k for c in ACCENT)
M_BODY = material('Stage_Black', lin('#1b191c'), (.007, .007, .008))
M_DECK = material('Deck', lin('#2a1a16'), dim(.07), rough=.5)
M_TRUSS = material('Truss', lin('#39383c'), (.035, .035, .038))
M_SCREEN = material('Screen_Accent', BLACK, dim(.42))
M_BAR = material('Screen_Light', BLACK, PALE)
M_LAMP = material('Lamp', BLACK, PALE)
M_LINE = material('Edge_Line', BLACK, ACCENT)
M_MAN = material('Silhouette', (.002, .002, .002), rough=1)

# 光の筋: 頂点カラーの透明度で下へ行くほど消える
M_BEAM = material('Beam', BLACK, ACCENT)
M_BEAM.use_backface_culling = False
nt = M_BEAM.node_tree
attr = nt.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Color'
bsdf = nt.nodes['Principled BSDF']
nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(attr.outputs['Alpha'], bsdf.inputs['Alpha'])
M_BEAM.surface_render_method = 'BLENDED'


def obj(name, bm, *mats, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def box(bm, x0, x1, y0, y1, z0, z1, mat=0):
    v = [bm.verts.new((x, y, z)) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    for f in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([v[i] for i in f]).material_index = mat


def panel(bm, x0, x1, z0, z1, y, mat=0):  # 客席を向く平らな板
    return bm.faces.new([bm.verts.new(p) for p in ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1))]), mat


def rod(bm, a, b, r):                    # 三角断面の細い棒
    a, b = V(a), V(b)
    d = (b - a).normalized()
    s = d.orthogonal().normalized()
    t = d.cross(s)
    ring = [[bm.verts.new(p + (s * math.cos(k) + t * math.sin(k)) * r) for k in (0, 2.0944, 4.1888)] for p in (a, b)]
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new((ring[0][i], ring[0][j], ring[1][j], ring[1][i]))


# ---------- 舞台 ----------
bm = bmesh.new()
box(bm, -W / 2, W / 2, 0, D, 0, DECK)
bm.normal_update()
for f in bm.faces:
    f.material_index = 1 if f.normal.z > .5 else 0
obj('Stage', bm, M_BODY, M_DECK)
bm = bmesh.new()
box(bm, -W / 2, W / 2, -.03, .05, DECK - .12, DECK + .02)
obj('Stage_Edge', bm, M_LINE)

# ---------- スクリーン（枠・画面・映像の影） ----------
def screen(name, cx, w, z0, h, y, bust=False):
    bm = bmesh.new()
    x0, x1 = cx - w / 2, cx + w / 2
    box(bm, x0 - .3, x1 + .3, y + .02, y + .4, z0 - .3, z0 + h + .3)
    panel(bm, x0, x1, z0, z0 + h, y)[0].material_index = 1
    if bust:                              # 匿名の胸像シルエット
        head = [bm.verts.new((cx + 1.2 * math.sin(a), y - .03, z0 + h * .62 + 1.5 * math.cos(a)))
                for a in (-i / 20 * math.tau for i in range(20))]
        pts = [(-2.9, 0), (2.9, 0), (2.75, 1.0), (2.2, 1.75), (1.2, 2.15), (.55, 2.4), (.5, 3.2), (-.5, 3.2),
               (-.55, 2.4), (-1.2, 2.15), (-2.2, 1.75), (-2.75, 1.0)]
        for f in (bm.faces.new(head), bm.faces.new([bm.verts.new((cx + x, y - .02, z0 + z)) for x, z in pts])):
            f.normal_update()
            if f.normal.y > 0:
                f.normal_flip()
            f.material_index = 2
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return obj(name, bm, M_BODY, M_SCREEN, M_MAN)


screen('Screen_Main', 0, 29, 2.2, 10.5, 9.4)
screen('Screen_Left', -23, 10, 5, 7, 7, True)
screen('Screen_Right', 23, 10, 5, 7, 7, True)

# 音の波形バー: 1つのメッシュを変形させて動かす
def bars(k):
    out = []
    for i in range(20):
        d = 1 - abs(i - 9.5) / 10
        out.append((1.3 + 6.6 * d * (.62 + .38 * math.sin(k * 2.1 + i * 1.7))) / 2)
    return out


bm = bmesh.new()
for i, h in enumerate(bars(0)):
    x = -14.5 + i * 1.45
    panel(bm, x + .22, x + 1.23, 7.4 - h, 7.4 + h, 9.32)
wave = obj('Screen_Wave', bm, M_BAR)
wave.shape_key_add(name='Basis')
for n in (1, 2, 3):
    key = wave.shape_key_add(name=f'Wave{n}')
    for i, h in enumerate(bars(n)):
        for j, s in enumerate((-1, -1, 1, 1)):
            key.data[i * 4 + j].co.z = 7.4 + s * h
    for f in range(0, FRAMES + 1, 6):     # 1/4拍ごとに形を渡り歩く
        key.value = 1 if (f // 6 * 3 + f // 24) % 4 == n and f % FRAMES else 0
        key.keyframe_insert('value', frame=f)

# ---------- 照明の骨組み ----------
bm = bmesh.new()
def truss(a, b, u, v, s=.3):
    a, b = V(a), V(b)
    n = round((b - a).length / 1.6)
    c = [(u * i + v * j) * s for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for k in range(4):
        rod(bm, a + c[k], b + c[k], .055)
        for i in range(n):
            p, q = a.lerp(b, i / n), a.lerp(b, (i + 1) / n)
            m = (k + 1) % 4
            rod(bm, p + c[k if i % 2 else m], q + c[m if i % 2 else k], .028)


X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
truss((-16.2, 1, TRUSS), (16.2, 1, TRUSS), Y, Z)
for s in (-1, 1):
    truss((s * 16.5, 1, 0), (s * 16.5, 1, TRUSS + .3), X, Y)
obj('Truss', bm, M_TRUSS)

# ---------- ライト11台（同じ形を使い回す） ----------
bm = bmesh.new()
rings = [(.0, .13), (-.12, .2), (-.5, .24)]
vs = [[bm.verts.new((r * math.cos(k * math.tau / 10), r * math.sin(k * math.tau / 10), z)) for k in range(10)] for z, r in rings]
bm.faces.new(vs[0])
for a, b in zip(vs, vs[1:]):
    for k in range(10):
        bm.faces.new((a[k], b[k], b[(k + 1) % 10], a[(k + 1) % 10]))
bm.faces.new(vs[-1][::-1]).material_index = 1
head = obj('Light_01', bm, M_TRUSS, M_LAMP)

LEN = 14.5
bm = bmesh.new()
col = bm.loops.layers.float_color.new('Color')
levels = [(-.52, .2, .55), (-3.5, .42, .26), (-8, .8, .1), (-LEN, 1.35, 0)]
vs = [[bm.verts.new((r * math.cos(k * math.tau / 12), r * math.sin(k * math.tau / 12), z)) for k in range(12)] for z, r, _ in levels]
for i in range(3):
    for k in range(12):
        f = bm.faces.new((vs[i][k], vs[i + 1][k], vs[i + 1][(k + 1) % 12], vs[i][(k + 1) % 12]))
        f.smooth = True
        for l, a in zip(f.loops, (levels[i][2], levels[i + 1][2], levels[i + 1][2], levels[i][2])):
            l[col] = (0, 0, 0, a)
beam = obj('Beam_01', bm, M_BEAM)

for i in range(11):
    h, b = (head, beam) if i == 0 else (head.copy(), beam.copy())
    if i:
        scene.collection.objects.link(h)
        scene.collection.objects.link(b)
    h.name, b.name = f'Light_{i + 1:02}', f'Beam_{i + 1:02}'
    b.parent = h
    h.location = (-14 + i * 2.8, 1, TRUSS - .35)
    for f in range(0, FRAMES + 1, 12):
        t = f / FRAMES * math.tau
        h.rotation_euler = (.22 + .12 * math.cos(t + i * .8),
                            .30 * math.sin(t + i * math.pi / 2) - (-14 + i * 2.8) * -.016, 0)
        h.keyframe_insert('rotation_euler', frame=f)

# ---------- 演者 ----------
SH, HIP, KNEE, UA, FA, TH, SHIN = 1.42, .92, .49, .27, .27, .43, .42
def rest():
    j = {'hips': V((0, 0, HIP)), 'waist': V((0, 0, 1.08)), 'neck': V((0, 0, 1.47)), 'top': V((0, 0, 1.76))}
    for n, s in (('L', 1), ('R', -1)):
        j['sh' + n] = V((s * .17, 0, SH))
        j['el' + n] = j['sh' + n] + V((s * .7, 0, -.714)) * UA
        j['ha' + n] = j['el' + n] + V((s * .7, 0, -.714)) * FA
        j['th' + n] = V((s * .09, 0, HIP - .02))
        j['kn' + n] = j['th' + n] + V((s * .12, 0, -.993)) * TH
        j['ft' + n] = j['kn' + n] + V((s * .12, 0, -.993)) * SHIN
    return j


BONES = [('hips', 'hips', 'waist', None), ('chest', 'waist', 'neck', 'hips'), ('head', 'neck', 'top', 'chest')]
for n in 'LR':
    BONES += [('arm' + n, 'sh' + n, 'el' + n, 'chest'), ('fore' + n, 'el' + n, 'ha' + n, 'arm' + n),
              ('thigh' + n, 'th' + n, 'kn' + n, 'hips'), ('shin' + n, 'kn' + n, 'ft' + n, 'thigh' + n)]
REST = rest()


def seg_dist(p, a, b):
    d = b - a
    t = max(0, min(1, (p - a).dot(d) / d.length_squared))
    return (p - a - d * t).length


def body(name, hair, hem):
    """丸い部品を重ねて1つの滑らかな体にまとめる"""
    bm = bmesh.new()
    def blob(c, r, seg=14):
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2 + 2, radius=1,
                                  matrix=Matrix.Translation(c) @ Matrix.Diagonal((*r, 1)))
    def limb(a, b, r0, r1):
        n = max(2, int((b - a).length / .035))
        for i in range(n + 1):
            r = r0 + (r1 - r0) * i / n
            blob(a.lerp(b, i / n), (r, r, r), 10)
    j = REST
    blob((0, 0, 1.63), (.088, .1, .118))
    limb(V((0, 0, 1.40)), V((0, 0, 1.55)), .05, .046)
    blob((0, 0, 1.33), (.155, .092, .13)); blob((0, 0, 1.18), (.125, .08, .14))
    blob((0, 0, 1.05), (.12, .08, .12)); blob((0, 0, .95), (.145, .095, .1))
    for n, s in (('L', 1), ('R', -1)):
        limb(V((s * .06, 0, 1.43)), j['sh' + n], .05, .056)
        limb(j['sh' + n], j['el' + n], .054, .042); limb(j['el' + n], j['ha' + n], .042, .032)
        blob(j['ha' + n] + V((s * .035, 0, -.035)), (.042, .03, .05))
        limb(j['th' + n], j['kn' + n], .083, .058 + hem * .3); limb(j['kn' + n], j['ft' + n] + V((0, 0, .05)), .056 + hem * .3, .045 + hem)
        blob(j['ft' + n] + V((0, -.055, -.03)), (.048, .125, .045))
    if hair == 'long':
        blob((0, .02, 1.655), (.108, .118, .12)); blob((0, .06, 1.52), (.115, .07, .17)); blob((0, .075, 1.38), (.1, .05, .16))
    elif hair == 'bob':
        blob((0, .015, 1.64), (.122, .122, .13)); blob((0, .03, 1.57), (.125, .1, .08))
    elif hair == 'tail':
        blob((0, .01, 1.66), (.098, .112, .112)); blob((0, .15, 1.70), (.05, .055, .05)); limb(V((0, .17, 1.68)), V((0, .2, 1.42)), .042, .02)
    else:
        blob((0, .01, 1.665), (.102, .115, .11)); blob((.02, -.05, 1.73), (.075, .07, .045))
    o = obj(name, bm, M_MAN)
    bpy.context.view_layer.objects.active = o
    for typ, kw in (('REMESH', dict(mode='VOXEL', voxel_size=.016)), ('SMOOTH', dict(factor=.5, iterations=4)), ('DECIMATE', {})):
        m = o.modifiers.new(typ, typ)
        for k, v in kw.items():
            setattr(m, k, v)
        if typ == 'DECIMATE':
            m.ratio = min(1, 1500 / (len(o.data.polygons) * 2))
        bpy.ops.object.modifier_apply(modifier=m.name)
    me = o.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    groups = {b[0]: o.vertex_groups.new(name=b[0]) for b in BONES}
    for v in me.vertices:                 # 近い骨に付いて動くように重みを付ける
        p = v.co
        side = 'L' if p.x > 0 else 'R'
        near = []
        for b, a, c, _ in BONES:
            if b[-1] in 'LR' and b[-1] != side:
                continue
            if b == 'head' and p.z < 1.30 or b != 'head' and p.z > 1.56:
                continue
            near.append((seg_dist(p, j[a], j[c]) / (1.9 if b in ('hips', 'chest') else 1), b))
        near.sort()
        d0 = near[0][0] + .004
        w = [(b, (d0 / (d + .004)) ** 5) for d, b in near[:3]]
        s = sum(k for _, k in w)
        for b, k in w:
            if k / s > .02:
                groups[b].add([v.index], k / s, 'REPLACE')
    return o


def rig(name):
    arm = bpy.data.armatures.new(name)
    o = bpy.data.objects.new(name, arm)
    scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    for b, a, c, par in BONES:
        e = arm.edit_bones.new(b)
        e.head, e.tail = REST[a], REST[c]
        if par:
            e.parent = arm.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


def ik(a, c, l1, l2, pole):               # 肘・膝の位置を求める
    d = c - a
    n = max(.05, min(d.length, (l1 + l2) * .995))
    d = d.normalized()
    c = a + d * n
    x = (l1 * l1 - l2 * l2 + n * n) / (2 * n)
    side = (pole - d * pole.dot(d)).normalized()
    return a + d * x + side * math.sqrt(max(0, l1 * l1 - x * x)), c


# 振付（このサイト用のオリジナル）。1拍ごとの手の位置: 肩からの (横, 前, 上)。R は左右対称に扱う
UP, HI, OUT_, HP, FR, CH = (.12, .05, .5), (.33, .1, .38), (.5, .06, .03), (.1, .06, -.42), (.02, .42, .08), (-.1, .25, -.08)
MOVES = [(UP, HP), (HI, HP), (HP, UP), (HP, HI), (OUT_, CH), (CH, OUT_), (CH, CH), (HI, HI)]
ease = lambda t: t * t * (3 - 2 * t)


def pose(beat, mirror, power):
    i = int(beat) % 8
    t = ease(min(1, (beat % 1) * 1.7))    # 拍の前半で動き、後半で決める
    j = {}
    hit = math.sin(math.pi * (beat % 1))
    sway = math.sin(beat * math.pi / 2) * .1 * mirror
    hip = V((sway, 0, HIP - .055 - .05 * hit * power))
    yaw = math.sin(beat * math.pi / 2 + .6) * .28 * mirror
    tilt = math.cos(beat * math.pi / 2) * .09 * mirror
    r_h, r_c = Matrix.Rotation(yaw * .5, 3, 'Z'), Matrix.Rotation(yaw, 3, 'Z') @ Matrix.Rotation(tilt, 3, 'Y')
    j['hips'], j['waist'] = hip, hip + r_h @ (REST['waist'] - REST['hips'])
    up = lambda p: j['waist'] + r_c @ (p - REST['waist'])
    j['neck'] = up(REST['neck'])
    nod = Matrix.Rotation(yaw * .3 , 3, 'Z') @ Matrix.Rotation(-tilt * .6, 3, 'Y') @ Matrix.Rotation(.12 * hit, 3, 'X')
    j['top'] = j['neck'] + nod @ (REST['top'] - REST['neck'])
    for n, s in (('L', 1), ('R', -1)):
        k = 0 if s == mirror else 1
        a, b = V(MOVES[i - 1][k]), V(MOVES[i][k])
        h = a.lerp(b, t)
        j['sh' + n] = up(REST['sh' + n])
        target = j['sh' + n] + r_c @ V((s * h.x, -h.y, h.z))
        j['el' + n], j['ha' + n] = ik(j['sh' + n], target, UA, FA, V((s * .8, .35, -.5)))
        j['th' + n] = hip + r_h @ (REST['th' + n] - REST['hips'])
        step = max(0, math.sin(beat * math.pi / 2 + (0 if s == mirror else math.pi))) * power
        foot = V((s * (.19 + .05 * step), -.1 * step, .075 + .1 * step * hit))
        j['kn' + n], j['ft' + n] = ik(j['th' + n], foot, TH, SHIN, V((s * .15, -1, 0)))
    return j, {'hips': r_h, 'chest': r_c, 'head': nod}


SPOTS = [(0, 2.4, 'long', .03, 1, 1.0), (-3.6, 5, 'bob', .012, -1, .9), (3.6, 5, 'tail', .03, 1, .9),
         (-7.2, 3, 'short', .035, 1, 1.0), (7.2, 3, 'long', .012, -1, 1.0)]
for n, (x, y, hair, hem, mirror, power) in enumerate(SPOTS, 1):
    r = rig(f'Performer_{n}')
    m = body(f'Silhouette_{n}', hair, hem)
    m.parent = r
    m.modifiers.new('Armature', 'ARMATURE').object = r
    r.scale = [1.0 + (.03, 0, -.02, .05, .01)[n - 1]] * 3
    r.location = (x, y, DECK)
    for f in range(0, FRAMES + 1, 3):
        j, turn = pose(f / 12 % 8, mirror, power)
        mats = {}
        for b, a, c, par in BONES:
            bone = r.data.bones[b]
            spin = turn.get(b) or turn['chest' if b[:3] in ('arm', 'for') else 'hips']
            d0, d1 = spin @ (REST[c] - REST[a]), j[c] - j[a]
            rot = d0.rotation_difference(d1).to_matrix() @ spin @ bone.matrix_local.to_3x3()
            mat = Matrix.Translation(j[a]) @ rot.to_4x4()
            mats[b] = mat
            pb = r.pose.bones[b]
            kw = dict(parent_matrix=mats[par], parent_matrix_local=r.data.bones[par].matrix_local) if par else {}
            loc, q, _ = bone.convert_local_to_pose(mat, bone.matrix_local, invert=True, **kw).decompose()
            if f:
                q.make_compatible(pb.rotation_quaternion)
            pb.rotation_quaternion = q
            pb.keyframe_insert('rotation_quaternion', frame=f)
            if not par:
                pb.location = loc
                pb.keyframe_insert('location', frame=f)

# ---------- 書き出し ----------
bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=False,
    export_texcoords=False, export_materials='EXPORT', export_vertex_color='MATERIAL',
    export_animations=True, export_animation_mode='SCENE', export_anim_scene_split_object=False,
    export_frame_step=2, export_optimize_animation_size=True, export_morph_normal=False,
    export_skins=True, export_cameras=False, export_lights=False)
tris = sum(len(p.vertices) - 2 for o in scene.objects if o.type == 'MESH' for p in o.data.polygons)
print('triangles', tris)

if PREVIEW:
    bpy.ops.preferences.addon_enable(module='cycles')
    scene.render.engine = 'CYCLES'
    scene.cycles.samples, scene.cycles.use_denoising = 32, False
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.view_settings.view_transform = 'Standard'
    scene.world = bpy.data.worlds.new('w')
    scene.world.color = (.002, .002, .002)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    cam.data.lens = 30
    cam.location = (0, -30, 6)
    cam.rotation_euler = (V((0, 3, 7)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.frame_set(30)
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
