// fire.c: a small 3D combustion simulator. fire MODE OUT  (MODE = car | pool | blast). Writes 64 tiles of raw float triples: flame glow, how solid the smoke is, how lit the smoke is.
// gcc -O3 -march=native -ffast-math -fopenmp fire.c -o fire -lm
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define I(x,y,z) ((size_t)(z)*NX*NY+(size_t)(y)*NX+(x))
static int NX,NY,NZ; static size_t N;
typedef float *F;
static F nf(void){return calloc(N,sizeof(float));}
static inline float cl(float a,float l,float h){return a<l?l:a>h?h:a;}
static inline float tri(const float*f,float x,float y,float z){x=cl(x,0,NX-1.001f);y=cl(y,0,NY-1.001f);z=cl(z,0,NZ-1.001f);int i=x,j=y,k=z;float a=x-i,b=y-j,c=z-k;const float*p=f+I(i,j,k);size_t sy=NX,sz=(size_t)NX*NY;
 float c0=(p[0]*(1-a)+p[1]*a)*(1-b)+(p[sy]*(1-a)+p[sy+1]*a)*b,c1=(p[sz]*(1-a)+p[sz+1]*a)*(1-b)+(p[sz+sy]*(1-a)+p[sz+sy+1]*a)*b;return c0*(1-c)+c1*c;}
// value noise
static unsigned hs(int x,int y,int z,int w){unsigned h=x*374761393u+y*668265263u+z*2147483647u+w*1274126177u;h=(h^(h>>13))*1274126177u;return h^(h>>16);}
static float vn(float x,float y,float z,int s){int i=floorf(x),j=floorf(y),k=floorf(z);float a=x-i,b=y-j,c=z-k;a=a*a*(3-2*a);b=b*b*(3-2*b);c=c*c*(3-2*c);
#define H(p,q,r) ((hs(i+p,j+q,k+r,s)&65535)/65535.f)
 return ((H(0,0,0)*(1-a)+H(1,0,0)*a)*(1-b)+(H(0,1,0)*(1-a)+H(1,1,0)*a)*b)*(1-c)+((H(0,0,1)*(1-a)+H(1,0,1)*a)*(1-b)+(H(0,1,1)*(1-a)+H(1,1,1)*a)*b)*c;}
