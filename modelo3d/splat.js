/* Lee el modelo (Splat PLY), lo limpia, lo endereza y lo comprime para que abra en celular. Sin servidor. */
(function(){"use strict";
var C0=.28209479177387814,T={float:[4,"getFloat32"],float32:[4,"getFloat32"],double:[8,"getFloat64"],uchar:[1,"getUint8"],uint8:[1,"getUint8"],char:[1,"getInt8"],ushort:[2,"getUint16"],short:[2,"getInt16"],uint:[4,"getUint32"],int:[4,"getInt32"]};
function cab(buf){var t=new TextDecoder("latin1").decode(new Uint8Array(buf,0,Math.min(buf.byteLength,20000))),f=t.indexOf("end_header\n"),n=11;if(f<0){f=t.indexOf("end_header\r\n");n=12}if(t.slice(0,3)!=="ply"||f<0)throw Error("El archivo no es un PLY válido o está incompleto.");
  var el=[],fm="";t.slice(0,f).split(/\r?\n/).forEach(function(l){var w=l.trim().split(/\s+/);if(w[0]==="format")fm=w[1];if(w[0]==="element")el.push({n:w[1],c:+w[2],p:[]});if(w[0]==="property"&&el.length){if(w[1]==="list")el[el.length-1].lista=1;else el[el.length-1].p.push([w[2],w[1]])}});return{el:el,fm:fm,ini:f+n}}
function lee(buf){var h=cab(buf);if(h.el.some(function(e){return e.n==="chunk"}))return{comprimido:true};if(h.fm!=="binary_little_endian")throw Error("Este PLY no es binario. Expórtalo otra vez como Splat PLY.");
  var v=h.el[0];if(!v||v.n!=="vertex")throw Error("Este PLY no trae un modelo que pueda leer.");var o=0,of={};v.p.forEach(function(p){var t=T[p[1]];if(!t)throw Error("Este PLY trae un tipo de dato que no reconozco.");of[p[0]]=[o,t[1]];o+=t[0]});
  var need=["x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3"];if(need.some(function(k){return!of[k]}))throw Error("Este PLY es una nube de puntos normal. En tu programa elige exportar como Splat PLY.");
  if(h.ini+o*v.c>buf.byteLength)throw Error("El archivo está incompleto. Vuelve a exportarlo.");
  var d=new DataView(buf,h.ini),n=v.c,a=need.map(function(k){var f=new Float32Array(n),q=of[k],m=q[1];for(var i=0;i<n;i++)f[i]=d[m](i*o+q[0],true);return f});return{n:n,a:a}}
function med(f,q,idx){var s=[],m=idx.length,p=Math.max(1,Math.floor(m/20000));for(var i=0;i<m;i+=p)s.push(f[idx[i]]);s.sort(function(a,b){return a-b});return s[Math.min(s.length-1,Math.floor(q*s.length))]}
function centro(m){if(m.c)return m.c;var ix=new Uint32Array(m.n);for(var i=0;i<m.n;i++)ix[i]=i;var c=[0,1,2].map(function(k){return med(m.a[k],.5,ix)}),r=new Float32Array(m.n);for(i=0;i<m.n;i++)r[i]=Math.hypot(m.a[0][i]-c[0],m.a[1][i]-c[1],m.a[2][i]-c[2]);m.c=c;m.r=r;m.rad=Math.max(1e-4,med(r,.95,ix));return c}
function mor(x){x&=1023;x=(x|x<<16)&0x30000ff;x=(x|x<<8)&0x300f00f;x=(x|x<<4)&0x30c30c3;return(x|x<<2)&0x9249249}
function qmul(a,b){return[a[0]*b[0]-a[1]*b[1]-a[2]*b[2]-a[3]*b[3],a[0]*b[1]+a[1]*b[0]+a[2]*b[3]-a[3]*b[2],a[0]*b[2]-a[1]*b[3]+a[2]*b[0]+a[3]*b[1],a[0]*b[3]+a[1]*b[2]-a[2]*b[1]+a[3]*b[0]]}
/* o: {max, recorte (0 a 1), gx, gz (grados)}. Regresa el PLY comprimido y el encuadre de la cámara. */
function comprime(m,o){centro(m);var a=m.a,i,sel=[],lim=o.recorte>=1?Infinity:m.rad*Math.max(.1,o.recorte)*1.15;
  for(i=0;i<m.n;i++){if(!(m.r[i]<=lim))continue;if(1/(1+Math.exp(-a[6][i]))<.02)continue;if(!isFinite(a[7][i]+a[8][i]+a[9][i]+a[3][i]+a[4][i]+a[5][i]+a[10][i]))continue;sel.push(i)}
  if(!sel.length)throw Error("Con ese recorte no queda nada del modelo.");
  if(sel.length>o.max){var w=new Float32Array(m.n);sel.forEach(function(k){w[k]=Math.exp((a[7][k]+a[8][k]+a[9][k])*.5)/(1+Math.exp(-a[6][k]))});sel.sort(function(p,q){return w[q]-w[p]});sel.length=o.max}
  var n=sel.length,c=m.c,ax=(o.gx||0)*Math.PI/360,az=(o.gz||0)*Math.PI/360,G=qmul([Math.cos(az),0,0,Math.sin(az)],[Math.cos(ax),Math.sin(ax),0,0]),P=[new Float32Array(n),new Float32Array(n),new Float32Array(n)],mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9],k;
  for(i=0;i<n;i++){var s=sel[i],v=qmul(qmul(G,[0,a[0][s]-c[0],a[1][s]-c[1],a[2][s]-c[2]]),[G[0],-G[1],-G[2],-G[3]]);for(k=0;k<3;k++){P[k][i]=v[k+1];if(v[k+1]<mn[k])mn[k]=v[k+1];if(v[k+1]>mx[k])mx[k]=v[k+1]}}
  var cod=new Uint32Array(n),or=new Uint32Array(n);for(i=0;i<n;i++){or[i]=i;cod[i]=(mor((P[0][i]-mn[0])/(mx[0]-mn[0]||1)*1023)|mor((P[1][i]-mn[1])/(mx[1]-mn[1]||1)*1023)<<1|mor((P[2][i]-mn[2])/(mx[2]-mn[2]||1)*1023)<<2)>>>0}or.sort(function(p,q){return cod[p]-cod[q]});
  var nc=Math.ceil(n/256),cp=["min_x","min_y","min_z","max_x","max_y","max_z","min_scale_x","min_scale_y","min_scale_z","max_scale_x","max_scale_y","max_scale_z","min_r","min_g","min_b","max_r","max_g","max_b"],
  H="ply\nformat binary_little_endian 1.0\nelement chunk "+nc+"\n"+cp.map(function(p){return"property float "+p+"\n"}).join("")+"element vertex "+n+"\n"+["position","rotation","scale","color"].map(function(p){return"property uint packed_"+p+"\n"}).join("")+"end_header\n",
  hb=new TextEncoder().encode(H),out=new Uint8Array(hb.length+nc*72+n*16),d=new DataView(out.buffer);out.set(hb);var oc=hb.length,ov=oc+nc*72;
  function u(x,b){var t=(1<<b)-1;return Math.max(0,Math.min(t,Math.floor(x*t+.5)))}
  for(var ch=0;ch<nc;ch++){var i0=ch*256,i1=Math.min(n,i0+256),lo=[],hi=[],F=[];for(k=0;k<9;k++){lo[k]=Infinity;hi[k]=-Infinity}
    for(i=i0;i<i1;i++){var j=or[i],q0=sel[j],f=[P[0][j],P[1][j],P[2][j],cl(a[7][q0]),cl(a[8][q0]),cl(a[9][q0]),a[3][q0]*C0+.5,a[4][q0]*C0+.5,a[5][q0]*C0+.5];for(k=0;k<9;k++){if(f[k]<lo[k])lo[k]=f[k];if(f[k]>hi[k])hi[k]=f[k]}F.push(f)}
    [0,1,2].forEach(function(g){for(k=0;k<3;k++){d.setFloat32(oc+ch*72+g*24+k*4,lo[g*3+k],true);d.setFloat32(oc+ch*72+g*24+12+k*4,hi[g*3+k],true)}});
    for(i=i0;i<i1;i++){f=F[i-i0];q0=sel[or[i]];var z=f.map(function(x,k){return hi[k]>lo[k]?(x-lo[k])/(hi[k]-lo[k]):0}),b=ov+i*16;
      d.setUint32(b,(u(z[0],11)<<21|u(z[1],10)<<11|u(z[2],11))>>>0,true);
      var r=qmul(G,[a[10][q0],a[11][q0],a[12][q0],a[13][q0]]),l=Math.hypot(r[0],r[1],r[2],r[3])||1,g=0;r=r.map(function(x){return x/l});for(k=1;k<4;k++)if(Math.abs(r[k])>Math.abs(r[g]))g=k;if(r[g]<0)r=r.map(function(x){return-x});
      var e=g;for(k=0;k<4;k++)if(k!==g)e=(e<<10|u(r[k]*Math.SQRT1_2+.5,10))>>>0;d.setUint32(b+4,e>>>0,true);
      d.setUint32(b+8,(u(z[3],11)<<21|u(z[4],10)<<11|u(z[5],11))>>>0,true);
      d.setUint32(b+12,(u(z[6],8)<<24|u(z[7],8)<<16|u(z[8],8)<<8|u(1/(1+Math.exp(-a[6][q0])),8))>>>0,true)}}
  return{datos:out,n:n,rad:Math.min(m.rad,lim),total:m.n}}
function cl(x){return Math.max(-20,Math.min(20,x))}
/* Casa de ejemplo hecha por fórmula: sirve de muestra y para probar todo el camino. */
function ejemplo(){var L=[],s=7;function R(){s=(s*16807)%2147483647;return s/2147483647}
  function p(x,y,z,c,e,o){var v=.9+R()*.2;L.push([x,-y,z,c[0]*v,c[1]*v,c[2]*v,o||.95,e])}
  function caja(x0,x1,y0,y1,z0,z1,d,col){var A=[[0,x1-x0,z1-z0,function(u,v){return[x0+u*(x1-x0),y1,z0+v*(z1-z0),"t"]}],[1,x1-x0,y1-y0,function(u,v){return[x0+u*(x1-x0),y0+v*(y1-y0),z0,"n"]}],[2,x1-x0,y1-y0,function(u,v){return[x0+u*(x1-x0),y0+v*(y1-y0),z1,"s"]}],[3,z1-z0,y1-y0,function(u,v){return[x0,y0+v*(y1-y0),z0+u*(z1-z0),"o"]}],[4,z1-z0,y1-y0,function(u,v){return[x1,y0+v*(y1-y0),z0+u*(z1-z0),"e"]}]];
    A.forEach(function(f){var nu=Math.ceil(f[1]/d),nv=Math.ceil(f[2]/d);for(var i=0;i<nu;i++)for(var j=0;j<nv;j++){var q=f[3]((i+.5)/nu,(j+.5)/nv),c=col(q[0],q[1],q[2],q[3]);if(c)p(q[0],q[1],q[2],c,d*.62)}})}
  var bl=[.93,.9,.84],ma=[.55,.33,.18],vi=[.16,.27,.36],te=[.66,.29,.17],gr=[.55,.55,.53];
  function muro(x,y,z,c){if(c==="t")return gr;var h=c==="n"||c==="s"?x:z,en=(h%3+3)%3,yy=y%3;if(yy>.9&&yy<2.2&&en>.8&&en<2.2){return(en<.9||en>2.1||yy<1||yy>2.1)?[.25,.25,.27]:vi}return y>3?ma:bl}
  caja(-6,6,0,3,-4,4,.11,muro);caja(-6,2,3.15,6,-4,2.5,.11,muro);caja(-6.5,6.5,3,3.16,-4.5,4.5,.13,function(x,y,z,c){return bl});caja(-6.5,2.5,6,6.25,-4.5,3,.13,function(x,y,z,c){return c==="t"?te:bl});caja(2.9,4.1,0,7.2,-1,0,.1,function(x,y){return y%.5<.08?[.4,.36,.33]:[.62,.56,.5]});
  for(var i=0;i<52000;i++){var r=Math.sqrt(R())*17,t=R()*6.2832,x=r*Math.cos(t),z=r*Math.sin(t);if(Math.abs(x)<6&&Math.abs(z)<4)continue;var al=x>-5.5&&x<3.5&&z>6.5&&z<10.5,bo=x>-6.3&&x<4.3&&z>5.7&&z<11.3,ca=x>6.3&&x<9.2&&z>0;p(x,al?-.08:0,z,al?[.16,.62,.74]:bo?[.82,.76,.66]:ca?[.6,.59,.57]:[.3+R()*.08,.47+R()*.1,.2],.13)}
  [[-11,-7,2.5],[-12,3,2.1],[11,-8,2.7],[12.5,-1,1.9],[8,10.500,2.2],[-9,10,2.3],[0,-10.5,2.4],[13,6,1.800]].forEach(function(a,k){for(var j=0;j<260;j++){var t=R()*6.2832;p(a[0]+Math.cos(t)*.2,R()*a[2],a[1]+Math.sin(t)*.2,[.36,.24,.15],.09)}for(j=0;j<3600;j++){var u=R()*2-1,f=R()*6.2832,q=a[2]*(.72+R()*.3),h=Math.sqrt(1-u*u);p(a[0]+q*h*Math.cos(f),a[2]*1.7+q*u*.9,a[1]+q*h*Math.sin(f),k%3===1?[.74,.45,.14]:[.2+R()*.1,.42+R()*.12,.16],.14,.85)}});
  var n=L.length,A=[];for(var k=0;k<14;k++)A.push(new Float32Array(n));L.forEach(function(q,i){A[0][i]=q[0];A[1][i]=q[1];A[2][i]=q[2];for(var k=0;k<3;k++)A[3+k][i]=(Math.min(1,q[3+k])-.5)/C0;A[6][i]=Math.log(q[6]/(1-q[6]));A[7][i]=A[8][i]=A[9][i]=Math.log(q[7]);A[10][i]=1});return{n:n,a:A}}
function aPLY(m){var k=["x","y","z","f_dc_0","f_dc_1","f_dc_2","opacity","scale_0","scale_1","scale_2","rot_0","rot_1","rot_2","rot_3"],h=new TextEncoder().encode("ply\nformat binary_little_endian 1.0\nelement vertex "+m.n+"\n"+k.map(function(x){return"property float "+x+"\n"}).join("")+"end_header\n"),o=new Uint8Array(h.length+m.n*56),d=new DataView(o.buffer);o.set(h);for(var i=0;i<m.n;i++)for(var j=0;j<14;j++)d.setFloat32(h.length+i*56+j*4,m.a[j][i],true);return o.buffer}
window.Splat={lee:lee,comprime:comprime,ejemplo:ejemplo,aPLY:aPLY};
})();
