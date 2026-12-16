import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import * as topojson from 'topojson-client';

const require = createRequire(import.meta.url);
const topology = require('world-atlas/land-50m.json');
const geo = topojson.feature(topology, topology.objects.land);

function roundCoord(v) {
  return Math.round(v * 20) / 20;
}

function cleanRing(ring) {
  const out = [];
  for (const pt of ring) {
    const x = roundCoord(pt[0]);
    const y = roundCoord(pt[1]);
    if (!out.length || out[out.length - 1][0] !== x || out[out.length - 1][1] !== y) {
      out.push([x, y]);
    }
  }
  return out;
}

const polygons = [];
const geom = geo.type === 'FeatureCollection' ? geo.features.map(f => f.geometry) : [geo.geometry];
for (const g of geom) {
  if (!g) continue;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const poly of polys) {
    if (!poly.length) continue;
    const outer = cleanRing(poly[0]);
    if (outer.length < 4) continue;
    let minX = 180, maxX = -180, minY = 90, maxY = -90;
    for (const [x, y] of outer) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    // Skip tiny 1-vertex sub-resolution islets (<0.15 deg span) to keep bundle compact
    if (maxX - minX < 0.12 && maxY - minY < 0.12) continue;
    polygons.push({
      bbox: [minX, minY, maxX, maxY],
      rings: poly.map(cleanRing).filter(r => r.length >= 4),
    });
  }
}

const outPath = resolve(import.meta.dirname, '..', 'python/oceandsh/plotting/land_50m.json');
writeFileSync(outPath, JSON.stringify({ source: 'Natural Earth 50m (world-atlas)', polygons }), 'utf8');
console.log(`Exported ${polygons.length} Natural Earth 50m land polygons -> ${outPath}`);
