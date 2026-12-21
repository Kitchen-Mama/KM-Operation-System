import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {feature} from 'topojson-client';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.resolve(root,'../../outputs/phase2-handbook-hierarchy-20261221/source');
const read=name=>JSON.parse(fs.readFileSync(path.join(source,name),'utf8'));
const countries=feature(read('countries-110m.json'),read('countries-110m.json').objects.countries);
const coarse=read('admin1-50m.geojson'),fine=read('admin1-10m.geojson');
const iso={USA:'US',CAN:'CA',AUS:'AU',CHN:'CN',GBR:'UK',DEU:'DE',JPN:'JP',TWN:'TW'};
const rounded=value=>typeof value==='number'?Math.round(value*10000)/10000:Array.isArray(value)?value.map(rounded):value;
const regions=[];
for(const [code,country]of Object.entries(iso)){
  const input=(['USA','CAN','AUS','CHN'].includes(code)?coarse:fine).features.filter(f=>f.properties.adm0_a3===code);
  if(code==='GBR'){
    for(const [name,id]of Object.entries({England:'GB-ENG',Scotland:'GB-SCT',Wales:'GB-WLS','Northern Ireland':'GB-NIR'})){
      const parts=input.filter(f=>f.properties.geonunit===name);
      if(!parts.length)throw Error('Missing UK constituent country: '+name);
      regions.push({type:'Feature',properties:{code:id,name,country},geometry:{type:'MultiPolygon',coordinates:rounded(parts.flatMap(f=>f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[f.geometry.coordinates]))}});
    }
  }else for(const f of input)regions.push({type:'Feature',properties:{code:f.properties.iso_3166_2,name:f.properties.name,country},geometry:{...f.geometry,coordinates:rounded(f.geometry.coordinates)}});
}
const output={version:'natural-earth-5.1.2-world-atlas-2.0.2',countries,regions:{type:'FeatureCollection',features:regions}};
fs.writeFileSync(path.join(root,'web/data/geography.json'),JSON.stringify(output)+'\n');
const inputs=['countries-110m.json','admin1-50m.geojson','admin1-10m.geojson'].map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(source,file))).digest('hex')}));
const dest=path.join(root,'web/data/geography.json');
fs.writeFileSync(path.join(root,'web/vendor/geography-manifest.json'),JSON.stringify({version:output.version,license:'Natural Earth public domain; world-atlas ISC redistribution',sources:['https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json','https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_1_states_provinces.geojson','https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_1_states_provinces.geojson'],inputs,output:'../data/geography.json',sha256:crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex'),countries:countries.features.length,regions:regions.length,processing:'Select eight operating countries; 4 decimal coordinate precision; UK constituent regions assembled from Natural Earth geonunit field. Country/state browsing only, not legal borders or facility coordinates.'},null,2)+'\n');
console.log(JSON.stringify({countries:countries.features.length,regions:regions.length,bytes:fs.statSync(dest).size}));
