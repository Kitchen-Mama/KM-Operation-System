import * as THREE from 'three';

export const galaxyRadius=2.65;

export function createGalaxy(){
  const group=new THREE.Group(),disc=new THREE.Group();
  disc.rotation.set(0.24,0,-0.14);
  group.add(disc);

  let seed=42016;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const colors=['#bd354e','#256f9a','#a03b78','#218477'].map(color=>new THREE.Color(color));
  const gold=new THREE.Color('#bd743d');
  const positions=[],tints=[];
  for(let i=0;i<2000;i++){
    const arm=i%colors.length,r=Math.sqrt(random()),spread=(random()+random()-1)*(0.32-0.13*r);
    const angle=arm*Math.PI/2+4.2*r+spread/Math.max(r,0.14);
    const radius=0.18+r*(galaxyRadius-0.18);
    positions.push(Math.cos(angle)*radius,(random()+random()-1)*(0.25-0.14*r),Math.sin(angle)*radius*0.86);
    const tint=colors[arm].clone().lerp(gold,(1-r)*0.6+random()*0.16);
    tints.push(tint.r,tint.g,tint.b);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));

  const side=32,pixels=new Uint8Array(side*side*4);
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const index=(y*side+x)*4,r=Math.hypot(x+0.5-side/2,y+0.5-side/2)/(side/2);
    pixels.fill(255,index,index+3);
    pixels[index+3]=Math.round(255*Math.max(0,1-r*r)**2);
  }
  const sprite=new THREE.DataTexture(pixels,side,side);
  sprite.magFilter=THREE.LinearFilter;sprite.minFilter=THREE.LinearFilter;sprite.needsUpdate=true;
  const stars=new THREE.Points(geometry,new THREE.PointsMaterial({map:sprite,size:0.16,vertexColors:true,transparent:true,opacity:0.84,depthWrite:false,alphaTest:0.03}));
  disc.add(stars);

  const core=new THREE.Mesh(new THREE.SphereGeometry(0.32,24,16),new THREE.MeshBasicMaterial({color:'#bd354e'}));
  group.add(core);
  const pick=new THREE.Mesh(new THREE.SphereGeometry(0.63,12,8),new THREE.MeshBasicMaterial({visible:false}));
  group.add(pick);
  return {group,stars,pick,sprite};
}
