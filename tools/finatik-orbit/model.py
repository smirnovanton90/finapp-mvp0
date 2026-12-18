"""Generate Finatik's transparent turntable. Blender 4.3, Cycles CPU.
blender -b -t 8 -P model.py -- 0 143 720 18
"""
import bpy as b, sys, os
from math import sin,cos,pi,radians
from mathutils import Vector
args=sys.argv[sys.argv.index('--')+1:]
start,end,size,samples=map(int,args[:4])
output=args[4] if len(args)>4 else None
os.makedirs('/tmp/frames',exist_ok=True)
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES'
s.cycles.samples=samples
s.cycles.max_bounces=2
s.cycles.diffuse_bounces=1
s.cycles.glossy_bounces=2
s.cycles.use_denoising=False
s.cycles.use_adaptive_sampling=False
s.render.use_persistent_data=True
s.render.film_transparent=True
s.render.resolution_x=s.render.resolution_y=size
s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.compression=8
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - High Contrast'
s.world=b.data.worlds.new("Sky")
s.world.color=(.22,.1,.39)
def paint(name,c,rough=.3,metal=.08,glow=0):
    m=b.data.materials.new(name);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF').inputs
    p['Base Color'].default_value=(*c,1)
    p['Metallic'].default_value=metal
    p['Roughness'].default_value=rough
    p['Coat Weight'].default_value=.24
    p['Coat Roughness'].default_value=.19
    p['Emission Color'].default_value=(*c,1)
    p['Emission Strength'].default_value=glow
    return m
milk=paint('Porcelain',(.70,.49,.965),.3)
rim=paint('Iris',(.159,.004,.39),.29,.21)
rubber=paint('Violet',(.09,.012,.29),.39)
black=paint('Blackberry',(.035,.005,.052),.23)
white=paint('Pearl',(1,.95,.8),.24,0,1.3)
led=paint('Beacon',(1,.044,.012),.27,.13,.24)
chrome=paint('Titanium',(.45,.27,.87),.21,.66)
mint=paint('Mint',(.005,.55,.13),.23,.14,.25)
purple=paint('Lilac',(.44,.16,1),.25,.25,.25)
def finish(obj,mat):
    obj.data.materials.append(mat)
    if obj.type=='MESH':
        for p in obj.data.polygons:p.use_smooth=True
    return obj
def ball(p,r,m):
    b.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,location=p)
    o=finish(b.context.object,m);o.scale=r if isinstance(r,tuple) else (r,r,r)
    return o
def box(p,d,bev,m):
    b.ops.mesh.primitive_cube_add(size=1,location=p)
    o=b.context.object;o.scale=d
    b.ops.object.transform_apply(scale=True)
    mod=o.modifiers.new('Radius','BEVEL');mod.width=bev;mod.segments=12
    mod=o.modifiers.new('Normals','WEIGHTED_NORMAL');mod.keep_sharp=True
    return finish(o,m)
def line(pts,r,m,loop=False):
    data=b.data.curves.new('Moulding','CURVE');data.dimensions='3D'
    data.bevel_depth=r;data.bevel_resolution=6;data.use_fill_caps=True
    sp=data.splines.new('POLY');sp.points.add(len(pts)-1)
    for pt,xyz in zip(sp.points,pts):pt.co=(*xyz,1)
    sp.use_cyclic_u=loop
    o=b.data.objects.new('Trim',data);s.collection.objects.link(o)
    return finish(o,m)
def ring(cx,y,z,w,h,r,t,m,side=False):
    pts=[]
    for i,(dx,dz) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
        for j in range(19):
            a=pi*.5*(i+j/18);x=cx+dx*(w-r)+r*cos(a)
            pts.append((x,y,z+dz*(h-r)+r*sin(a)))
    return line(pts,t,m,True)
def drum(x,r,d,m):
    b.ops.mesh.primitive_cylinder_add(vertices=96,radius=r,depth=d,location=(x,0,-.055),rotation=(0,pi/2,0))
    o=finish(b.context.object,m);v=o.modifiers.new('Rim','BEVEL');v.width=min(d*.45,.09);v.segments=8
    o.modifiers.new('Normals','WEIGHTED_NORMAL')
