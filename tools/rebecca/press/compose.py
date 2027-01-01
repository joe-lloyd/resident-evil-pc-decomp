"""Grade the key art and set the title: every still the mod page and the site use.

  python3 compose.py <renders dir> <fonts dir> <kit dir>

<renders dir> is render.ts's output. <fonts dir> holds Libertinus 7.051's
static OTFs (github.com/alerque/libertinus, SIL OFL 1.1), the serif the
game's own HD text uses. Needs numpy and Pillow.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

RENDERS, FONTS, KIT = sys.argv[1:4]
DISPLAY = os.path.join(FONTS, "LibertinusSerifDisplay-Regular.otf")
REG = os.path.join(FONTS, "LibertinusSerif-Regular.otf")
WHITE=(236,232,224); RED=(196,38,30)

def grade(im, strength=1.0):
    a=np.asarray(im.convert('RGB')).astype(np.float32)/255
    h,w=a.shape[:2]
    l=a.mean(2,keepdims=True)
    a=l+(a-l)*1.12
    a=np.clip(a,0,1); a=a+0.16*strength*(a*a*(3-2*a)-a)*2          # contrast
    a=a*(1-0.02*strength)
    sh=np.clip(1-l*2.2,0,1); hi=np.clip((l-0.55)*2.2,0,1)
    a+=sh*np.array([-0.012,0.000,0.020])*strength + hi*np.array([0.030,0.004,-0.035])*strength
    y,x=np.mgrid[0:h,0:w]; r=np.hypot((x/w-0.5)*1.15,(y/h-0.5)*1.0)
    a*=(1-0.55*strength*np.clip(r-0.32,0,1)**1.4*2)[...,None]
    g=np.random.default_rng(5).normal(0,0.010,(h,w,1))
    return Image.fromarray((np.clip(a+g,0,1)*255).astype(np.uint8))

def shade_left(im, amount=0.62, reach=0.62, col=(9,13,17)):
    a=np.asarray(im).astype(np.float32); h,w=a.shape[:2]
    m=np.clip(1-np.arange(w)/(w*reach),0,1)**1.25*amount
    a=a*(1-m[None,:,None])+np.array(col)*m[None,:,None]
    return Image.fromarray(a.astype(np.uint8))

def text_mask(txt,font,track):
    f=font; x=0; pos=[]
    for i,c in enumerate(txt):
        pos.append(x); x+=f.getlength(txt[i:i+2])-(f.getlength(txt[i+1]) if i+1<len(txt) else 0)+track
    asc,desc=f.getmetrics(); im=Image.new('L',(int(x-track)+8,asc+desc),0); d=ImageDraw.Draw(im)
    for c,p in zip(txt,pos): d.text((p,0),c,font=f,fill=255)
    box=im.getbbox(); return im.crop(box)

def wear(mask,seed=3,amount=0.5):
    """Chip the letters' faces a little, as a photocopied police form is."""
    h,w=mask.size[1],mask.size[0]; r=np.random.default_rng(seed)
    def n(s): 
        q=r.random((max(2,int(h/s)+2),max(2,int(w/s)+2))).astype(np.float32)
        return np.asarray(Image.fromarray((q*255).astype(np.uint8)).resize((w,h),Image.BICUBIC)).astype(np.float32)/255
    k=max(1.0,h/110)
    v=0.55*n(3*k)+0.45*n(9*k); m=np.asarray(mask).astype(np.float32)/255
    hole=np.clip((v-0.735)*14,0,1)*amount
    return Image.fromarray((m*(1-hole)*255).astype(np.uint8))

