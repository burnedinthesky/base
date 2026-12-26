"""Turns SITCON photo splats from Apple's SHARP into src/assets/home/sitcon-splats.bin.

sitcon.jpg is retouched: a head behind the group was painted out before running the model.

SHARP: https://github.com/apple/ml-sharp, commit aed6527. Weights: sharp_2572gikvuh.pt, from the URL in its README.
The weights are licensed for research purposes only: read LICENSE_MODEL there before any other use.

  git clone https://github.com/apple/ml-sharp && cd ml-sharp
  uv venv --python 3.13 && uv pip install -r requirements.txt numba opencv-python-headless
  .venv/bin/sharp predict -i <base>/src/assets/home/sitcon.jpg -o out --device mps
  .venv/bin/python <base>/scripts/spatial/pack.py out/sitcon.ply <base>/src/assets/home/sitcon.jpg <base>/src/assets/home/sitcon-splats.bin

Steps: repair the raised phone (SHARP puts its far end on the wall), drop splats no allowed view can see, merge smooth
2x2 blocks, nudge colours to match the photo, quantise, gzip.
"""
import sys, gzip
import cv2, numpy as np, numba as nb
from plyfile import PlyData
from PIL import Image
PLY,PHOTO,OUT=sys.argv[1:4]
C0=0.28209479177387814
def load(p=PLY):
    v=PlyData.read(p)['vertex']; g=lambda *k: np.stack([np.asarray(v[i]) for i in k],1).astype(np.float64)
    xyz=g('x','y','z'); rgb=np.clip(g('f_dc_0','f_dc_1','f_dc_2')*C0+.5,0,1)
    a=1/(1+np.exp(-np.nan_to_num(np.asarray(v['opacity']).astype(np.float64),nan=20,posinf=20)))
    s=np.exp(g('scale_0','scale_1','scale_2')); q=g('rot_0','rot_1','rot_2','rot_3'); q/=np.linalg.norm(q,axis=1,keepdims=True)
    w,x,y,z=q.T
    R=np.stack([1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y),2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x),2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)],1).reshape(-1,3,3)
    M=R*s[:,None,:]; cov=M@M.transpose(0,2,1)
    return xyz,cov,a,rgb,s,q
def lin(c): return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def srgb(c):
    c=np.clip(c,0,1); return np.where(c<=.0031308,c*12.92,1.055*c**(1/2.4)-.055)
F=1066.8718/1088   # focal in widths
def project(xyz,cov,a,cam,W,zc,blur=.0,zoom=1.):
    """pure translation cam; off-axis so depth zc stays put. returns u,v,cov2(3),alpha"""
    f=F*W; z=xyz[:,2]-cam[2]; x=xyz[:,0]-cam[0]; y=xyz[:,1]-cam[1]
    m=zoom*(zc-cam[2])/zc
    fx=f*m
    u=W/2+fx*(x/z+cam[0]/(zc-cam[2])); v=W/2+fx*(y/z+cam[1]/(zc-cam[2]))
    J=np.zeros((len(z),2,3)); J[:,0,0]=fx/z; J[:,1,1]=fx/z; J[:,0,2]=-fx*x/z**2; J[:,1,2]=-fx*y/z**2
    c=J@cov@J.transpose(0,2,1)
    A,B,D=c[:,0,0],c[:,0,1],c[:,1,1]
    d0=np.maximum(A*D-B*B,1e-12); A=A+blur;D=D+blur
    al=a*np.sqrt(d0/(A*D-B*B)) if blur else a
    return u,v,A,B,D,al