static float fb(float x,float y,float z,int s){return vn(x,y,z,s)*.55f+vn(x*2.1f,y*2.1f,z*2.1f,s+1)*.3f+vn(x*4.3f,y*4.3f,z*4.3f,s+2)*.15f;}
static F u,v,w,u1,v1,w1,T,Fu,S,q0,q1,p,dv,cx,cy,cz,cm;
static void adv(F d,const float*s,const float*U,const float*V,const float*W,float dt,int mac){
 #pragma omp parallel for schedule(static)
 for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){size_t i=I(x,y,z);q0[i]=tri(s,x-U[i]*dt,y-V[i]*dt,z-W[i]*dt);}
 if(!mac){memcpy(d,q0,N*4);return;}
 #pragma omp parallel for schedule(static)
 for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){size_t i=I(x,y,z);q1[i]=tri(q0,x+U[i]*dt,y+V[i]*dt,z+W[i]*dt);}
 #pragma omp parallel for schedule(static)
 for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){size_t i=I(x,y,z);float r=q0[i]+.5f*(s[i]-q1[i]);int a=cl(x-U[i]*dt,0,NX-2),b=cl(y-V[i]*dt,0,NY-2),c=cl(z-W[i]*dt,0,NZ-2);const float*P=s+I(a,b,c);float lo=1e9,hi=-1e9;for(int k=0;k<2;k++)for(int j=0;j<2;j++)for(int h=0;h<2;h++){float t=P[h+j*NX+k*(size_t)NX*NY];if(t<lo)lo=t;if(t>hi)hi=t;}q1[i]=0;d[i]=r<lo||r>hi?q0[i]:r;}
}
static void project(float*div0,int it){size_t sy=NX,sz=(size_t)NX*NY;
 #pragma omp parallel for
 for(int z=1;z<NZ-1;z++)for(int y=1;y<NY-1;y++)for(int x=1;x<NX-1;x++){size_t i=I(x,y,z);dv[i]=.5f*(u[i+1]-u[i-1]+v[i+sy]-v[i-sy]+w[i+sz]-w[i-sz])-(div0?div0[i]:0);}
 for(int k=0;k<it;k++)for(int c=0;c<2;c++){
  #pragma omp parallel for
  for(int z=1;z<NZ-1;z++)for(int y=1;y<NY-1;y++){size_t i=I(1+((y+z+c)&1),y,z);float bl=y==1?1:0;for(int x=1+((y+z+c)&1);x<NX-1;x+=2,i+=2){float g=(p[i-1]+p[i+1]+(bl?p[i]:p[i-sy])+p[i+sy]+p[i-sz]+p[i+sz]-dv[i])/6.f;p[i]+=1.75f*(g-p[i]);}}}
 #pragma omp parallel for
 for(int z=1;z<NZ-1;z++)for(int y=1;y<NY-1;y++)for(int x=1;x<NX-1;x++){size_t i=I(x,y,z);u[i]-=.5f*(p[i+1]-p[i-1]);v[i]-=.5f*(p[i+sy]-(y==1?p[i]:p[i-sy]));w[i]-=.5f*(p[i+sz]-p[i-sz]);}
}
int main(int ac,char**av){
 int mode=!strcmp(av[1],"car")?0:!strcmp(av[1],"pool")?1:2; int q=ac>3?atoi(av[3]):1; // q=2 : half size, quick look
 if(mode==0){NX=144;NY=176;NZ=96;}else if(mode==1){NX=208;NY=104;NZ=80;}else{NX=176;NY=176;NZ=160;} NX/=q;NY/=q;NZ/=q;NX&=~1;NY&=~1;NZ&=~1; N=(size_t)NX*NY*NZ;
 F*A[]={&u,&v,&w,&u1,&v1,&w1,&T,&Fu,&S,&q0,&q1,&p,&dv,&cx,&cy,&cz,&cm};for(int i=0;i<17;i++)*A[i]=nf(); F ex=nf(),sh=nf();
 // world units: cells per metre
 float cpm=(mode==0?144/3.4f:mode==1?208/4.2f:176/13.5f)/q, dt=mode==2?1/60.f:1/60.f; int sub=mode==2?1:1; int perFrame=mode==2?3:2,warm=mode==2?0:150,fr=mode==2?64:80; // frames 1/20 s for the blast, 1/30 s for loops
 int TW=256,TH=mode==1?128:256; float*out=malloc(sizeof(float)*3*TW*TH*fr); size_t sy=NX,sz=(size_t)NX*NY;
 if(mode==2){float c0=NX/2.f,h0=1.5f*cpm,c2=NZ/2.f;
  #pragma omp parallel for
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){size_t i=I(x,y,z);float X=(x-c0)/cpm,Y=(y-h0)/cpm,Z=(z-c2)/cpm,l=sqrtf(X*X+Y*Y+Z*Z)+1e-4f,n=fb(X/l*2.6f+9,Y/l*2.6f+9,Z/l*2.6f+9,3),r=1.15f+2.1f*n*n*2; if(l<r){float k=1-l/r;float n2=fb(X*1.9f+4,Y*1.9f+4,Z*1.9f+4,23),n3=fb(X*5.5f,Y*5.5f,Z*5.5f,29);Fu[i]=1.5f*(.35f+k)*cl(.1f+2.6f*(n2-.25f)*(.45f+1.1f*n3),.02f,2.f);T[i]=.7f+1.5f*n2*(.5f+n3);float s=(9+16*n*n*2)*cpm*(l/r+.15f);s*=.45f+1.1f*n3;u[i]=X/l*s+(n2-.5f)*9*cpm;v[i]=(Y/l*.8f+.35f)*s;w[i]=Z/l*s+(n3-.5f)*9*cpm;S[i]=.1f+.9f*n3*n3;}}
 }
 for(int f=-warm;f<fr*perFrame;f++){float t=(f+warm)*dt;
  // forces: hot gas rises, the curl of the flow is kept alive, gusts lean on it
  float buo=(mode==2?7.5f:mode==1?9.5f:12.5f)*cpm, vc=mode==2?.32f:.30f;
  #pragma omp parallel for
  for(int z=1;z<NZ-1;z++)for(int y=1;y<NY-1;y++)for(int x=1;x<NX-1;x++){size_t i=I(x,y,z);cx[i]=.5f*(w[i+sy]-w[i-sy]-v[i+sz]+v[i-sz]);cy[i]=.5f*(u[i+sz]-u[i-sz]-w[i+1]+w[i-1]);cz[i]=.5f*(v[i+1]-v[i-1]-u[i+sy]+u[i-sy]);cm[i]=sqrtf(cx[i]*cx[i]+cy[i]*cy[i]+cz[i]*cz[i]);}
  #pragma omp parallel for
  for(int z=2;z<NZ-2;z++)for(int y=2;y<NY-2;y++)for(int x=2;x<NX-2;x++){size_t i=I(x,y,z);float gx=cm[i+1]-cm[i-1],gy=cm[i+sy]-cm[i-sy],gz=cm[i+sz]-cm[i-sz],l=1/(sqrtf(gx*gx+gy*gy+gz*gz)+1e-3f);gx*=l;gy*=l;gz*=l;float act=cl(T[i]*2+S[i]*.6f,0,1)*vc;
   u[i]+=dt*act*(gy*cz[i]-gz*cy[i])*60*.2f;v[i]+=dt*(act*(gz*cx[i]-gx*cz[i])*60*.2f+buo*T[i]-.3f*cpm*S[i]*(mode==2));w[i]+=dt*act*(gx*cy[i]-gy*cx[i])*60*.2f;
   if(mode<2&&y<NY*.9f){float m=1/cpm,a=cl(T[i]*1.5f,0,1)*cpm*(mode?17.f:20.f),X=x*m*2.7f,Y=y*m*1.7f-t*4.5f,Z=z*m*2.7f;u[i]+=dt*a*(vn(X,Y,Z,40)-.5f+.6f*(vn(X*2.3f,Y*2.3f,Z*2.3f,42)-.5f));w[i]+=dt*a*(vn(X+50,Y,Z,41)-.5f+.6f*(vn(X*2.3f+9,Y*2.3f,Z*2.3f,43)-.5f));v[i]+=dt*a*.8f*(vn(X+20,Y,Z+31,44)-.45f);}}
  if(mode==2){float k0=expf(-t*.9f)*cpm*34.f;
   #pragma omp parallel for
   for(int z=2;z<NZ-2;z++)for(int y=2;y<NY-2;y++)for(int x=2;x<NX-2;x++){size_t i=I(x,y,z);float a=cl(T[i]+S[i]*.5f,0,1);if(a<.02f)continue;a*=k0;float m=1/cpm,X=x*m,Y=y*m-t*1.3f,Z=z*m;
    #define G3(o,sd) ((vn(X*1.1f+o,Y*1.1f,Z*1.1f,sd)-.5f)*.7f+(vn(X*2.6f+o,Y*2.6f,Z*2.6f,sd+1)-.5f)*.9f+(vn(X*5.5f+o,Y*5.5f,Z*5.5f,sd+2)-.5f)*.8f)
    u[i]+=dt*a*G3(0,60);v[i]+=dt*a*G3(17,64);w[i]+=dt*a*G3(31,68);}}
  // fuel supply for the loops: patchy vapour along the base
  if(mode<2){float hw=(mode==0?.98f:1.75f)*cpm,hd=(mode==0?.62f:.6f)*cpm;int hh=(mode==0?.30f:.14f)*cpm+1;
   #pragma omp parallel for
   for(int z=2;z<NZ-2;z++)for(int y=2;y<2+hh;y++)for(int x=2;x<NX-2;x++){float X=(x-NX/2.f)/hw,Z=(z-NZ/2.f)/hd,r=X*X+Z*Z;if(r>1)continue;size_t i=I(x,y,z);float n=fb(x*3.f/cpm*(mode?1.2f:1.f)+3,t*2.1f,z*3.f/cpm+7,11),k=cl((n-.46f)*6.f,0,1)*cl((1-r)*2.2f,0,1)*cl((hh*(.25f+1.1f*vn(x*5.f/cpm,t*3.f,z*5.f/cpm,19))-(y-2))*.35f,0,1);
    Fu[i]+=dt*k*(mode?8.f:13.f);T[i]=fmaxf(T[i],k*.6f);v[i]+=dt*k*14*cpm;}}
  // burning: fuel turns to heat and soot, gas swells, glowing gas cools fast, thin soot fades
  #pragma omp parallel for
  for(size_t i=0;i<N;i++){float b=T[i]>.12f?fminf(Fu[i],dt*(mode==2?1.5f:3.6f)*(.4f+Fu[i])):0;Fu[i]-=b;T[i]+=b*(mode==2?2.3f:2.5f);S[i]+=b*(mode==2?3.2f:.75f);ex[i]=b*(mode==2?9.f:5.f)*(mode==2?1:1)/dt*.10f;float tt=T[i];T[i]=fmaxf(0,tt-dt*(mode==2?.16f+.40f*tt*tt:1.5f+1.3f*tt*tt));if(T[i]>1.9f)T[i]=1.9f;S[i]*=1-dt*(mode==2?.10f:.5f);Fu[i]*=1-dt*.4f;}
  project(ex,q==2?24:36);
  // open sides: let it leave
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int e=0;e<2;e++){u[I(e,y,z)]=u[I(2,y,z)];u[I(NX-1-e,y,z)]=u[I(NX-3,y,z)];}
  #pragma omp parallel for
  for(int z=0;z<NZ;z++)for(int x=0;x<NX;x++){v[I(x,0,z)]=0;v[I(x,1,z)]=fmaxf(0,v[I(x,1,z)]);v[I(x,NY-1,z)]=v[I(x,NY-2,z)]=fmaxf(0,v[I(x,NY-3,z)]);}
  adv(u1,u,u,v,w,dt,1);adv(v1,v,u,v,w,dt,1);adv(w1,w,u,v,w,dt,1);
  adv(cx,T,u,v,w,dt,1);adv(cy,Fu,u,v,w,dt,1);adv(cz,S,u,v,w,dt,1);
  F t0=T;T=cx;cx=t0;t0=Fu;Fu=cy;cy=t0;t0=S;S=cz;cz=t0;t0=u;u=u1;u1=t0;t0=v;v=v1;v1=t0;t0=w;w=w1;w1=t0;
  float dr=1-dt*(mode==2?1.1f:.35f);
  #pragma omp parallel for
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){size_t i=I(x,y,z);u[i]*=dr;v[i]*=mode==2?1-dt*.5f:1;w[i]*=dr;int e=x<NX-1-x?x:NX-1-x;int e2=z<NZ-1-z?z:NZ-1-z;if(e2<e)e=e2;if(NY-1-y<e)e=NY-1-y;if(e<4){float k=e/4.f;T[i]*=k;S[i]*=k;Fu[i]*=k;}}
  if(f<0||f%perFrame!=perFrame-1)continue;
  int k=f/perFrame; // draw it: light from above and to one side through the soot, then straight through towards the viewer
  float sa=(mode==2?1.5f:.85f)/cpm*(mode==2?1.6f:1.5f), ea=(mode==2?.62f:2.6f)/cpm;
  #pragma omp parallel for
  for(int z=0;z<NZ;z++)for(int x=0;x<NX;x++)sh[I(x,NY-1,z)]=0;
  for(int y=NY-2;y>=0;y--)
   #pragma omp parallel for
   for(int z=0;z<NZ;z++)for(int x=0;x<NX;x++){float X=cl(x+.35f,0,NX-1.01f),Z=cl(z-.3f,1,NZ-1);int a=X;float r=X-a;int b=Z;size_t j=I(a,y+1,b);sh[I(x,y,z)]=(sh[j]*(1-r)+sh[j+1]*r)*.997f+S[I(x,y,z)]*sa*1.1f;}
  float*o=out+(size_t)3*TW*TH*k;
  #pragma omp parallel for
  for(int py=0;py<TH;py++)for(int px=0;px<TW;px++){float X=(px+.5f)/TW*NX-.5f,Y=(TH-py-.5f)/TH*NY-.5f,E=0,L=0,tr=1;
   for(float z=0;z<NZ-1;z+=.75f){float s=tri(S,X,Y,z),h=tri(T,X,Y,z);if(s<.003f&&h<.02f)continue;float a=1-expf(-s*sa*.75f);float g=cl((h-(mode==2?.10f:.16f))*1.5f,0,2);if(mode<2){float b=cl((h-.62f)/.7f,0,1);g=cl((h-.15f)*2.2f,0,1);g=g*g*(1.f-.55f*b)*cl((Y-1)/(.12f*NY)+.15f,0,1)*1.5f;}else g=g*g*g*3.2f;E+=tr*g*ea*.75f;L+=tr*a*expf(-tri(sh,X,Y,z)*.6f);tr*=1-a;}
   o[(py*TW+px)*3]=E;o[(py*TW+px)*3+1]=1-tr;o[(py*TW+px)*3+2]=1-tr>1e-3f?L/(1-tr):.5f;}
  if(k%8==0){fprintf(stderr,"%d ",k);fflush(stderr);}
 }
 FILE*g=fopen(av[2],"wb");fwrite(&TW,4,1,g);fwrite(&TH,4,1,g);fwrite(&fr,4,1,g);fwrite(out,4,(size_t)3*TW*TH*fr,g);fclose(g);return 0;}