def title(width):
    """The lockup, RGBA, `width` wide: RESIDENT EVIL over Rebecca's Day, the 0.5 as tall as both."""
    W=width*2
    big=ImageFont.truetype(DISPLAY,400); name=text_mask('RESIDENT EVIL',big,12); num=text_mask('0.5',ImageFont.truetype(DISPLAY,400),0)
    sub=text_mask('Rebecca’s Day',ImageFont.truetype(REG,400),4)
    # proportions: name row nh tall, gap, sub row; numeral spans the block
    nameW=W*0.735; nh=name.size[1]*nameW/name.size[0]; subh=nh*0.80; gap=nh*0.52
    H=nh+gap+subh
    numh=H; numW=num.size[0]*numh/num.size[1]; sp=W-nameW-numW
    k=1.0
    if sp<W*0.03: k=(W*0.97)/(nameW+numW); 
    nameW*=k; nh*=k; subh*=k; gap*=k; H*=k; numh*=k; numW*=k
    out=Image.new('RGBA',(W,int(H)+4),(0,0,0,0))
    def put(m,w,h,x,y,c,seed):
        m=wear(m.resize((int(w),int(h)),Image.LANCZOS),seed); out.paste(Image.new('RGBA',m.size,c+(255,)),(int(x),int(y)),m)
    put(name,nameW,nh,0,0,WHITE,3)
    sw=sub.size[0]*subh/sub.size[1]
    put(sub,sw,subh,0,nh+gap,WHITE,4)
    put(num,numW,numh,W-numW,0,RED,9)
    return out.resize((width,out.size[1]//2),Image.LANCZOS)

def stacked(width):
    """RESIDENT over EVIL 0.5, justified to one width, Rebecca's Day under them."""
    W=width*2; f=ImageFont.truetype(DISPLAY,400)
    one=text_mask('RESIDENT',f,10); evil=text_mask('EVIL',f,10); num=text_mask('0.5',f,0); sub=text_mask('Rebecca’s Day',ImageFont.truetype(REG,400),4)
    h1=one.size[1]*W/one.size[0]; gap=h1*0.26
    space=0.42
    h2=W/(evil.size[0]/evil.size[1]+num.size[0]/num.size[1]+space)
    h3=h1*0.60; out=Image.new('RGBA',(W,int(h1+gap+h2+gap*1.7+h3)+6),(0,0,0,0))
    def put(m,h,x,y,c,seed):
        w=m.size[0]*h/m.size[1]; m=wear(m.resize((int(w),int(h)),Image.LANCZOS),seed); out.paste(Image.new('RGBA',m.size,c+(255,)),(int(x),int(y)),m); return w
    put(one,h1,0,0,WHITE,3); put(evil,h2,0,h1+gap,WHITE,5); nw=num.size[0]*h2/num.size[1]; put(num,h2,W-nw,h1+gap,RED,9)
    put(sub,h3,4,h1+gap+h2+gap*1.7,WHITE,4)
    return out.resize((width,out.size[1]//2),Image.LANCZOS)

def line(txt,size,col=WHITE,track=0,font=REG):
    m=text_mask(txt,ImageFont.truetype(font,size*2),track*2); o=Image.new('RGBA',m.size,col+(0,)); o.putalpha(m); return o.resize((m.size[0]//2,m.size[1]//2),Image.LANCZOS)

def lay(im,t,x,y,shadow=14,dark=150):
    x,y=int(x),int(y); im=im.convert('RGBA'); s=Image.new('L',im.size,0); s.paste(t.getchannel('A'),(x,y)); s=s.filter(ImageFilter.GaussianBlur(shadow)).point(lambda v:min(255,int(v*dark/100)))
    k=Image.new('RGBA',im.size,(4,7,9,255)); im=Image.composite(k,im,s.point(lambda v:int(v*0.6))); im.alpha_composite(t,(x,y)); return im.convert('RGB')

if __name__=='__main__':
    A=os.path.join(RENDERS, ''); O=os.path.join(KIT, ''); os.makedirs(O, exist_ok=True)
    base=grade(Image.open(A+'key-16x9.png')); base.save(O+'keyart-clean-2560x1440.png')
    k=shade_left(base,.62,.62); t=stacked(1220); k=lay(k,t,140,430); k=lay(k,line('Billy is gone.',72),146,430+t.size[1]+96)
    k.resize((1920,1080),Image.LANCZOS).save(O+'nexus-main-1920x1080.png')
    c=shade_left(base.crop((0,48,2560,48+1344)),.62,.62); t=stacked(1180); c=lay(c,t,140,370); c=lay(c,line('Billy is gone.',72),146,370+t.size[1]+90); c.resize((1200,630),Image.LANCZOS).save(O+'social-1200x630.png')
    h=shade_left(grade(Image.open(A+'key-header.png')),.62,.66); t=title(1330); h=lay(h,t,120,230)
    h=lay(h,line('Billy is gone.',52),124,230+t.size[1]+66); h.save(O+'nexus-header@2x-2600x744.png'); h.resize((1300,372),Image.LANCZOS).save(O+'nexus-header-1300x372.png')
    # The site dims its cards and fades their lower half, so this one is brighter and framed closer.
    c=Image.open(A+'key-16x9.png').convert('RGB').crop((520,130,2520,1380)); c=grade(c,.55)
    c=Image.fromarray((np.clip((np.asarray(c).astype(np.float32)/255)**0.86*1.10,0,1)*255).astype(np.uint8)); c.resize((1600,1000),Image.LANCZOS).save(O+'site-thumb-1600x1000.png')
    c=shade_left(grade(Image.open(A+'key-8x5.png')),.62,.62); t=stacked(1130); c=lay(c,t,130,470); c=lay(c,line('Billy is gone.',68),136,470+t.size[1]+90); c.resize((1600,1000),Image.LANCZOS).save(O+'site-thumb-titled-1600x1000.png')
    title(2000).save(O+'title-wide.png'); stacked(1600).save(O+'title-stacked.png')
