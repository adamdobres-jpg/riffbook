import bpy,math,sys,random
from shapely.geometry import Polygon
from shapely import affinity
A=dict(a.split('=') for a in sys.argv[1:]); TAU=math.tau
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; C=S.collection
X=lambda x:(x-180)/100; Y=lambda y:-(y-81)/100
def mat(n,col,metal=0,rough=.4,aniso=0,radial=False,coat=0,nodes=None):
    m=bpy.data.materials.new(n); m.use_nodes=True; t=m.node_tree; b=next(x for x in t.nodes if x.type=='BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value=(*col,1); b.inputs['Metallic'].default_value=metal; b.inputs['Roughness'].default_value=rough; b.inputs['Anisotropic'].default_value=aniso; b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.06
    if radial: g=t.nodes.new('ShaderNodeTangent'); g.direction_type='RADIAL'; g.axis='Z'; t.links.new(g.outputs[0],b.inputs['Tangent'])
    if nodes: nodes(t,b)
    return m
def N(t,k,**v):
    n=t.nodes.new(k)
    for a,b in v.items(): setattr(n,a,b)
    return n
# Fine rings or brushing: noise stretched along one way, into the bump and the roughness.
def grain(kind,scale,bump,lo,hi,dirt=.0):
    def f(t,b):
        L=t.links.new; co=N(t,'ShaderNodeTexCoord'); v=co.outputs['Object']
        if kind=='ring':
            l=N(t,'ShaderNodeVectorMath',operation='LENGTH'); sx=N(t,'ShaderNodeSeparateXYZ'); L(v,sx.inputs[0]); cm=N(t,'ShaderNodeCombineXYZ'); L(sx.outputs[0],cm.inputs[0]); L(sx.outputs[1],cm.inputs[1]); L(cm.outputs[0],l.inputs[0]); c2=N(t,'ShaderNodeCombineXYZ'); L(l.outputs['Value'],c2.inputs[0]); v2=c2.outputs[0]; sc=(1,1,1)
        else: v2=v; sc=(.012,1,1) if kind=='brush' else (1,1,1)
        mp=N(t,'ShaderNodeMapping'); mp.inputs['Scale'].default_value=sc; L(v2,mp.inputs[0])
        n=N(t,'ShaderNodeTexNoise'); n.inputs['Scale'].default_value=scale; n.inputs['Detail'].default_value=6; n.inputs['Roughness'].default_value=.7; L(mp.outputs[0],n.inputs['Vector'])
        bp=N(t,'ShaderNodeBump'); bp.inputs['Strength'].default_value=bump; bp.inputs['Distance'].default_value=.002; L(n.outputs[0],bp.inputs['Height']); L(bp.outputs[0],b.inputs['Normal'])
        big=N(t,'ShaderNodeTexNoise'); big.inputs['Scale'].default_value=3.2; big.inputs['Detail'].default_value=8; L(v,big.inputs['Vector'])
        mx=N(t,'ShaderNodeMath',operation='MULTIPLY_ADD'); L(n.outputs[0],mx.inputs[0]); mx.inputs[1].default_value=.5; ml=N(t,'ShaderNodeMath',operation='MULTIPLY'); L(big.outputs[0],ml.inputs[0]); ml.inputs[1].default_value=.5; L(ml.outputs[0],mx.inputs[2])
        r=N(t,'ShaderNodeMapRange'); r.inputs['From Min'].default_value=.3; r.inputs['From Max'].default_value=.7; r.inputs['To Min'].default_value=lo; r.inputs['To Max'].default_value=hi; L(mx.outputs[0],r.inputs[0]); L(r.outputs[0],b.inputs['Roughness'])
    return f
ALU=mat('alu',(.93,.92,.90),1,.3,.93,True,nodes=grain('ring',150,.22,.24,.36))
ALU2=mat('aluD',(.5,.5,.5),1,.35,.7,True,nodes=grain('ring',230,.25,.25,.42))
CHROME=mat('chrome',(.9,.9,.9),1,.07); STEEL=mat('steel',(.90,.88,.85),1,.25,nodes=grain('brush',160,.3,.2,.34))
CREAM=mat('cream',(.90,.77,.47),0,.36,coat=.35,nodes=grain('spot',260,.12,.28,.44))
TAPE=mat('tape',(.11,.045,.022),.75,.3,.92,True,coat=.15,nodes=grain('ring',60,.5,.22,.36))
RIB=mat('rib',(.05,.02,.011),.1,.25,coat=.4); RUB=mat('rubber',(.014,.014,.014),0,.62); BLACK=mat('bakelite',(.012,.012,.012),0,.22,coat=.6)
RED=mat('red',(.50,.012,.008),.65,.24,.5,True,coat=.5); WHITE=mat('white',(.85,.84,.8),0,.3); INK=mat('ink',(.016,.011,.007),0,.5); DARK=mat('dark',(.02,.02,.02),.3,.4)
def put(o,m,z=0,x=0,y=0,par=None): o.location=(x,y,z); o.data.materials.append(m); C.objects.link(o); o.parent=par; return o
def shape(polys,z0,z1,m,bev=.006,x=0,y=0,par=None,res=4):
    c=bpy.data.curves.new('s','CURVE'); c.dimensions='2D'; c.fill_mode='BOTH'; c.bevel_depth=bev; c.bevel_resolution=res; c.extrude=max(0,(z1-z0)/2-bev)
    for p in polys:
        s=c.splines.new('POLY'); s.points.add(len(p)-1); s.use_cyclic_u=True
        for q,(a,b) in zip(s.points,p): q.co=(a,b,0,1)
    o=bpy.data.objects.new('s',c); put(o,m,(z0+z1)/2,x,y,par)
    return o
circ=lambda r,n=160:[(r*math.cos(TAU*i/n),r*math.sin(TAU*i/n)) for i in range(n)]
def rrect(w,h,r,n=10):
    out=[]
    for sx,sy,a in((1,1,0),(-1,1,1),(-1,-1,2),(1,-1,3)): out+=[(sx*(w/2-r)+r*math.cos((a+i/n)*TAU/4),sy*(h/2-r)+r*math.sin((a+i/n)*TAU/4)) for i in range(n+1)]
    return out
def smooth(mesh):
    for p in mesh.polygons: p.use_smooth=True
# Something turned on a lathe: (radius, height) pairs.
def lathe(prof,m,x=0,y=0,z=0,par=None,n=128):
    V=[(r*math.cos(TAU*i/n),r*math.sin(TAU*i/n),h) for r,h in prof for i in range(n)]; F=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(prof)-1) for i in range(n)]
    me=bpy.data.meshes.new('l'); me.from_pydata(V,[],F); smooth(me); me.update(); o=put(bpy.data.objects.new('l',me),m,z,x,y,par); return o
