import {
  BuildingCategory,
  inferBuildingCategory,
  SemanticMapBuilding,
  SemanticMapObject,
  SemanticMapPoint,
  SemanticMapRoad,
  SemanticMapZone,
  SemanticObjectKind,
  SemanticZoneKind,
} from '../types/game';

export interface ParsedGeoJsonBundle {
  outerRingLngLat: Array<[number, number]>;
  previewBoundary: SemanticMapPoint[];
  locationName?: string;
  embeddedRoads: SemanticMapRoad[];
  embeddedZones: SemanticMapZone[];
  embeddedBuildings: SemanticMapBuilding[];
  embeddedObjects: SemanticMapObject[];
}

interface RawGeoFeature {
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
}

function cleanRingCoords(raw: unknown): Array<[number, number]> {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((pt) => Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
    .map((pt) => [Number(pt[0]), Number(pt[1])] as [number, number]);
}

function ringAreaApprox(ring: Array<[number, number]>): number {
  if (ring.length < 3) return 0;
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return Math.abs(area) * 0.5;
}

function extractMainRing(geom?: { type?: string; coordinates?: unknown } | null): Array<[number, number]> | null {
  if (!geom) return null;
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
    const outer = cleanRingCoords(geom.coordinates[0]);
    return outer.length >= 4 ? outer : null;
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    let best: Array<[number, number]> | null = null;
    let bestArea = -1;
    for (const poly of geom.coordinates as unknown[]) {
      if (!Array.isArray(poly)) continue;
      const outer = cleanRingCoords(poly[0]);
      if (outer.length >= 4) {
        const a = ringAreaApprox(outer);
        if (!best || a > bestArea) {
          best = outer;
          bestArea = a;
        }
      }
    }
    return best;
  }
  return null;
}

function getFeatureLabel(props: Record<string, unknown>, fallback: string): string {
  const keys = ['name', 'NAME', 'NAMOBJ', 'NAMA', 'label', 'DESA', 'KELURAHAN', 'WADMKD', 'WADMKK', 'REMARK', 'KETERANGAN'];
  for (const k of keys) {
    const v = props[k];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 48);
  }
  return fallback;
}

function inferStyleForCategory(cat: BuildingCategory, text: string): SemanticMapBuilding['style'] {
  if (cat === 'housing') return /(apart|rusun|flat|kost)/.test(text) ? 'apartment' : 'house';
  if (cat === 'market') return 'commercial';
  if (cat === 'public' || cat === 'worship') return /(menara|tower|monas)/.test(text) ? 'tower' : 'civic';
  return 'warehouse';
}

function classifyZoneKind(props: Record<string, unknown>): SemanticZoneKind | null {
  const lu = String(props.landuse || props.natural || props.leisure || props.waterway || props.REMARK || props.NAMOBJ || props.kategori || '').toLowerCase();
  if (/(sawah|rice|padi)/.test(lu) || String(props.crop || '').toLowerCase() === 'rice') return 'rice_paddy';
  if (/(kebun|orchard|buah|kopi|teh|sawit)/.test(lu)) return 'orchard';
  if (/(ladang|tegalan|farm|agri|pertanian|perkebunan|crop)/.test(lu)) return 'farmland';
  if (/(hutan|forest|wood|rimba|semak)/.test(lu)) return 'forest';
  if (/(lapangan|pitch|stadium|olahraga|sport|futsal|bola)/.test(lu)) return 'sports_field';
  if (/(kolam|embung|pond|telaga|waduk|reservoir)/.test(lu)) return 'pond';
  if (/(sungai|river|canal|danau|lake|water|perairan|laut)/.test(lu)) return 'water';
  if (/(taman|park|alun|rth|meadow|grass)/.test(lu)) return 'park';
  if (/(pasar|market|niaga|commercial|retail|toko)/.test(lu)) return 'market_district';
  if (/(perumahan|permukiman|pemukiman|residential|kampung|housing)/.test(lu)) return 'housing_district';
  if (/(ibadah|masjid|mosque|gereja|pura|vihara|worship)/.test(lu)) return 'worship_district';
  if (/(fasilitas|sekolah|kampus|klinik|kantor|civic|public)/.test(lu)) return 'public_district';
  return null;
}

function classifyObjectKind(props: Record<string, unknown>): SemanticObjectKind | null {
  const raw = String(
    props.bridge || props.man_made || props.leisure || props.historic || props.amenity || props.tourism || props.NAMOBJ || props.REMARK || props.name || ''
  ).toLowerCase();
  if (/(jembatan|bridge)/.test(raw)) return 'bridge';
  if (/(lapangan|pitch|sport|stadion)/.test(raw)) return 'sports_field';
  if (/(kolam|embung|pond)/.test(raw)) return 'pond';
  if (/(tugu|monumen|monument|gapura|memorial|patung)/.test(raw)) return 'monument';
  if (/(gubuk|saung|rice_hut)/.test(raw)) return 'rice_hut';
  if (/(dermaga|pier|pelabuhan|jetty)/.test(raw)) return 'pier';
  if (/(air\s?mancur|fountain|sumur)/.test(raw)) return 'fountain';
  if (/(kios|warung|stall|lapak)/.test(raw)) return 'market_stall';
  return null;
}