@nb.njit(fastmath=True)
def render(order,u,v,A,B,D,al,col,W,contrib,T,img):
    # front to back
    for i in order:
        det=A[i]*D[i]-B[i]*B[i]
        if det<=0 or al[i]<.002: continue
        rx=3*np.sqrt(A[i]); ry=3*np.sqrt(D[i])
        x0=max(0,int(np.ceil(u[i]-rx-.5)));x1=min(W-1,int(np.floor(u[i]+rx-.5)))
        y0=max(0,int(np.ceil(v[i]-ry-.5)));y1=min(W-1,int(np.floor(v[i]+ry-.5)))
        ia=D[i]/det;ib=-B[i]/det;ic=A[i]/det
        for yy in range(y0,y1+1):
            dy=yy+.5-v[i]
            for xx in range(x0,x1+1):
                dx=xx+.5-u[i]
                e=ia*dx*dx+2*ib*dx*dy+ic*dy*dy
                if e>9: continue
                w=al[i]*np.exp(-.5*e)*T[yy,xx]
                T[yy,xx]-=w; contrib[i]+=w
                for k in range(3): img[yy,xx,k]+=w*col[i,k]
@nb.njit(fastmath=True)
def backproj(order,u,v,A,B,D,al,W,res,num,den):
    T=np.ones((W,W))
    for i in order:
        det=A[i]*D[i]-B[i]*B[i]
        if det<=0 or al[i]<.002: continue
        rx=3*np.sqrt(A[i]); ry=3*np.sqrt(D[i])
        x0=max(0,int(np.ceil(u[i]-rx-.5)));x1=min(W-1,int(np.floor(u[i]+rx-.5)))
        y0=max(0,int(np.ceil(v[i]-ry-.5)));y1=min(W-1,int(np.floor(v[i]+ry-.5)))
        ia=D[i]/det;ib=-B[i]/det;ic=A[i]/det
        for yy in range(y0,y1+1):
            dy=yy+.5-v[i]
            for xx in range(x0,x1+1):
                dx=xx+.5-u[i]
                e=ia*dx*dx+2*ib*dx*dy+ic*dy*dy
                if e>9: continue
                w=al[i]*np.exp(-.5*e)*T[yy,xx]
                T[yy,xx]-=w; den[i]+=w
                for k in range(3): num[i,k]+=w*res[yy,xx,k]
def shot(S,cam,W=1088,zc=1.0,blur=0.,zoom=1.):
    xyz,cov,a,col=S[:4]; p=project(xyz,cov,a,cam,W,zc,blur,zoom); order=np.argsort(xyz[:,2],kind='stable')
    con=np.zeros(len(a));T=np.ones((W,W));img=np.zeros((W,W,3)); render(order,*p,col,W,con,T,img); return img,T,con

# --- phone repair, in photo pixels
PH=np.array([(212,141),(262,141),(320,139),(371,136),(379,141),(380,226),(371,230),(262,233),(212,237)],np.int32)
def load_fixed():
    S=list(load())[:4]; S[3]=lin(S[3]); xyz,cov,a,col=S
    _,_,con=shot(S,(0,0,0))
    f=F*1088; z=xyz[:,2]; u=544+f*xyz[:,0]/z; v=544+f*xyz[:,1]/z
    m=np.zeros((1088,1088),np.uint8); cv2.fillPoly(m,[PH],1)
    at=lambda M: M[np.clip(v,0,1087).astype(int),np.clip(u,0,1087).astype(int)]
    zt=.690; inside=at(m)>0
    mv=inside&(z>zt)&(con>.04)
    k=np.where(mv,zt/z*(1+.004*(z-zt)),1.)
    # what stays on the wall behind the phone, or just around it, takes the painted colour
    im=cv2.imread(PHOTO)[:,:,::-1].astype(float)
    fill=im.copy()
    for x in range(200,388):
        y0,y1=(114,262) if x<256 else (129,243)
        t=np.linspace(0,1,y1-y0+1)[:,None]; t=t*t*(3-2*t)
        fill[y0:y1+1,x]=im[y0-3:y0,x].mean(0)*(1-t)+im[y1+1:y1+4,x].mean(0)*t
    r=slice(100,280),slice(196,400); soft=cv2.GaussianBlur(fill,(0,0),2.5); w=cv2.GaussianBlur(cv2.dilate(m,np.ones((15,15),np.uint8)).astype(np.float32),(0,0),2)[...,None]
    fill=fill*(1-w)+soft*w
    ring=cv2.dilate(m,np.ones((11,11),np.uint8)); wall=(at(ring)>0)&~mv&(z>1.2)
    col[wall]=lin(at(fill)[wall]/255.)
    print('moved',mv.sum(),'wall',wall.sum())
    xyz*=k[:,None]; cov*=(k**2)[:,None,None]
    ys,xs=np.nonzero(ring); g=(ys%3==0)&(xs%3==0); ys,xs=ys[g],xs[g]
    zw=2.06; n=len(ys)
    px=np.stack([(xs+.5-544)/f*zw,(ys+.5-544)/f*zw,np.full(n,zw)],1); s=(2.4*zw/f)**2
    pc=np.zeros((n,3,3)); pc[:,0,0]=pc[:,1,1]=s; pc[:,2,2]=1e-8
    frozen=np.concatenate([wall,np.ones(n,bool)])
    return [np.concatenate(i) for i in ((xyz,px),(cov,pc),(a,np.full(n,.97)),(col,lin(fill[ys,xs]/255.)))],frozen

