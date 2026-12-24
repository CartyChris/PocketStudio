// Picture filters for the exported player (WebGL2, one pass each). Written for this project.
export type FilterId = 'sharp' | 'crt' | 'lcd' | 'smooth';
export interface Filter { id: FilterId; name: string; hint: string; frag: string }

/** One big triangle; v is flipped because pictures start at the top. */
export const VERT = `#version 300 es
out vec2 uv;
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;

const HEAD = `#version 300 es
precision highp float;precision highp int;
uniform sampler2D tex;uniform vec2 src;uniform vec2 dst;in vec2 uv;out vec4 o;
// Sharp-bilinear: flat pixels with exactly one screen pixel of blending at their edges, so uneven scales do not shimmer.
vec3 sharp(vec2 p){vec2 t=p*src,s=max(dst/src,vec2(1.)),c=fract(t)-.5,r=.5-.5/s;return texture(tex,(floor(t)+(c-clamp(c,-r,r))*s+.5)/src).rgb;}
`;

const SHARP = HEAD + `void main(){o=vec4(sharp(uv),1.);}`;

// Beam width grows with brightness; the mask is measured in screen pixels and fades out when lines get too small to show it.
const CRT = HEAD + `
vec3 lin(vec3 c){return c*c;}
void main(){
  vec2 q=uv*2.-1.;q*=1.+q.yx*q.yx*vec2(.018,.026);vec2 p=q*.5+.5;
  vec2 e=smoothstep(vec2(0.),vec2(2.5)/dst,p)*smoothstep(vec2(0.),vec2(2.5)/dst,1.-p);
  float ly=p.y*src.y,row=floor(ly-.5)+.5,size=dst.y/src.y;vec3 sum=vec3(0.);
  for(int i=0;i<2;i++){float y=row+float(i),d=ly-y;vec2 a=vec2(p.x,y/src.y);float b=.55/src.x;
    vec3 c=lin(texture(tex,a).rgb)*.6+lin(texture(tex,a-vec2(b,0.)).rgb)*.2+lin(texture(tex,a+vec2(b,0.)).rgb)*.2;
    vec3 w=mix(vec3(.24),vec3(.42),c);sum+=c*exp(-d*d/(w*w*2.))*(1.18-.12*c);}
  vec3 flat_=lin(texture(tex,p).rgb);
  vec3 col=mix(flat_,sum,smoothstep(1.6,3.,size));
  float m=mod(gl_FragCoord.x,3.);vec3 mask=vec3(m<1.?1.12:.92,m>=1.&&m<2.?1.12:.92,m>=2.?1.12:.92);
  col*=mix(vec3(1.),mask,smoothstep(1.6,3.,size));
  col*=1.-.16*dot(q,q)*.5;
  o=vec4(sqrt(max(col*1.14,0.))*e.x*e.y,1.);
}`;

const LCD = HEAD + `
void main(){
  vec2 t=uv*src,s=dst/src,f=fract(t);vec3 c=texture(tex,(floor(t)+.5)/src).rgb;
  vec2 w=clamp(1.1/s,.06,.34),g=smoothstep(vec2(0.),w,f)*smoothstep(vec2(0.),w,1.-f);
  float grid=mix(1.,.62+.38*g.x*g.y,smoothstep(1.8,3.,min(s.x,s.y)));
  vec3 sub=1.+.07*vec3(cos((f.x-.17)*6.2832),cos((f.x-.5)*6.2832),cos((f.x-.83)*6.2832));
  o=vec4(c*grid*mix(vec3(1.),sub,smoothstep(3.,5.,s.x))*1.05,1.);
}`;

// Edge-directed pixel-art upscaler in the xBR family: looks at a 5x5 neighbourhood, decides for each corner of the pixel whether
// a diagonal edge crosses it, and paints the far side with the neighbour's colour along an anti-aliased line (45, 27 and 63 degrees).
const SMOOTH = HEAD + `
vec3 c[25];int k_;
int at(int x,int y){for(int i=0;i<k_;i++){int t=x;x=-y;y=t;}return (y+2)*5+x+2;}
float d(int a,int b){vec3 v=c[a]-c[b];return abs(dot(v,vec3(.299,.587,.114)))*1.6+abs(dot(v,vec3(.5,-.419,-.081)))*.8+abs(dot(v,vec3(-.169,-.331,.5)))*.5;}
bool ne(int a,int b){return d(a,b)>.035;}
void main(){
  vec2 t=uv*src;ivec2 b=ivec2(floor(t)),hi=ivec2(src)-1;vec2 f0=fract(t)-.5;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++)if(abs(x)+abs(y)<4)c[(y+2)*5+x+2]=texelFetch(tex,clamp(b+ivec2(x,y),ivec2(0),hi),0).rgb;
  float aa=clamp(.75*src.x/dst.x,.04,.5);vec3 res=c[12];
  for(int k=0;k<4;k++){
    k_=k;vec2 f=f0;for(int i=0;i<k;i++)f=vec2(f.y,-f.x);
    if(f.x+f.y<-.1)continue;f+=.5;
    int E=12,B=at(0,-1),C=at(1,-1),D=at(-1,0),F=at(1,0),G=at(-1,1),H=at(0,1),I=at(1,1),F4=at(2,0),I4=at(2,1),H5=at(0,2),I5=at(1,2);
    if(!ne(E,F)||!ne(E,H))continue;
    float along=d(E,C)+d(E,G)+d(I,H5)+d(I,F4)+4.*d(H,F),across=d(H,D)+d(H,I5)+d(F,I4)+d(F,B)+4.*d(E,I);
    if(along>=across)continue;
    float fg=d(F,G),hc=d(H,C);
    float w=smoothstep(1.5-aa,1.5+aa,f.x+f.y);
    if(2.*fg<=hc&&ne(E,G)&&ne(D,G))w=max(w,smoothstep(1.-aa,1.+aa,f.y+.5*f.x));
    if(fg>=2.*hc&&ne(E,C)&&ne(B,C))w=max(w,smoothstep(2.-aa*2.,2.+aa*2.,f.y+2.*f.x));
    res=mix(res,d(E,F)<=d(E,H)?c[F]:c[H],w);
  }
  o=vec4(res,1.);
}`;

export const FILTERS: Filter[] = [
  { id: 'sharp', name: 'Sharp', hint: 'Clean, even pixels', frag: SHARP },
  { id: 'crt', name: 'CRT', hint: 'Old television', frag: CRT },
  { id: 'lcd', name: 'LCD', hint: 'Handheld screen', frag: LCD },
  { id: 'smooth', name: 'Smooth', hint: 'Rounded edges', frag: SMOOTH }
];
