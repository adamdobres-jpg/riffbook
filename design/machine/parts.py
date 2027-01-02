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
RE=[(70,74),(290,74)]; PACK=[float(A.get('l',.49)),float(A.get('r',.36))]

F=A.get('finish','cream'); P=A['part']; RATIO=.45; VIEW=(0,0,3.6); S.render.film_transparent=True
if F=='black': CREAM=mat('cream',(.022,.023,.025),.2,.4,coat=.3,nodes=grain('spot',260,.12,.34,.5)); RED=mat('red',(.012,.012,.013),.3,.3,coat=.5)
if F=='silver': CREAM=mat('cream',(.74,.75,.76),1,.34,.5,nodes=grain('brush',150,.3,.30,.46)); RED=mat('red',(.012,.012,.013),.3,.3,coat=.5)
KEY=mat('key',(.97,.87,.66) if F=='cream' else (.075,.078,.082),0,.27,coat=.45,nodes=grain('spot',300,.05,.24,.36))
def wood(t,b):
    L=t.links.new; co=N(t,'ShaderNodeTexCoord'); mp=N(t,'ShaderNodeMapping'); mp.inputs['Scale'].default_value=(9,.55,9); L(co.outputs['Object'],mp.inputs[0]); n=N(t,'ShaderNodeTexNoise'); n.inputs['Scale'].default_value=2.2; n.inputs['Detail'].default_value=9; n.inputs['Distortion'].default_value=.7; L(mp.outputs[0],n.inputs['Vector'])
    m2=N(t,'ShaderNodeMapping'); m2.inputs['Scale'].default_value=(120,2.5,120); L(co.outputs['Object'],m2.inputs[0]); p=N(t,'ShaderNodeTexNoise'); p.inputs['Scale'].default_value=1; p.inputs['Detail'].default_value=4; L(m2.outputs[0],p.inputs['Vector'])
    r=N(t,'ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.36; e[0].color=(.045,.014,.005,1); e[1].position=.66; e[1].color=(.22,.08,.026,1); q=e.new(.52); q.color=(.16,.055,.018,1); L(n.outputs[0],r.inputs[0])
    mx=N(t,'ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); mx.inputs[0].default_value=.55; L(r.outputs[0],mx.inputs[6]); L(p.outputs[0],mx.inputs[7]); L(mx.outputs[2],b.inputs['Base Color']); bp=N(t,'ShaderNodeBump'); bp.inputs['Strength'].default_value=.25; bp.inputs['Distance'].default_value=.004; L(p.outputs[0],bp.inputs['Height']); L(bp.outputs[0],b.inputs['Normal'])
WOOD=mat('wood',(1,1,1),0,.3,coat=.5,nodes=wood)

if P=='face':
    # The plate, with a well under each reel and a window for the meter and the counter.
    well=lambda x,y:[(X(x)+a,Y(y)+b) for a,b in circ(.655)]
    shape([rrect(3.6,1.62,.03)]+[well(*p) for p in RE]+[[(X(180)+a,Y(43)+b) for a,b in rrect(.84,.6,.05)],[(X(180)+a,Y(97.5)+b) for a,b in rrect(.56,.23,.03)]],-.06,0,CREAM,.008)
    shape([rrect(3.7,1.7,.02)],-.2,-.16,DARK,.004)
    for x,y in RE:
        lathe([(.0,-.09),(.60,-.09),(.655,-.09),(.66,-.02)],RUB,X(x),Y(y)); lathe([(.650,-.01),(.652,.008),(.662,.013),(.672,.008),(.676,-.002)],CHROME,X(x),Y(y))
    def tang(cx,cy,R,px,py,side): return (0,0)
    LP,RP=(X(126),Y(143)),(X(234),Y(143)); a=tang(X(70),Y(74),PACK[0],LP[0]-.03,LP[1]-.052,-1); b=tang(X(290),Y(74),PACK[1],RP[0]+.03,RP[1]-.052,1)
    0 and ribbon([a,(LP[0]-.03,LP[1]-.052),(LP[0]+.01,LP[1]-.062),(RP[0]-.01,RP[1]-.062),(RP[0]+.03,RP[1]-.052),b])
    for x,y in(LP,RP):
        lathe([(0,.212),(.02,.212),(.024,.209),(.024,.2),(.06,.2),(.068,.197),(.07,.188),(.066,.176),(.05,.172),(.05,.03),(.07,.02),(.085,.0)],CHROME,x,y)
        shape([rrect(.032,.006,.002)],.2,.214,DARK,.001,x,y)
    # The head cover.
    hx,hy=X(180),Y(138); shape([rrect(.80,.36,.06)],0,.20,STEEL,.028,hx,hy,res=8)
    text('Songreel',.135,INK,hx,hy+.005,.2008,here+'shrik.ttf',.0006)
    # The meter: a bezel, a lit card, a needle and glass.
    mx,my=X(180),Y(43); shape([rrect(.96,.72,.075),rrect(.80,.56,.03)],-.02,.075,BLACK,.02,mx,my,res=8); shape([rrect(.83,.59,.035),rrect(.805,.565,.03)],.0,.045,CHROME,.004,mx,my)
    quad(.82,.58,here+'card.png',mx,my,-.05,float(A.get('glow',1.9)))
    g=bpy.data.materials.new('glass'); g.use_nodes=True; t=g.node_tree; t.nodes.clear(); out=N(t,'ShaderNodeOutputMaterial'); mix=N(t,'ShaderNodeMixShader'); mix.inputs[0].default_value=.07; tr=N(t,'ShaderNodeBsdfTransparent'); gl=N(t,'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value=.02
    t.links.new(tr.outputs[0],mix.inputs[1]); t.links.new(gl.outputs[0],mix.inputs[2]); t.links.new(mix.outputs[0],out.inputs[0])
    # Bowed a little, as meter glass is, so that it catches the window.
    n=24; V=[(.82*(i/n-.5),.58*(j/n-.5),.05*(1-(2*i/n-1)**2)*(1-(2*j/n-1)**2)) for j in range(n+1) for i in range(n+1)]; Fc=[(j*(n+1)+i,j*(n+1)+i+1,(j+1)*(n+1)+i+1,(j+1)*(n+1)+i) for j in range(n) for i in range(n)]
    me=bpy.data.meshes.new('g'); me.from_pydata(V,[],Fc); smooth(me); put(bpy.data.objects.new('g',me),g,.012,mx,my)
    # The counter.
    kx,ky=X(180),Y(97.5); shape([rrect(.66,.32,.05),rrect(.535,.205,.02)],-.01,.035,BLACK,.012,kx,ky)
    # Screws.
    for (x,y),r in zip(((10,10),(350,10),(10,152),(350,152)),(.5,1.9,2.6,.2)):
        lathe([(0,.020),(.022,.019),(.034,.013),(.040,.003),(.041,-.01)],CHROME,X(x),Y(y)); o=shape([rrect(.062,.009,.002)],.012,.0206,DARK,.0005,X(x),Y(y)); o.rotation_euler=(0,0,r)
elif P in('disc','rotor','pack'):
    for i,(x,y) in enumerate(RE):
        x,y=X(x),Y(y)
        if P=='disc':
            shape([circ(.6,240)],.165,.187,ALU,.006,x,y); lathe([(.586,.184),(.589,.194),(.597,.197),(.605,.192),(.606,.178),(.60,.168)],ALU,x,y)
            lathe([(0,.215),(.15,.215),(.160,.213),(.168,.206),(.172,.19),(.173,.17)],ALU,x,y); lathe([(.064,.212),(.066,.226),(.072,.231),(.112,.231),(.118,.227),(.12,.214)],RED,x,y)
            lathe([(0,.292),(.014,.291),(.028,.285),(.038,.272),(.041,.255),(.042,.2)],CHROME,x,y)
        if P=='pack': p=.56; lathe([(.12,.15),(.2,.1502),(p-.01,.150),(p-.002,.147),(p,.14),(p,.02)],TAPE,x,y,n=200)
        if P=='rotor':
            e=bpy.data.objects.new('reel',None); C.objects.link(e); e.location=(x,y,0)
            for k in range(3):
                t=k*TAU/3; o=shape([rrect(.046,.02,.0098)],.224,.236,CHROME,.003,.092*math.cos(t),.092*math.sin(t),e); o.rotation_euler=(0,0,t); t+=TAU/6; lathe([(0,.222),(.011,.221),(.0145,.217),(.015,.21)],STEEL,.142*math.cos(t),.142*math.sin(t),0,e,32); o=shape([rrect(.05,.012,.005)],.2,.262,CHROME,.002,.04*math.cos(k*TAU/3),.04*math.sin(k*TAU/3),e); o.rotation_euler=(0,0,k*TAU/3)
elif P=='tuner':
    LIT='lit' in A; PRINT=mat('print',(.72,.69,.62),0,.5) if F=='black' else INK; cx,cy=X(180),Y(99)
    shape([rrect(3.6,3.0,.03),[(cx+a,cy+b) for a,b in rrect(3.3,1.68,.14)]]+[[(X(x)+a,Y(238)+b) for a,b in circ(.2)] for x in(62,298)],-.06,0,CREAM,.008,0,0) if 0 else shape([[(a,Y(150)+b) for a,b in rrect(3.6,3.0,.03)],[(cx+a,cy+b) for a,b in rrect(3.3,1.68,.14)]],-.06,0,CREAM,.008)
    shape([rrect(3.40,1.78,.18),rrect(3.16,1.54,.09)],-.02,.085,BLACK,.026,cx,cy,res=10); shape([rrect(3.19,1.57,.10),rrect(3.155,1.535,.085)],0,.05,CHROME,.005,cx,cy)
    quad(3.2,1.58,here+'tunercard.png',cx,cy,-.05,float(A.get('glow',1.9)))
    for x in(62,298):
        x=X(x); y=Y(238); lathe([(.215,.0),(.222,.05),(.235,.075),(.255,.08),(.272,.07),(.282,.045),(.285,0),(.285,-.01)],CHROME,x,y); lathe([(.0,-.02),(.22,-.02)],DARK,x,y)
        m=mat('jewel',(.5,.10,.005) if LIT else (.20,.045,.006),0,.08,coat=1)
        if LIT:
            b=next(q for q in m.node_tree.nodes if q.type=='BSDF_PRINCIPLED'); t=m.node_tree; lw=N(t,'ShaderNodeLayerWeight'); lw.inputs[0].default_value=.35; rp=N(t,'ShaderNodeValToRGB'); rp.color_ramp.elements[0].color=(1,.30,.015,1); rp.color_ramp.elements[1].color=(.55,.045,.0,1); t.links.new(lw.outputs['Facing'],rp.inputs[0]); t.links.new(rp.outputs[0],b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value=1.15
            l=bpy.data.lights.new('p','POINT'); l.energy=11; l.color=(1,.33,.04); l.shadow_soft_size=.12; o=bpy.data.objects.new('p',l); C.objects.link(o); o.location=(x,y,.5)
        # A cut glass jewel, as on an old amplifier.
        k=12; rings=[(0,.155,0),(.085,.145,0),(.150,.11,.5),(.198,.055,0),(.218,.0,.5)]; V=[(0,0,.155)]; Fc=[]
        for r,z,o in rings[1:]: V+=[(r*math.cos(TAU*(i+o)/k),r*math.sin(TAU*(i+o)/k),z) for i in range(k)]
        at=lambda j,i:1+j*k+i%k
        for i in range(k): Fc.append((0,at(0,i),at(0,i+1)))
        for j in range(3):
            for i in range(k):
                if rings[j+2][2]: Fc+=[(at(j,i),at(j+1,i),at(j,i+1)),(at(j,i+1),at(j+1,i),at(j+1,i+1))]
                else: Fc+=[(at(j,i),at(j+1,i),at(j+1,i+1)),(at(j,i),at(j+1,i+1),at(j,i+1))]
        me=bpy.data.meshes.new('j'); me.from_pydata(V,[],Fc); me.update(); put(bpy.data.objects.new('j',me),m,0,x,y)
    g=bpy.data.materials.new('glass'); g.use_nodes=True; t=g.node_tree; t.nodes.clear(); out=N(t,'ShaderNodeOutputMaterial'); mix=N(t,'ShaderNodeMixShader'); mix.inputs[0].default_value=.06; tr=N(t,'ShaderNodeBsdfTransparent'); gl=N(t,'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value=.02; t.links.new(tr.outputs[0],mix.inputs[1]); t.links.new(gl.outputs[0],mix.inputs[2]); t.links.new(mix.outputs[0],out.inputs[0])
    n=32; V=[(3.2*(i/n-.5),1.58*(j/n-.5),.12*(1-(2*i/n-1)**2)*(1-(2*j/n-1)**2)) for j in range(n+1) for i in range(n+1)]; Fc=[(j*(n+1)+i,j*(n+1)+i+1,(j+1)*(n+1)+i+1,(j+1)*(n+1)+i) for j in range(n) for i in range(n)]
    me=bpy.data.meshes.new('g'); me.from_pydata(V,[],Fc); smooth(me); put(bpy.data.objects.new('g',me),g,.01,cx,cy)
    for (x,y),r in zip(((8,8),(352,8),(8,292),(352,292)),(.5,1.9,2.6,.2)):
        lathe([(0,.020),(.022,.019),(.034,.013),(.040,.003),(.041,-.01)],CHROME,X(x),Y(y)); o=shape([rrect(.062,.009,.002)],.012,.0206,DARK,.0005,X(x),Y(y)); o.rotation_euler=(0,0,r)
    VIEW=(0,Y(150),3.6); RATIO=300/360
elif P=='label': shape([rrect(.72-.05,.36-.05,.025)],0,.10,STEEL,.025,X(180),Y(198),res=10); VIEW=(0,Y(198),.72); RATIO=.5
elif P=='plate': shape([rrect(4.2,1.9,.02)],-.06,0,CREAM,.008,0,Y(247)); VIEW=(0,Y(247),3.6); RATIO=165/360
elif P=='key': shape([rrect(.69-.07,.51-.07,.035)],-.1,.15,KEY,.035,X(180),Y(198),res=10); VIEW=(0,Y(198),.69); RATIO=51/69
elif P=='wood': shape([rrect(.13,3.44,.03)],-.2,.10,WOOD,.022,0,Y(165),res=6); VIEW=(0,Y(165),3.44); RATIO=.13/3.44*1
elif P=='fader':
    # A fader's cap, 30 x 46: lips at both ends, a scoop for the finger, fine grips across it and the line to read it by.
    w,h=.30,.46; nx,ny=60,230; body=mat('anod',(.46,.010,.006),.75,.27,coat=.35,nodes=grain('brush',170,.15,.22,.32)) if A.get('tone')=='red' else mat('capalu',(.86,.86,.85),1,.27,nodes=grain('brush',170,.25,.2,.33))
    def top(x,y):
        u=abs(y)/(h/2); z=.07+.11*min(1,u/.80)**2
        if u>.80: z=.18-.07*((u-.80)/.20)**2
        if .16<u<.64: z-=.007*(.5-.5*math.cos(TAU*(u-.16)/.096))**2
        e=min(w/2-abs(x),h/2-abs(y)); return z-.022*max(0,1-e/.022)**2
    xs=[(-1+2*i/nx)*w/2 for i in range(nx+1)]; ys=[(-1+2*j/ny)*h/2 for j in range(ny+1)]
    V=[(x,y,top(x,y)) for y in ys for x in xs]; k=nx+1; Fc=[(j*k+i,j*k+i+1,(j+1)*k+i+1,(j+1)*k+i) for j in range(ny) for i in range(nx)]
    ring=[i for i in range(k)]+[j*k+nx for j in range(1,ny+1)]+[ny*k+i for i in range(nx-1,-1,-1)]+[j*k for j in range(ny-1,0,-1)]; b0=len(V); V+=[(V[i][0]*1.03,V[i][1]*1.02,-.06) for i in ring]; n=len(ring); V+=[V[i] for i in ring]; Fc+=[(b0+n+i,b0+i,b0+(i+1)%n,b0+n+(i+1)%n) for i in range(n)]
    me=bpy.data.meshes.new('f'); me.from_pydata(V,[],Fc); smooth(me); me.update(); put(bpy.data.objects.new('f',me),body,0,0,Y(150))
    shape([rrect(w*.97,.018,.002)],.05,.0745,WHITE if A.get('tone')=='red' else INK,.001,0,Y(150))
    VIEW=(0,Y(150),.48); RATIO=1.5
elif P=='pan':
    # A fluted knob with a turned aluminium top. Its line is laid on by the app, so the light stays still while it turns.
    n=240; k=18; fl=lambda a,r:r*(1-.05*max(0,math.cos(k*a))**3)
    prof=[(.0,.118,0),(.118,.118,0),(.128,.114,.4),(.136,.10,1),(.150,.0,1),(.151,-.03,1)]
    V=[((fl(TAU*i/n,r) if f==1 else r)*math.cos(TAU*i/n),(fl(TAU*i/n,r) if f==1 else r)*math.sin(TAU*i/n),z) for r,z,f in prof for i in range(n)]; Fc=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(prof)-1) for i in range(n)]
    me=bpy.data.meshes.new('k'); me.from_pydata(V,[],Fc); smooth(me); me.update(); put(bpy.data.objects.new('k',me),mat('kb',(.020,.019,.018),0,.34,coat=.4),0,0,Y(150))
    lathe([(0,.124),(.096,.124),(.103,.1215),(.106,.116)],ALU2 if A.get('dark') else ALU,0,Y(150))
    VIEW=(0,Y(150),.32); RATIO=1
elif P=='flip':
    shape([rrect(.34-.05,.34-.05,.03)],-.1,.10,mat('fl',(.95,.86,.68),0,.3,coat=.4),.025,0,Y(150),res=10); VIEW=(0,Y(150),.34); RATIO=1
elif P in('ivory','ebony','case'):
    def field(w,h,nx,ny,top,m,foot,cut):
        xs=[(-1+2*i/nx)*w/2 for i in range(nx+1)]; ys=[(-1+2*j/ny)*h/2 for j in range(ny+1)]; k=nx+1
        V=[(x*cut(y),y,top(x,y)) for y in ys for x in xs]; Fc=[(j*k+i,j*k+i+1,(j+1)*k+i+1,(j+1)*k+i) for j in range(ny) for i in range(nx)]
        ring=[i for i in range(k)]+[j*k+nx for j in range(1,ny+1)]+[ny*k+i for i in range(nx-1,-1,-1)]+[j*k for j in range(ny-1,0,-1)]; n=len(ring); b0=len(V); V+=[(V[i][0]*1.01,V[i][1],foot) for i in ring]; V+=[V[i] for i in ring]; Fc+=[(b0+n+i,b0+i,b0+(i+1)%n,b0+n+(i+1)%n) for i in range(n)]
        me=bpy.data.meshes.new('k'); me.from_pydata(V,[],Fc); smooth(me); me.update(); put(bpy.data.objects.new('k',me),m,0,0,Y(150))
    rnd=lambda d,r:r-math.sqrt(max(0,r*r-max(0,r-d)**2))
    if P=='ebony':
        # Ebony, a little narrower on top, with the slope at the front that the finger slides off.
        w,h=.33,1.26
        def top(x,y):
            f=y+h/2; z=.24-.0*y; z-=rnd(w/2-abs(x),.05)
            if f<.17: u=f/.17; z-=.19*(1-u)**1.7
            return z-rnd(f,.02)*.6
        field(w,h,48,240,top,mat('eb',(.010,.009,.009),0,.26,coat=.55,nodes=grain('spot',340,.05,.2,.34)),-.1,lambda y:1); VIEW=(0,Y(150)+.0,1.26); RATIO=1.26/.33
    elif P=='ivory':
        w,h=.535,2.0
        def top(x,y): f=y+h/2; return .10-rnd(w/2-abs(x),.022)-rnd(f,.045)-.012*max(0,1-abs(f-.10)/.02)*0
        field(w,h,60,300,top,mat('iv',(.93,.87,.74),0,.2,coat=.7,nodes=grain('spot',120,.03,.16,.28)),-.2,lambda y:1); VIEW=(0,Y(150),2.0); RATIO=2.0/.545
    else:
        W2=mat('walnut',(1,1,1),0,.24,coat=.8,nodes=wood); o=shape([rrect(1.2,3.7,.01)],-.06,0,W2 if A.get('kind')!='black' else mat('lac',(.008,.008,.009),0,.12,coat=1),.004,0,Y(150)); o.rotation_euler=(0,0,TAU/4); VIEW=(0,Y(150),3.6); RATIO=.3
elif P=='mic':
    # A stage microphone of the fifties: a ribbed chrome head, a band across its middle and a neck.
    CH=mat('mc',(.88,.88,.87),1,.16); cy=Y(150)
    o=shape([rrect(.66,.98,.30,16)],-.20,.02,DARK,.02,0,cy+.16,res=8)
    for i in range(7):
        x=(i-3)*.092; hh=.96-.55*abs((i-3)/3)**2.6
        shape([rrect(.030,hh,.014,8)],.02,.20-.028*(i-3)**2*.45,CH,.018,x,cy+.16,res=8)
    shape([rrect(.66,.075,.036,10)],.05,.235,CH,.026,0,cy+.19,res=8); shape([rrect(.70,1.02,.32,18),rrect(.59,.91,.265,18)],-.14,.09,CH,.03,0,cy+.16,res=8)
    shape([rrect(.15,.16,.03)],-.1,.10,CH,.03,0,cy+.19,res=8); lathe([(0,.16),(.045,.155),(.06,.13),(.062,.05)],mat('mr',(.5,.01,.008),.3,.2,coat=1),0,cy+.19)
    shape([rrect(.27,.13,.04)],-.16,.05,CH,.03,0,cy-.40,res=8); shape([rrect(.13,.24,.02)],-.16,.02,CH,.05,0,cy-.54,res=8); shape([rrect(.30,.045,.02)],-.14,.06,CH,.018,0,cy-.48,res=8)
    VIEW=(0,cy,1.44); RATIO=1.44/.82
elif P=='small':
    for i in range(3):
        x=(i-1)*.25
        if i==0: lathe([(0,.075),(.05,.072),(.07,.08),(.082,.074),(.086,.05),(.086,-.05)],CHROME,x,Y(250))
        else:
            M=mat('lens%d'%i,(.62,.01,.006),0,.16,coat=1)
            if i==2: b=next(q for q in M.node_tree.nodes if q.type=='BSDF_PRINCIPLED'); b.inputs['Emission Color'].default_value=(1,.05,.02,1); b.inputs['Emission Strength'].default_value=2.2
            lathe([(.0,.02),(.04,.018),(.062,.011),(.073,.0)],M,x,Y(250)); lathe([(.073,.0),(.075,.007),(.082,.007),(.086,-.001)],CHROME,x,Y(250))
    VIEW=(0,Y(250),.75); RATIO=1/3
LS,LY,LG=(1.45,Y(150),.95) 
# Light: a big window up to the left, a strip on the right, and a dim warm room.
def area(x,y,z,w,h,p,col):
    l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=w; l.size_y=h; l.energy=p; l.color=col; o=bpy.data.objects.new('a',l); C.objects.link(o); o.location=(x*LS,y*LS+LY,z*LS); l.energy=p*LS**2*LG; l.size=w*LS; l.size_y=h*LS
    from mathutils import Vector
    o.rotation_euler=(Vector((0,LY,0))-o.location).to_track_quat('-Z','Y').to_euler()
_=0
for o in list(C.objects): pass
area(-2.6,3.4,3.4,1.5,1.0,float(A.get('key',230)),(1,.95,.87)); area(3.6,2.2,2.6,.5,2.0,95,(.88,.94,1)); area(1.6,-3.8,2.4,1.6,.4,50,(1,.84,.66)); area(-4,-1.6,2.2,.4,1.6,36,(1,.93,.85))
W=bpy.data.worlds.new('w'); S.world=W; W.use_nodes=True; t=W.node_tree; bg=next(x for x in t.nodes if x.type=='BACKGROUND'); co=N(t,'ShaderNodeTexCoord'); sx=N(t,'ShaderNodeSeparateXYZ'); rp=N(t,'ShaderNodeValToRGB'); mr=N(t,'ShaderNodeMapRange'); mr.inputs['From Min'].default_value=-1; t.links.new(co.outputs['Generated'],sx.inputs[0]); t.links.new(sx.outputs[1],mr.inputs[0]); t.links.new(mr.outputs[0],rp.inputs[0]); t.links.new(rp.outputs[0],bg.inputs[0])
rp.color_ramp.elements[0].color=(.16,.12,.09,1); rp.color_ramp.elements[1].color=(.75,.74,.72,1); e=rp.color_ramp.elements.new(.52); e.color=(.34,.31,.28,1); bg.inputs[1].default_value=float(A.get('world',.42))
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=3.6; o=bpy.data.objects.new('c',cam); C.objects.link(o); o.location=(0,0,6); S.camera=o


cam.ortho_scale=VIEW[2]; o.location=(VIEW[0],VIEW[1],6)
if P=='wood': cam.ortho_scale=3.44; cam.sensor_fit='VERTICAL'
S.render.engine='CYCLES'; S.cycles.samples=int(A.get('spp',48)); S.cycles.use_denoising=True; S.cycles.denoiser='OPENIMAGEDENOISE'; S.cycles.max_bounces=6; w=int(A.get('w',1080)); S.render.resolution_x=w; S.render.resolution_y=round(w*RATIO); S.render.resolution_percentage=100
if P=='wood': S.render.resolution_x=39; S.render.resolution_y=1032

S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=float(A.get('ev',.62)); S.render.image_settings.file_format='PNG'
S.render.image_settings.color_mode='RGBA'
S.render.filepath=here+'parts/'+A['out']; bpy.ops.render.render(write_still=True)