# --- pack
# colour spread allowed in a merge, least contribution kept, opacity spread, crack threshold
TH,KEEP,OP,CRACK=.07,.25,1.1,.06
W=840; ZC=1.2; VS=[(0,0,0),(-.045,0,.02),(.045,0,.02),(0,-.028,.03),(0,.028,.03),(-.035,.02,.055),(.035,-.02,.055),(.03,.028,.055),(-.03,-.028,.055),(.012,.006,.055),(-.014,.01,.02)]
S,frozen=load_fixed(); xyz,cov,a,col=S
xn=len(a)-1179648
# screen-space at rest, in units of image width
u,v,A,B,D,al=project(xyz,cov,a,(0,0,0),1.,ZC); d=1/xyz[:,2]
ok=np.isfinite(u)&(al>.02)&(u>-.12)&(u<1.12)&(v>-.12)&(v<1.12)
P=np.stack([u,v,d,A,B,D,al,*col.T],1)
def draw(P,cam,col=None,W=W,want=False,res=None):
    u,v,d,A,B,D,al=P[:,:7].T; col=P[:,7:10] if col is None else col
    cx,cy,cz=cam; z=1/d; m=z/(z-cz)*(ZC-cz)/ZC
    uu=.5+m*(u-.5)+F*m*(cx/(ZC-cz)*z*0) ; 
    k=F*(ZC-cz)/ZC
    uu=.5+m*(u-.5)-k*cx/(z-cz)+F*cx/ZC; vv=.5+m*(v-.5)-k*cy/(z-cz)+F*cy/ZC
    s=(m*W)**2; A2,B2,D2=A*s,B*s,D*s; bl=.06
    al2=al*np.sqrt((A2*D2-B2*B2)/((A2+bl)*(D2+bl)-B2*B2)); order=np.argsort(-d,kind='stable')
    args=(order,uu*W,vv*W,A2+bl,B2,D2+bl,al2)
    if res is not None:
        num=np.zeros((len(P),3));den=np.zeros(len(P)); backproj(*args,W,res,num,den); return num,den
    con=np.zeros(len(P));T=np.ones((W,W));img=np.zeros((W,W,3)); render(*args,np.ascontiguousarray(col),W,con,T,img); return img,T,con