function simplifyLine(pts: SemanticMapPoint[], maxLen = 12): SemanticMapPoint[] {
  if (pts.length <= maxLen) return pts;
  const out: SemanticMapPoint[] = [];
  const step = (pts.length - 1) / (maxLen - 1);
  for (let i = 0; i < maxLen; i++) {
    out.push(pts[Math.min(pts.length - 1, Math.round(i * step))]);
  }
  return out;
}

export function parseGeoJsonToBundle(parsedInput: unknown): ParsedGeoJsonBundle | null {
  if (!parsedInput || typeof parsedInput !== 'object') return null;
  const parsed = parsedInput as Record<string, unknown>;
  const features: RawGeoFeature[] = [];

  if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
    for (const f of parsed.features as RawGeoFeature[]) {
      if (f && f.geometry) features.push(f);
    }
  } else if (parsed.type === 'Feature' && parsed.geometry) {
    features.push(parsed as unknown as RawGeoFeature);
  } else if (parsed.type === 'Polygon' || parsed.type === 'MultiPolygon') {
    features.push({ geometry: parsed as { type?: string; coordinates?: unknown }, properties: {} });
  }

  if (features.length === 0) return null;

  // Choose outer administrative boundary ring: explicit boundary tag OR largest non-building polygon
  let boundaryFeatureIdx = -1;
  let outerRing: Array<[number, number]> | null = null;
  let bestScore = -1;

  for (let idx = 0; idx < features.length; idx++) {
    const f = features[idx];
    const ring = extractMainRing(f.geometry);
    if (!ring) continue;
    const props = f.properties || {};
    const isExplicitBoundary =
      props.boundary === 'administrative' ||
      Boolean(props.admin_level) ||
      Boolean(props.WADMKD || props.DESA || props.KELURAHAN || props.WADMKK) ||
      /(batas|admin|desa|kelurahan|kecamatan|kabupaten|kota|boundary)/i.test(getFeatureLabel(props, ''));
    const isBuilding = Boolean(props.building);
    const area = ringAreaApprox(ring);
    const score = (isExplicitBoundary ? 1_000_000 : 1) * (isBuilding ? 0.01 : 1) * Math.max(1e-9, area);
    if (score > bestScore) {
      bestScore = score;
      outerRing = ring;
      boundaryFeatureIdx = idx;
    }
  }

  if (!outerRing || outerRing.length < 4) return null;

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lo, la] of outerRing) {
    if (lo < minLng) minLng = lo;
    if (lo > maxLng) maxLng = lo;
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
  }

  const midLat = (minLat + maxLat) * 0.5;
  const cosLat = Math.max(0.25, Math.cos((midLat * Math.PI) / 180));
  const spanLng = Math.max(1e-5, (maxLng - minLng) * cosLat);
  const spanLat = Math.max(1e-5, maxLat - minLat);
  const maxSpan = Math.max(spanLng, spanLat);
  const pad = 8;
  const drawSpan = 100 - pad * 2;
  const offsetX = pad + ((maxSpan - spanLng) / (2 * maxSpan)) * drawSpan;
  const offsetY = pad + ((maxSpan - spanLat) / (2 * maxSpan)) * drawSpan;

  const projectPoint = (lo: number, la: number): SemanticMapPoint => ({
    x: Math.round(Math.max(1, Math.min(99, offsetX + (((lo - minLng) * cosLat) / maxSpan) * drawSpan)) * 10) / 10,
    y: Math.round(Math.max(1, Math.min(99, offsetY + ((maxLat - la) / maxSpan) * drawSpan)) * 10) / 10,
  });

  const previewBoundary = outerRing.map(([lo, la]) => projectPoint(lo, la));
  const boundaryProps = features[boundaryFeatureIdx]?.properties || {};
  const locationName = getFeatureLabel(boundaryProps, '') || undefined;

  const embeddedRoads: SemanticMapRoad[] = [];
  const embeddedZones: SemanticMapZone[] = [];
  const embeddedBuildings: SemanticMapBuilding[] = [];
  const embeddedObjects: SemanticMapObject[] = [];

  for (let idx = 0; idx < features.length; idx++) {
    const f = features[idx];
    if (idx === boundaryFeatureIdx) continue;
    const geom = f.geometry;
    const props = f.properties || {};
    if (!geom) continue;

    if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
      const ring = extractMainRing(geom);
      if (!ring) continue;
      const pts = simplifyLine(
        ring.map(([lo, la]) => projectPoint(lo, la)),
        20
      );
      let minX = 100;
      let maxX = 0;
      let minY = 100;
      let maxY = 0;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const w = Math.max(2, maxX - minX);
      const h = Math.max(2, maxY - minY);
      const label = getFeatureLabel(props, '');
      const textBlob = `${label} ${String(props.building || '')} ${String(props.amenity || '')} ${String(props.shop || '')}`.toLowerCase();

      if (props.building || props.amenity || props.shop || (w <= 12 && h <= 12 && !classifyZoneKind(props))) {
        const cat = inferBuildingCategory({ name: textBlob });
        embeddedBuildings.push({
          x: minX,
          y: minY,
          w: Math.max(3, Math.min(12, w)),
          h: Math.max(3, Math.min(12, h)),
          stories: Number(props['building:levels']) || 2,
          style: inferStyleForCategory(cat, textBlob),
          category: cat,
          label: label || `Bangunan ${embeddedBuildings.length + 1}`,
          source: 'geojson',
        });
      } else {
        const zKind = classifyZoneKind(props) || 'park';
        embeddedZones.push({
          x: minX,
          y: minY,
          w,
          h,
          polygon: pts.length >= 4 ? pts : undefined,
          kind: zKind,
          label: label || undefined,
          source: 'geojson',
        });
      }
    } else if (geom.type === 'LineString' || geom.type === 'MultiLineString') {
      const lines: Array<Array<[number, number]>> =
        geom.type === 'LineString'
          ? [cleanRingCoords(geom.coordinates)]
          : (Array.isArray(geom.coordinates) ? geom.coordinates : []).map((l) => cleanRingCoords(l));
      for (const line of lines) {
        if (line.length < 2) continue;
        const pts = simplifyLine(
          line.map(([lo, la]) => projectPoint(lo, la)),
          12
        );
        const label = getFeatureLabel(props, '');
        const rawText = `${label} ${String(props.waterway || '')} ${String(props.highway || '')} ${String(props.REMARK || '')}`.toLowerCase();
        if (props.waterway || /(sungai|river|canal|kali|saluran)/.test(rawText)) {
          let minX = 100;
          let maxX = 0;
          let minY = 100;
          let maxY = 0;
          for (const p of pts) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
          // Build thin ribbon polygon around river centerline
          const ribbon: SemanticMapPoint[] = [];
          for (const p of pts) ribbon.push({ x: Math.max(1, p.x - 1.3), y: Math.max(1, p.y - 1.3) });
          for (let k = pts.length - 1; k >= 0; k--) {
            ribbon.push({ x: Math.min(99, pts[k].x + 1.3), y: Math.min(99, pts[k].y + 1.3) });
          }
          embeddedZones.push({
            x: minX,
            y: minY,
            w: Math.max(3, maxX - minX + 2),
            h: Math.max(3, maxY - minY + 2),
            polygon: ribbon.slice(0, 26),
            kind: 'water',
            label: label || 'Sungai',
            source: 'geojson',
          });
        } else {
          const hw = String(props.highway || '').toLowerCase();
          const isBridge = Boolean(props.bridge) || /(jembatan|bridge)/.test(rawText);
          const kind: SemanticMapRoad['kind'] = isBridge
            ? 'bridge'
            : hw === 'motorway' || hw === 'trunk' || hw === 'primary'
            ? 'highway'
            : hw === 'secondary' || hw === 'tertiary'
            ? 'street'
            : 'alley';
          embeddedRoads.push({
            x1: pts[0].x,
            y1: pts[0].y,
            x2: pts[pts.length - 1].x,
            y2: pts[pts.length - 1].y,
            waypoints: pts,
            kind,
            trafficDensity: kind === 'highway' ? 'high' : kind === 'street' ? 'medium' : 'low',
            name: label || undefined,
            source: 'geojson',
          });
        }
      }
    } else if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      const coords = geom.coordinates as unknown[];
      const lo = Number(coords[0]);
      const la = Number(coords[1]);
      if (!Number.isFinite(lo) || !Number.isFinite(la)) continue;
      const p = projectPoint(lo, la);
      const label = getFeatureLabel(props, 'Objek Peta');
      const objKind = classifyObjectKind(props);
      if (objKind) {
        embeddedObjects.push({ x: p.x, y: p.y, kind: objKind, label, source: 'geojson' });
      } else {
        const textBlob = `${label} ${String(props.amenity || '')} ${String(props.shop || '')}`.toLowerCase();
        const cat = inferBuildingCategory({ name: textBlob });
        embeddedBuildings.push({
          x: Math.max(2, p.x - 2.5),
          y: Math.max(2, p.y - 2.5),
          w: 5,
          h: 5,
          stories: 2,
          style: inferStyleForCategory(cat, textBlob),
          category: cat,
          label,
          source: 'geojson',
        });
      }
    }
  }

  return {
    outerRingLngLat: outerRing,
    previewBoundary,
    locationName,
    embeddedRoads: embeddedRoads.slice(0, 32),
    embeddedZones: embeddedZones.slice(0, 24),
    embeddedBuildings: embeddedBuildings.slice(0, 48),
    embeddedObjects: embeddedObjects.slice(0, 32),
  };
}