box((0,0,0),(3.25,2.1,2.77),.928,milk)
ring(0,.14,0,1.615,1.376,.915,.017,chrome)
for k in [-1,1]:
    # Pads, outer shell, inset polished ring and LED
    for x,r,d,m in [(1.59,.531,.13,rubber),(1.665,.503,.075,chrome),(1.758,.485,.235,rim),(1.874,.368,.032,rubber),(1.89,.346,.044,purple),(1.917,.306,.045,rim)]:
        drum(k*x,r,d,m)
    ball((k*1.942,0,-.055),(.018,.089,.089),mint)
    x=k*.709
    ring(x,-1.092,.075,.558,.576,.322,.105,rim)
    line([(k*1.267,-1.089,.115),(k*1.32,-1.015,.115),(k*1.555,-.446,.115)],.072,rim)
    ball((k*.652,-1.061,.048),(.206,.076,.321),black)
    ball((k*.652-.059,-1.129,.176),(.05,.022,.063),white)
    ball((k*.652+.079,-1.128,-.044),(.023,.011,.024),white)
line([(-.128,-1.09,.154),(.128,-1.09,.154)],.089,rim)
smile=[(.222*cos(a*pi/32),-1.052,-.662-.095*sin(a*pi/32)) for a in range(33)]
line(smile,.053,black)
for i in [0,-1]:ball(smile[i],.053,black)
ball((0,0,1.36),(.24,.24,.082),chrome)
b.ops.mesh.primitive_cone_add(vertices=64,radius1=.174,radius2=.103,depth=.54,location=(0,0,1.635))
finish(b.context.object,rim)
ball((0,0,1.964),.275,led)
# Back plate, three stacked enamel tiles and vents
for i,m in enumerate([led,rim,mint]):
    z=-.208+.225*i
    pts=[(.51*cos(j*pi/2),1.088+.036*i,z+.285*sin(j*pi/2)) for j in range(4)]
    me=b.data.meshes.new('Tile');me.from_pydata(pts,[],[(3,2,1,0)])
    o=b.data.objects.new('Finatik',me);s.collection.objects.link(o);finish(o,m)
    a=o.modifiers.new('Enamel','SOLIDIFY');a.thickness=.06
    a=o.modifiers.new('Radius','BEVEL');a.width=.029;a.segments=6
    o.modifiers.new('Normals','WEIGHTED_NORMAL')
for j in range(-3,4):
    box((j*.111,1.043,-.773),(.048,.044,.133),.021,rubber)
def point(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def area(pos,power,col,size):
    b.ops.object.light_add(type='AREA',location=pos);o=b.context.object
    o.data.shape='DISK';o.data.energy=power;o.data.color=col;o.data.size=size
    point(o,(0,0,0))
area((-4,-5,6),660,(1,.84,.96),5)
area((4,-4,1),160,(.91,.54,1),4)
area((3,3,4),810,(.53,.32,1),3)
area((-3,2,2),500,(1,.4,.69),3)
area((0,2,-4),280,(.27,.2,1),3)
b.ops.object.camera_add()
cam=b.context.object;s.camera=cam;cam.data.lens=64
cam.name='Orbit 360'
cam.rotation_mode='QUATERNION'
s.frame_start=start
s.frame_end=end
s.render.fps=24
for frame in range(start,end+1):
    cam.rotation_mode='XYZ'
    f=frame/144
    a=radians(19+360*f)
    e=radians(10+17*sin(2*pi*f)-6*sin(4*pi*f))
    cam.location=(8.85*cos(e)*sin(a),-8.85*cos(e)*cos(a),.34+8.85*sin(e))
    point(cam,(0,0,.34))
    cam.rotation_euler.rotate_axis('Z',radians(-6*cos(pi*2*f)+5*sin(pi*4*f)))
    if output:
        cam.rotation_mode='QUATERNION'
        cam.keyframe_insert('location',frame=frame)
        cam.keyframe_insert('rotation_quaternion',frame=frame)
    else:
        s.render.filepath=os.path.join('/tmp/frames',f'{frame:03}.png')
        b.ops.render.render(write_still=True)
if output:
    s.frame_set(start)
    s.render.filepath='//frames/'
    for area in b.context.screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_perspective='CAMERA'
            area.spaces.active.overlay.show_overlays=False
            area.spaces.active.shading.color_type='MATERIAL'
    for m in b.data.materials:
        if m.use_nodes:
            m.diffuse_color=m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
    b.ops.wm.save_as_mainfile(filepath=os.path.abspath(output),compress=True)