Q=P.copy(); Q[~ok,6]=0; Q[~np.isfinite(Q)]=0; Q[Q[:,2]==0,2]=.5
tgt=[draw(Q,c)[0] for c in VS]
photo=lin(np.asarray(Image.open(PHOTO).convert('RGB').resize((W,W),Image.LANCZOS))/255.)
# hidden splats go first so that they do not block or pollute merges
con=np.max([draw(Q,c)[2] for c in VS],0); ok&=con>.06; print('visible',ok.sum())
def merge(P,ok,fz,ban):
    out=[P[-xn:][ok[-xn:]]]; fo=[fz[-xn:][ok[-xn:]]]; G=P[:-xn].reshape(2,768,768,10); O=ok[:-xn].reshape(2,768,768); Z=fz[:-xn].reshape(2,768,768)
    n=768; X=ban
    for lvl in range(3):
        g=G.reshape(2,n//2,2,n//2,2,10).transpose(0,1,3,2,4,5).reshape(2,n//2,n//2,4,10); o=O.reshape(2,n//2,2,n//2,2).transpose(0,1,3,2,4).reshape(2,n//2,n//2,4)
        fz4=Z.reshape(2,n//2,2,n//2,2).transpose(0,1,3,2,4).reshape(2,n//2,n//2,4)
        c=srgb(g[...,7:10]); x=X.reshape(2,n//2,2,n//2,2).any((2,4)); can=~x&o.all(-1)&((c.max(3)-c.min(3)).max(-1)<TH)&(np.ptp(g[...,2],axis=-1)<.025)&(np.ptp(g[...,6],axis=-1)<OP)
        area=np.sqrt(np.maximum(g[...,3]*g[...,5]-g[...,4]**2,1e-16)); tau=-np.log(1-np.minimum(g[...,6],.995)); w=area*tau; ws=w.sum(-1); wn=w/np.maximum(ws,1e-20)[...,None]
        N=(g*wn[...,None]).sum(3); du=g[...,0]-N[...,None,0]; dv=g[...,1]-N[...,None,1]
        N[...,3]+=(wn*du*du).sum(-1);N[...,4]+=(wn*du*dv).sum(-1);N[...,5]+=(wn*dv*dv).sum(-1)
        N[...,6]=1-np.exp(-ws/np.sqrt(np.maximum(N[...,3]*N[...,5]-N[...,4]**2,1e-16)))
        rest=o&~can[...,None]; out.append(g[rest]); fo.append(fz4[rest]); G,O,Z,X=N,can,fz4.any(-1),x; n//=2
        print(' level',lvl,'merged',can.sum())
    out.append(G[O]); fo.append(Z[O]); return np.concatenate(out),np.concatenate(fo)
ban=np.zeros((2,768,768),bool)
for turn in range(5):
    M,fz=merge(Q,ok,frozen,ban)
    con=np.max([draw(M,c)[2] for c in VS],0); k=con>KEEP; M,fz=M[k],fz[k]
    # merging can open cracks where the splats are irregular: look for them, and leave those cells alone
    new=np.zeros(2*768*768,bool)
    for c,t in zip(VS,tgt):
        e=cv2.dilate(np.abs(srgb(draw(M,c)[0])-srgb(t)).max(-1).astype(np.float32),np.ones((7,7),np.uint8))
        z=1/Q[:-xn,2]; m=z/(z-c[2])*(ZC-c[2])/ZC; kk=F*(ZC-c[2])/ZC
        x=.5+m*(Q[:-xn,0]-.5)-kk*c[0]/(z-c[2])+F*c[0]/ZC; y=.5+m*(Q[:-xn,1]-.5)-kk*c[1]/(z-c[2])+F*c[1]/ZC
        ins=(x>0)&(x<1)&(y>0)&(y<1); bad=np.zeros(len(x),bool); bad[ins]=e[(y[ins]*W).astype(int),(x[ins]*W).astype(int)]>CRACK
        new=new|bad
    ban|=new.reshape(2,768,768); print('turn',turn,len(M),'banned',ban.mean())
HO=[(.022,.014,.055),(-.04,-.02,.055),(.04,.025,.055),(-.015,.02,.03)]; hot=[draw(Q,c)[0] for c in HO]
def held(M):
    e=np.concatenate([np.abs(srgb(draw(M,c)[0])-srgb(t)).max(-1).ravel() for c,t in zip(HO,hot)]); print('HELD p99.9 %.3f  >.1: %.0f ppm  >.2: %.0f ppm'%(np.percentile(e,99.9),(e>.1).mean()*1e6,(e>.2).mean()*1e6))
def psnr(a,b): return -10*np.log10(np.mean((srgb(a)-srgb(b))**2))
def rep(M,t): print(t,'photo %.2f'%psnr(draw(M,VS[0])[0],photo),'views',['%.1f'%psnr(draw(M,c)[0],i) for c,i in zip(VS,tgt)][1:])
rep(M,'pre ')
C0_=M[:,7:10].copy()
for it in range(10):
    num=0;den=0
    for j,c in enumerate(VS):
        t=photo if j==0 else tgt[j]; wt=3. if j==0 else .5
        n,dn=draw(M,c,res=(t-draw(M,c)[0])); num=num+wt*n; den=den+wt*dn
    # damped and bounded: a splat that is barely seen here must keep the model's colour, or parallax shows it as a speck
    step=1.3*num/(den+1.5)[:,None]; M[~fz,7:10]=np.clip(np.clip(M[:,7:10]+step,C0_*.8-.012,C0_*1.25+.012),0,1)[~fz]
rep(M,'post')
# quantise. scan order: by 24-px tiles, so neighbours stay close and deltas compress
tile=(np.floor(M[:,1]*48)*200+np.floor(M[:,0]*48)).astype(int); M=M[np.lexsort((M[:,0],np.round(M[:,1]*768),tile))]
u16=lambda x: np.clip(np.round(x*65535),0,65535).astype(np.uint16)
DLO,DHI=M[:,2].min(),M[:,2].max()
cols=[u16((M[:,0]+.125)/1.25),u16((M[:,1]+.125)/1.25),u16((M[:,2]-DLO)/(DHI-DLO))]
sx=np.sqrt(M[:,3]);sy=np.sqrt(M[:,5]);rho=M[:,4]/(sx*sy)
LO,HI=np.log2(2e-4),np.log2(4e-2)
b8=lambda x: np.clip(np.round(x*255),0,255).astype(np.uint8)
c8=b8(srgb(M[:,7:10]))
by=[b8((np.log2(sx)-LO)/(HI-LO)),b8((np.log2(sy)-LO)/(HI-LO)),b8(rho*.5+.5),b8(M[:,6]),c8[:,1],c8[:,0]-c8[:,1],c8[:,2]-c8[:,1]]
def dl(x): return np.diff(x,prepend=x.dtype.type(0))
raw=np.array([len(M)],np.uint32).tobytes()+np.array([DLO,DHI],np.float32).tobytes()
for x in cols:
    e=dl(x); e=((e.astype(np.int16).astype(np.int32)<<1)^(e.astype(np.int16).astype(np.int32)>>15)).astype(np.uint16)
    raw+=(e>>8).astype(np.uint8).tobytes()+(e&255).astype(np.uint8).tobytes()
for i,x in enumerate(by): raw+=(dl(x) if i in(4,5,6) else x).tobytes()
z=gzip.compress(raw,9,mtime=0); open(OUT,'wb').write(z)
R=M.copy()
R[:,0]=cols[0]/65535*1.25-.125;R[:,1]=cols[1]/65535*1.25-.125;R[:,2]=cols[2]/65535*(DHI-DLO)+DLO
qx=2**(by[0]/255*(HI-LO)+LO);qy=2**(by[1]/255*(HI-LO)+LO);r=np.clip(by[2]/255*2-1,-.98,.98);R[:,3]=qx**2;R[:,5]=qy**2;R[:,4]=r*qx*qy;R[:,6]=by[3]/255;R[:,7:]=lin(c8/255.)
rep(R,'quant'); held(R); print(len(M),'splats',len(raw),'raw',len(z),'gz')