def quad(w,h,img,x,y,z,emit=0,arc=0,v=(0,1)):
    k=24 if arc else 1; V=[];U=[];F=[]
    for j in range(k+1):
        q=j/k; yy=(q-.5)*h; zz=math.sqrt(max(0,arc**2-yy**2))-arc if arc else 0
        V+=[(-w/2,yy,zz),(w/2,yy,zz)]; U+=[(0,v[0]+(v[1]-v[0])*q),(1,v[0]+(v[1]-v[0])*q)]
    for j in range(k): F.append((2*j,2*j+1,2*j+3,2*j+2))
    me=bpy.data.meshes.new('q'); me.from_pydata(V,[],F); uv=me.uv_layers.new()
    for l in me.loops: uv.data[l.index].uv=U[l.vertex_index]
    smooth(me)
    def nd(t,b):
        i=N(t,'ShaderNodeTexImage'); i.image=bpy.data.images.load(img,check_existing=True); t.links.new(i.outputs[0],b.inputs['Base Color'])
        if emit: t.links.new(i.outputs[0],b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value=emit
    return put(bpy.data.objects.new('q',me),mat('q',(1,1,1),0,.45,nodes=nd),z,x,y)
def text(s,size,m,x,y,z,font,ext=.002,space=1):
    c=bpy.data.curves.new('t','FONT'); c.body=s; c.size=size; c.align_x='CENTER'; c.align_y='CENTER'; c.font=bpy.data.fonts.load(font); c.extrude=ext; c.bevel_depth=.0006; c.space_character=space; return put(bpy.data.objects.new('t',c),m,z,x,y)

import os; here=os.getcwd()+'/'
from mathutils import Vector
P=A['part']
def pearl(t,b):
    L=t.links.new; co=N(t,'ShaderNodeTexCoord'); mp=N(t,'ShaderNodeMapping'); mp.inputs['Scale'].default_value=(1,1,2.6); L(co.outputs['Object'],mp.inputs[0]); w=N(t,'ShaderNodeTexNoise'); w.inputs['Scale'].default_value=2.1; w.inputs['Detail'].default_value=5; w.inputs['Distortion'].default_value=2.6; L(mp.outputs[0],w.inputs['Vector']); r=N(t,'ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.40; e[0].color=(.008,.010,.013,1); e[1].position=.66; e[1].color=(.62,.68,.72,1); q=e.new(.53); q.color=(.07,.085,.10,1); L(w.outputs[0],r.inputs[0]); L(r.outputs[0],b.inputs['Base Color'])
PEARL=mat('pearl',(1,1,1),.35,.22,coat=1,nodes=pearl); HEAD=mat('head',(.86,.83,.75),0,.6,nodes=grain('spot',90,.25,.5,.7)); BRASS=mat('brass',(.83,.55,.20),1,.2); STICK=mat('stick',(.72,.46,.22),0,.32,coat=.5); CARD=mat('card',(.88,.78,.56),0,.5)
def wood(t,b):
    L=t.links.new; co=N(t,'ShaderNodeTexCoord'); mp=N(t,'ShaderNodeMapping'); mp.inputs['Scale'].default_value=(9,9,1.1); L(co.outputs['Object'],mp.inputs[0]); n=N(t,'ShaderNodeTexNoise'); n.inputs['Scale'].default_value=1.6; n.inputs['Detail'].default_value=8; n.inputs['Distortion'].default_value=.6; L(mp.outputs[0],n.inputs['Vector']); r=N(t,'ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.36; e[0].color=(.09,.022,.008,1); e[1].position=.68; e[1].color=(.38,.13,.04,1); L(n.outputs[0],r.inputs[0]); L(r.outputs[0],b.inputs['Base Color'])
WOOD=mat('wood',(1,1,1),0,.25,coat=.7,nodes=wood)
def rod(a,b,r,m,r2=None):
    a,b=Vector(a),Vector(b); v=b-a; l=v.length; o=lathe([(0,0),(r*.8,0),(r,.01),(r2 or r,l-.01),((r2 or r)*.8,l),(0,l)],m,n=40); o.location=a; o.rotation_mode='QUATERNION'; o.rotation_quaternion=v.to_track_quat('Z','Y'); return o
if P=='drum':
    h=.50; lathe([(1,-h),(1,h)],PEARL,n=200); lathe([(0,h+.05),(.93,h+.05),(.985,h+.02),(.99,h)],HEAD,n=160)
    for s in(1,-1):
        z=s*h; lathe([(1.0,z-.07*1),(1.07,z-.075),(1.075,z+.085),(1.06,z+.105),(1.03,z+.105),(1.005,z+.08),(1.0,z-.07)],CHROME,n=200)
        lathe([(1.07,z-.085),(1.115,z-.08),(1.115,z-.045),(1.07,z-.04)],CHROME,n=200)
    lathe([(1.0,-.03),(1.02,-.025),(1.025,0),(1.02,.025),(1.0,.03)],CHROME,n=200)
    for k in range(8):
        t=(k+.5)*TAU/8-TAU/4; x,y=math.cos(t),math.sin(t); rod((1.1*x,1.1*y,-h-.02),(1.1*x,1.1*y,h+.06),.026,CHROME); rod((1.09*x,1.09*y,-.19),(1.09*x,1.09*y,.19),.062,CHROME); rod((1.1*x,1.1*y,h+.02),(1.1*x,1.1*y,h+.12),.042,CHROME)
if P=='stick': rod((0,0,0),(0,0,2.0),.062,STICK,.05); rod((0,0,1.98),(0,0,2.16),.046,STICK,.026); lathe([(0,2.30),(.03,2.295),(.052,2.26),(.055,2.22),(.04,2.17),(.02,2.14)],STICK,n=40)
if P=='metronome':
    def block(pts): 
        me=bpy.data.meshes.new('b'); me.from_pydata(pts,[],[(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)]); o=bpy.data.objects.new('b',me); put(o,WOOD); m=o.modifiers.new('v','BEVEL'); m.width=.025; m.segments=4; return o
    def frus(w0,w1,z0,z1,d0=None,d1=None): d0=d0 or w0; d1=d1 or w1; return block([(-w0,-d0,z0),(w0,-d0,z0),(w0,d0,z0),(-w0,d0,z0),(-w1,-d1,z1),(w1,-d1,z1),(w1,d1,z1),(-w1,d1,z1)])
    frus(.78,.74,-1.1,-.94,.6,.56); frus(.64,.25,-.94,1.05,.48,.2)
    at=lambda z,w:(w,-(.48-.28*(z+.94)/1.99)-.006,z)
    def panel(z0,z1,w0,w1,m,off): me=bpy.data.meshes.new('p'); a=[at(z0,-w0),at(z0,w0),at(z1,w1),at(z1,-w1)]; me.from_pydata([(x,y-off,z) for x,y,z in a],[],[(0,1,2,3)]); put(bpy.data.objects.new('p',me),m)
    panel(-.42,.90,.40,.19,CARD,.0)
    for i in range(6): z=-.25+i*.2; w=.17-i*.012; a,b=at(z,-w),at(z,w); rod((a[0],a[1]-.004,z),(b[0],b[1]-.004,z),.011,INK)
    c=at(-.68,0); o=lathe([(0,.05),(.07,.045),(.095,.02),(.1,0)],BRASS,c[0],c[1],c[2]); o.rotation_euler=(TAU/4,0,0)
if P=='weight': rod((0,0,-1.3),(0,0,1),.03,STEEL); shape([[(-.15,.13),(.15,.13),(.1,-.13),(-.1,-.13)]],-.04,.04,BRASS,.012).rotation_euler=(TAU/4,0,0)
def area(x,y,z,w,h,p,col):
    l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=w; l.size_y=h; l.energy=p; l.color=col; o=bpy.data.objects.new('a',l); C.objects.link(o); o.location=(x,y,z); o.rotation_euler=(-o.location).to_track_quat('-Z','Y').to_euler()
area(-3,-3.5,4,2,2,420,(1,.95,.87)); area(4,-2,2,.8,3,170,(.9,.95,1)); area(0,3,4,3,1,120,(1,.9,.8))
W=bpy.data.worlds.new('w'); S.world=W; W.use_nodes=True; next(x for x in W.node_tree.nodes if x.type=='BACKGROUND').inputs[0].default_value=(.5,.47,.43,1); next(x for x in W.node_tree.nodes if x.type=='BACKGROUND').inputs[1].default_value=.5
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; o=bpy.data.objects.new('c',cam); C.objects.link(o); S.camera=o
el={'drum':.42,'metronome':.10}.get(P,0); mid={'stick':1.15}.get(P,0); d=Vector((0,-math.cos(el),math.sin(el))); o.location=d*9+Vector((0,0,mid)); o.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); cam.ortho_scale={'drum':2.4,'stick':2.5,'metronome':2.5,'weight':2.5}[P]
S.render.engine='CYCLES'; S.cycles.samples=64; S.cycles.use_denoising=True; S.render.resolution_x=S.render.resolution_y=320; S.render.film_transparent=True; S.render.image_settings.color_mode='RGBA'; S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.5; S.render.filepath=here+f'parts/i-{P}.png'; bpy.ops.render.render(write_still=True)
