// The map services the journey map draws from: OpenFreeMap's vector tiles
// (free, no key, no request limits, commercial use allowed; credit OpenMapTiles
// and OpenStreetMap) and the AWS Terrain Tiles open dataset (Mapzen/Tilezen
// elevation, for hill shading and the 3D view), and in 3D the aerial photos
// below. The renderer asks them; main's content security policy lets exactly
// these hosts through and no others.

export const MAP_STYLE_BASE = 'https://tiles.openfreemap.org/styles'
/** The vector tiles' own TileJSON (what the styles point at): its `tiles` names the current build's tile URLs. Course prep reads the tiles direct. */
export const VECTOR_TILEJSON = 'https://tiles.openfreemap.org/planet'

/** Terrarium-encoded elevation, 256 px tiles to zoom 15. */
export const TERRAIN_TILES = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
export const TERRAIN_MAX_ZOOM = 14
export const TERRAIN_ATTRIBUTION = '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain: Mapzen</a>'

/**
 * Aerial photos for the 3D view, all open, keyless and allowed in an app (each licence read at its source, December
 * 2026): a global satellite mosaic underneath (10 m a pixel), and on top, wherever a government publishes its own
 * sharper aerial photos, those. In drawing order, later on top: services that carry on past their own border with
 * coarser photos go low, so a neighbour's own photos cover them. Each regional one is only asked for inside its box,
 * and only on journeys that come near it (TileMap); where it has no photo the one below shows. `fill`: the service
 * paints outside its area that colour rather than leaving it clear, which TileMap's `ch-photo` protocol clears.
 * Not here: Taiwan (a watermark on every tile), Hong Kong (its logo must be on the map), New Zealand (LINZ needs a
 * key), Schleswig-Holstein and Saxony-Anhalt (their CORS headers stop a browser using them), and the many countries with no open photos (the UK, Ireland, the
 * Nordics but Finland, most of Asia, Africa and Latin America), where the satellite mosaic and the 3D view's ground
 * detail carry it. The mosaic is EOxCloudless 2016, CC BY 4.0 and free for apps with credit and reasonable traffic (EOX's
 * FAQ); 2018 and later are non-commercial, and the free 2017 tiles now only cover Europe (elsewhere they're blank white).
 */
export interface ImagerySource {
  id: string
  /**
   * The tile URL, in MapLibre's form: `{z}/{x}/{y}` for tiled services, or `{bbox-epsg-3857}` for a WMS
   * or ArcGIS service that draws each 256 px tile on request.
   */
  tiles: string
  /** [west, south, east, north]: tiles are only asked for inside it. */
  bounds?: [number, number, number, number]
  maxzoom: number
  /** Not asked for below this zoom (a whole-country view is the global mosaic's job). */
  minzoom?: number
  /** `tms` where the service counts tile rows from the south. */
  scheme?: 'xyz' | 'tms'
  /** The solid colour the service paints outside its own area, cleared where it meets the edge of a tile. */
  fill?: readonly ('white' | 'black')[]
  attribution: string
}

export const IMAGERY: readonly ImagerySource[] = [
  {
    id: 'eox-s2',
    tiles: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    maxzoom: 15,
    attribution: '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)',
  },
  // Canada: Québec carries on past its border with coarse photo, so it goes under its neighbours
  {
    id: 'ca-qc',
    tiles: 'https://servicesmatriciels.mern.gouv.qc.ca/erdas-iws/ogc/wmts/Imagerie_Continue/Imagerie_GQ/default/GoogleMapsCompatibleExt2:epsg:3857/{z}/{y}/{x}.jpg',
    bounds: [-79.77, 44.99, -57.1, 51.0],
    maxzoom: 18,
    attribution: '© Gouvernement du Québec, <a href="https://www.donneesquebec.ca/recherche/dataset/imagerie-orthorectifiee-du-quebec">Imagerie orthorectifiée</a> (CC BY 4.0)',
  },
  // United States: the USGS cache to zoom 16, then NAIP Plus (drawn on request, slow) for 17-18
  {
    id: 'usgs-l48',
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    bounds: [-124.85, 24.39, -66.88, 49.39],
    maxzoom: 16,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-ak',
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    bounds: [-179.15, 51.2, -129.97, 71.4],
    maxzoom: 16,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-hi',
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    bounds: [-160.25, 18.9, -154.8, 22.24],
    maxzoom: 16,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-pr-vi',
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    bounds: [-67.95, 17.88, -64.56, 18.53],
    maxzoom: 16,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-gu-mp',
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    bounds: [144.6, 13.2, 145.9, 15.3],
    maxzoom: 16,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-as',
    tiles: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    bounds: [-170.85, -14.4, -169.4, -14.15],
    maxzoom: 16,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-naip-l48',
    tiles: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',
    bounds: [-124.85, 24.39, -66.88, 49.39],
    minzoom: 17,
    maxzoom: 18,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-naip-ak',
    tiles: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',
    bounds: [-179.15, 51.2, -129.97, 71.4],
    minzoom: 17,
    maxzoom: 18,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-naip-hi',
    tiles: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',
    bounds: [-160.25, 18.9, -154.8, 22.24],
    minzoom: 17,
    maxzoom: 18,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-naip-pr-vi',
    tiles: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',
    bounds: [-67.95, 17.88, -64.56, 18.53],
    minzoom: 17,
    maxzoom: 18,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-naip-gu-mp',
    tiles: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',
    bounds: [144.6, 13.2, 145.9, 15.3],
    minzoom: 17,
    maxzoom: 17,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  {
    id: 'usgs-naip-as',
    tiles: 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image',
    bounds: [-170.85, -14.4, -169.4, -14.15],
    minzoom: 17,
    maxzoom: 17,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map">USGS The National Map</a> / USDA NAIP',
  },
  // US states with sharper statewide photos (often leaf-off, so browner than NAIP)
  {
    id: 'us-ma',
    tiles: 'https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}',
    bounds: [-73.51, 41.23, -69.92, 42.89],
    minzoom: 13,
    maxzoom: 19,
    attribution: 'Imagery: <a href="https://www.mass.gov/orgs/massgis-bureau-of-geographic-information">MassGIS</a> (2025)',
  },
  {
    id: 'us-nc',
    tiles: 'https://services.nconemap.gov/secure/rest/services/Imagery/Orthoimagery_Latest_cached/ImageServer/tile/{z}/{y}/{x}',
    bounds: [-84.33, 33.83, -75.45, 36.59],
    minzoom: 13,
    maxzoom: 19,
    attribution: 'Imagery: <a href="https://www.nconemap.gov/">NC OneMap</a>, NC Center for Geographic Information and Analysis',
  },
  {
    id: 'us-ky',
    tiles: 'https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile/{z}/{y}/{x}',
    bounds: [-89.58, 36.49, -81.96, 39.15],
    minzoom: 13,
    maxzoom: 19,
    attribution: 'Imagery: <a href="https://kyfromabove.ky.gov/">KyFromAbove</a>, Commonwealth of Kentucky',
  },
  {
    id: 'us-oh',
    tiles: 'https://maps.ohio.gov/image/rest/services/osip_most_current_cache/MapServer/tile/{z}/{y}/{x}',
    bounds: [-84.83, 38.4, -80.51, 42.0],
    minzoom: 13,
    maxzoom: 19,
    attribution: 'Imagery: <a href="https://ogrip.oit.ohio.gov/">Ohio OGRIP / OSIP</a>',
  },
  // Ontario: black outside the province; the newer photos over the older
  {
    id: 'ca-on-2018',
    tiles:
      'https://ws.geoservices.lrc.gov.on.ca/arcgis5/rest/services/AerialImagery/GEO_Imagery_Data_Service_2018to2022/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image',
    bounds: [-95.21, 41.66, -74.26, 50.32],
    minzoom: 12,
    maxzoom: 19,
    fill: ['black'],
    attribution: 'Contains information licensed under the <a href="https://www.ontario.ca/page/open-government-licence-ontario">Open Government Licence – Ontario</a> (Geospatial Ontario imagery)',
  },
  {
    id: 'ca-on-2023',
    tiles:
      'https://ws.geoservices.lrc.gov.on.ca/arcgis5/rest/services/AerialImagery/GEO_Imagery_Data_Service_2023to2027/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image',
    bounds: [-83.33, 41.66, -74.26, 46.4],
    minzoom: 12,
    maxzoom: 19,
    fill: ['black'],
    attribution: 'Contains information licensed under the <a href="https://www.ontario.ca/page/open-government-licence-ontario">Open Government Licence – Ontario</a> (Geospatial Ontario imagery)',
  },
  // Australia, Uruguay
  {
    id: 'au-nsw',
    tiles: 'https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer/tile/{z}/{y}/{x}',
    bounds: [140.99, -37.51, 153.64, -28.15],
    maxzoom: 19,
    attribution: '© State of New South Wales (<a href="https://www.spatial.nsw.gov.au/">Spatial Services</a>), CC BY 4.0',
  },
  {
    id: 'uy',
    tiles: 'https://mapas.ide.uy/geoserver-raster/ortofotos/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ortofoto_nacional&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [-58.44, -34.98, -53.07, -30.08],
    maxzoom: 18,
    attribution: '<a href="https://www.gub.uy/infraestructura-datos-espaciales/">IDE Uruguay</a>, Ortoimágenes 2017-2018',
  },
  // Spain: PNOA bleeds coarse photo over Portugal and France below zoom 15, so its neighbours go on top
  {
    id: 'es-pnoa',
    tiles: 'https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{y}.jpeg',
    bounds: [-9.35, 35.85, 3.35, 43.8],
    maxzoom: 19,
    scheme: 'tms',
    attribution: 'PNOA &copy; <a href="https://www.scne.es/">CC BY 4.0 scne.es</a>',
  },
  {
    id: 'es-pnoa-baleares',
    tiles: 'https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{y}.jpeg',
    bounds: [1.15, 38.6, 4.35, 40.1],
    maxzoom: 19,
    scheme: 'tms',
    attribution: 'PNOA &copy; <a href="https://www.scne.es/">CC BY 4.0 scne.es</a>',
  },
  {
    id: 'es-pnoa-canarias',
    tiles: 'https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{y}.jpeg',
    bounds: [-18.2, 27.6, -13.35, 29.45],
    maxzoom: 19,
    scheme: 'tms',
    attribution: 'PNOA &copy; <a href="https://www.scne.es/">CC BY 4.0 scne.es</a>',
  },
  // swisstopo answers well past the border too, more coarsely: sharper than the global mosaic from a distance, but
  // blocky close to. So over its wide area it's only taken to zoom 15 (and smoothed from there), and at full
  // detail only in Switzerland's own box (east of 10.25° is mostly Italy's Stelvio side). Its neighbours go on top
  { id: 'swisstopo-wide', tiles: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg', bounds: [5.8, 45.7, 10.6, 47.9], maxzoom: 15, attribution: '© swisstopo' },
  { id: 'swisstopo', tiles: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg', bounds: [5.95, 45.82, 10.25, 47.81], maxzoom: 19, attribution: '© swisstopo' },
  {
    id: 'basemap-at',
    tiles: 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg',
    bounds: [9.5, 46.35, 17.2, 49.05],
    maxzoom: 19,
    attribution: '<a href="https://basemap.at">basemap.at</a>',
  },
  {
    id: 'ign',
    tiles: 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg',
    bounds: [-5.2, 41.3, 9.6, 51.1],
    maxzoom: 19,
    fill: ['white'],
    attribution: '<a href="https://geoservices.ign.fr">IGN</a> orthophotos',
  },
  {
    id: 'pdok',
    tiles: 'https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg',
    bounds: [3.3, 50.7, 7.3, 53.6],
    maxzoom: 19,
    fill: ['white'],
    attribution: 'Luchtfoto <a href="https://www.pdok.nl">PDOK</a>',
  },
  // Portugal: white outside
  {
    id: 'pt',
    tiles: 'https://geo.dgterritorio.gov.pt/wms/ortos2025?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Ortos2025-RGB&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [-9.56, 36.95, -6.18, 42.16],
    maxzoom: 19,
    fill: ['white'],
    attribution: 'Ortofotos 2025 &copy; <a href="https://www.dgterritorio.gov.pt/">Direção-Geral do Território</a> (CC BY 4.0)',
  },
  // Belgium and Luxembourg: white outside
  {
    id: 'be-wal',
    tiles: 'https://geoservices.wallonie.be/arcgis/rest/services/IMAGERIE/ORTHO_LAST/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&f=image&format=jpg',
    bounds: [2.84, 49.49, 6.41, 50.82],
    maxzoom: 19,
    fill: ['white'],
    attribution: 'Orthophotos 2026 &copy; <a href="https://geoportail.wallonie.be/">SPW</a> (CC BY 4.0)',
  },
  {
    id: 'be-vlg',
    tiles: 'https://geo.api.vlaanderen.be/OMWRGBMRVL/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Ortho&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [2.54, 50.68, 5.92, 51.51],
    maxzoom: 19,
    fill: ['white'],
    attribution: 'Bron: Luchtopnamen <a href="https://www.vlaanderen.be/digitaal-vlaanderen">Digitaal Vlaanderen</a>',
  },
  {
    id: 'lu',
    tiles: 'https://wmts1.geoportail.lu/opendata/wmts/ortho_2025/GLOBAL_WEBMERCATOR_4_V3/{z}/{x}/{y}.jpeg',
    bounds: [5.72, 49.44, 6.55, 50.19],
    maxzoom: 20,
    fill: ['white'],
    attribution: 'Orthophoto 2025 &copy; <a href="https://act.public.lu/">ACT Luxembourg</a> (CC0)',
  },
  // Germany, state by state (no open Germany-wide service; Schleswig-Holstein sends no CORS header, so not it)
  {
    id: 'de-nw',
    tiles: 'https://www.wms.nrw.de/geobasis/wms_nw_dop?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=nw_dop_rgb&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [5.86, 50.32, 9.47, 52.54],
    maxzoom: 20,
    fill: ['white'],
    attribution: '<a href="https://www.bezreg-koeln.nrw.de/geobasis-nrw">Geobasis NRW</a> (dl-de/zero-2-0)',
  },
  {
    id: 'de-ni',
    tiles:
      'https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ni_dop20&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/vnd.jpeg-png&TRANSPARENT=TRUE',
    bounds: [6.65, 51.29, 11.6, 53.9],
    maxzoom: 19,
    attribution: '<a href="https://www.lgln.niedersachsen.de">LGLN</a> (2026), CC BY 4.0',
  },
  {
    id: 'de-he',
    tiles:
      'https://gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=he_dop_rgb&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/vnd.jpeg-png&TRANSPARENT=TRUE',
    bounds: [7.77, 49.39, 10.24, 51.66],
    maxzoom: 19,
    attribution: '<a href="https://hvbg.hessen.de">© HVBG Hessen</a>',
  },
  {
    id: 'de-rp',
    tiles:
      'https://geo4.service24.rlp.de/wms/rp_dop20.fcgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=rp_dop20&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/vnd.jpeg-png&TRANSPARENT=TRUE',
    bounds: [6.11, 48.96, 8.51, 50.95],
    maxzoom: 19,
    attribution: '©GeoBasis-DE / <a href="https://lvermgeo.rlp.de">LVermGeoRP</a> (2026), dl-de/by-2-0',
  },
  {
    id: 'de-sl',
    tiles:
      'https://geoportal.saarland.de/freewms/truedop?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=sl_dop20_rgb&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/vnd.jpeg-png&TRANSPARENT=TRUE',
    bounds: [6.35, 49.11, 7.41, 49.64],
    maxzoom: 19,
    attribution: '© GeoBasis DE/<a href="https://geoportal.saarland.de">LVGL-SL</a> (2026), dl-de/by-2-0',
  },
  {
    id: 'de-bw',
    tiles:
      'https://owsproxy.lgl-bw.de/owsproxy/ows/WMTS_LGL-BW_ATKIS_DOP_20_C?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=DOP_20_C&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX=GoogleMapsCompatible:{z}&TILEROW={y}&TILECOL={x}',
    bounds: [7.51, 47.53, 10.5, 49.8],
    maxzoom: 19,
    fill: ['white'],
    attribution: '<a href="https://www.lgl-bw.de">LGL-BW</a> (2026), dl-de/by-2-0',
  },
  {
    id: 'de-by',
    tiles: 'https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}',
    bounds: [8.97, 47.27, 13.84, 50.57],
    maxzoom: 19,
    attribution: '© <a href="https://geodaten.bayern.de">Bayerische Vermessungsverwaltung</a>, CC BY 4.0',
  },
  {
    id: 'de-th',
    tiles: 'https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=th_dop&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [9.87, 50.2, 12.66, 51.65],
    maxzoom: 19,
    fill: ['white'],
    attribution: '© <a href="https://www.geoportal-th.de">GDI-Th</a>, CC BY 4.0',
  },
  {
    id: 'de-sn',
    tiles: 'https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=sn_dop_020&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [11.87, 50.17, 15.04, 51.69],
    maxzoom: 19,
    fill: ['white'],
    attribution: 'Quelle: <a href="https://www.geodaten.sachsen.de">GeoSN</a>, dl-de/by-2-0',
  },
  {
    id: 'de-bb',
    tiles: 'https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=bebb_dop20c&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [11.26, 51.36, 14.77, 53.56],
    maxzoom: 19,
    fill: ['white'],
    attribution: '© <a href="https://geobasis-bb.de">GeoBasis-DE/LGB</a>, dl-de/by-2-0; © Geoportal Berlin, dl-de/by-2-0',
  },
  {
    id: 'de-mv',
    tiles: 'https://www.geodaten-mv.de/dienste/adv_dop?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=mv_dop&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [10.59, 53.11, 14.42, 54.69],
    maxzoom: 19,
    fill: ['white'],
    attribution: '© <a href="https://www.laiv-mv.de">GeoBasis-DE/M-V</a> 2026, CC BY 4.0',
  },
  {
    id: 'de-hb',
    tiles: 'https://geodienste.bremen.de/wms_dop_lb?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=dop10_2025_HB,dop10_2025_BHV&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [8.48, 53.01, 8.99, 53.23],
    maxzoom: 20,
    fill: ['white'],
    attribution: '© GeoBasis-DE / <a href="https://www.geo.bremen.de">Landesamt GeoInformation Bremen</a> 2025, CC BY 4.0',
  },
  {
    id: 'de-hb-bhv',
    tiles: 'https://geodienste.bremen.de/wms_dop_lb?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=dop10_2025_HB,dop10_2025_BHV&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [8.48, 53.46, 8.66, 53.61],
    maxzoom: 20,
    fill: ['white'],
    attribution: '© GeoBasis-DE / <a href="https://www.geo.bremen.de">Landesamt GeoInformation Bremen</a> 2025, CC BY 4.0',
  },
  {
    id: 'de-hh',
    tiles:
      'https://geodienste.hamburg.de/wms_dop_zeitreihe_belaubt?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=dop_zeitreihe_belaubt&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/vnd.jpeg-png&TRANSPARENT=TRUE&TIME=2024',
    bounds: [9.73, 53.39, 10.33, 53.75],
    maxzoom: 19,
    attribution: 'Freie und Hansestadt Hamburg, <a href="https://www.hamburg.de/lgv">LGV</a>, dl-de/by-2-0',
  },
  {
    id: 'de-be',
    tiles: 'https://gdi.berlin.de/services/wms/truedop_2026?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=truedop_2026&STYLES=&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [13.08, 52.33, 13.77, 52.68],
    maxzoom: 19,
    fill: ['white'],
    attribution: '© <a href="https://gdi.berlin.de">Geoportal Berlin</a> / TrueDOP 2026',
  },
  // Czechia, Slovenia, Estonia, Moldova, Finland
  {
    id: 'cz',
    tiles: 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO_WM/MapServer/tile/{z}/{y}/{x}',
    bounds: [12.09, 48.55, 18.86, 51.06],
    maxzoom: 19,
    attribution: '<a href="https://www.cuzk.gov.cz">© ČÚZK</a> ortofoto',
  },
  {
    id: 'si',
    tiles:
      'https://ipi.eprostor.gov.si/wms-si-gurs-dts/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=SI.GURS.ZPDZ:DOF025_3857&STYLES=&FORMAT=image/vnd.jpeg-png&TRANSPARENT=TRUE&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}',
    bounds: [13.35, 45.4, 16.62, 46.89],
    maxzoom: 19,
    attribution: '<a href="https://www.e-prostor.gov.si">Geodetska uprava RS</a>, DOF025',
  },
  {
    id: 'ee',
    tiles: 'https://tiles.maaamet.ee/tm/tms/1.0.0/foto@GMC/{z}/{x}/{y}.jpg',
    bounds: [21.7, 57.5, 28.25, 59.85],
    maxzoom: 18,
    scheme: 'tms',
    attribution: 'Ortofoto: <a href="https://geoportaal.maaruum.ee/opendata-licence">Maa- ja Ruumiamet</a>',
  },
  {
    id: 'md',
    tiles:
      'https://maps2.ingeocad.md/geoserver/orthophoto/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=orthophoto:md_2016-21_tr_ratio5_new2&STYLES=&FORMAT=image/jpeg&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}',
    bounds: [26.6, 45.45, 30.17, 48.5],
    maxzoom: 19,
    fill: ['white', 'black'],
    attribution: '© <a href="https://geoportalinds.gov.md">Agenţia Geodezie, Cartografie şi Cadastru / Geoportal INDS</a>',
  },
  {
    id: 'fi',
    tiles: 'https://tiles.kartat.kapsi.fi/ortokuva?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortokuva&STYLES=&SRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg',
    bounds: [19.45, 59.7, 31.59, 70.1],
    maxzoom: 18,
    fill: ['white'],
    attribution: 'Ortokuva &copy; <a href="https://www.maanmittauslaitos.fi/">Maanmittauslaitos</a> (CC BY 4.0), via <a href="https://kartat.kapsi.fi/">Kapsi</a>',
  },
  // Italy: AGEA's farm photos, a year per group of regions, the newest on top; then South Tyrol's own
  {
    id: 'it-agea-2022-nw',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2022/ImageServer/tile/{z}/{y}/{x}',
    bounds: [7.455, 42.223, 12.377, 44.7],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2022, CC BY 4.0',
  },
  {
    id: 'it-agea-2022-c',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2022/ImageServer/tile/{z}/{y}/{x}',
    bounds: [12.164, 41.673, 14.792, 43.975],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2022, CC BY 4.0',
  },
  {
    id: 'it-agea-2022-puglia',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2022/ImageServer/tile/{z}/{y}/{x}',
    bounds: [14.915, 39.772, 18.542, 42.231],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2022, CC BY 4.0',
  },
  {
    id: 'it-agea-2022-sicilia',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2022/ImageServer/tile/{z}/{y}/{x}',
    bounds: [11.905, 35.489, 15.667, 38.813],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2022, CC BY 4.0',
  },
  {
    id: 'it-agea-2022-sardegna',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2022/ImageServer/tile/{z}/{y}/{x}',
    bounds: [8.122, 38.848, 9.834, 41.325],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2022, CC BY 4.0',
  },
  {
    id: 'it-agea-2023-ne',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2023/ImageServer/tile/{z}/{y}/{x}',
    bounds: [10.379, 45.573, 13.958, 47.094],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2023, CC BY 4.0',
  },
  {
    id: 'it-agea-2023-er',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2023/ImageServer/tile/{z}/{y}/{x}',
    bounds: [9.164, 43.722, 12.794, 45.151],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2023, CC BY 4.0',
  },
  {
    id: 'it-agea-2023-c',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2023/ImageServer/tile/{z}/{y}/{x}',
    bounds: [11.414, 39.988, 15.81, 43.626],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2023, CC BY 4.0',
  },
  {
    id: 'it-agea-2023-basilicata',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2023/ImageServer/tile/{z}/{y}/{x}',
    bounds: [15.331, 39.873, 16.875, 41.15],
    maxzoom: 16,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2023, CC BY 4.0',
  },
  {
    id: 'it-agea-2024-n',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2024/ImageServer/tile/{z}/{y}/{x}',
    bounds: [6.622, 44.053, 13.126, 46.701],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2024, CC BY 4.0',
  },
  {
    id: 'it-agea-2024-molise',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2024/ImageServer/tile/{z}/{y}/{x}',
    bounds: [13.942, 41.363, 15.163, 42.075],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2024, CC BY 4.0',
  },
  {
    id: 'it-agea-2024-calabria',
    tiles: 'https://geoportale.agea.gov.it/image/rest/services/AgEA/Ortofoto_AgEA_2024/ImageServer/tile/{z}/{y}/{x}',
    bounds: [15.623, 37.898, 17.208, 40.145],
    maxzoom: 18,
    attribution: 'Ortofoto &copy; <a href="https://geoportale.agea.gov.it/">AGEA</a> 2024, CC BY 4.0',
  },
  {
    id: 'it-bz',
    tiles: 'https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wmts/Aerial-2023-RGB/EPSG_3857/{z}/{x}/{y}.png',
    bounds: [10.35, 46.175, 12.525, 47.142],
    maxzoom: 19,
    attribution: 'Orthofoto 2023 &copy; <a href="https://geokatalog.buergernetz.bz.it/">Autonome Provinz Bozen - Südtirol</a>, CC BY 4.0',
  },
  // Japan
  {
    id: 'gsi',
    tiles: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
    bounds: [122.9, 24, 146, 45.6],
    maxzoom: 18,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a>',
  },
]

/** Where a tile URL is served from: `https://host[:port]`. */
export const originOf = (url: string): string => /^https:\/\/[^/?#]+/.exec(url)?.[0] ?? ''

/** Every host the map asks: the base map, the terrain, and each aerial photo service. */
export const MAP_TILE_ORIGINS: readonly string[] = [...new Set(['https://tiles.openfreemap.org', 'https://elevation-tiles-prod.s3.amazonaws.com', ...IMAGERY.map((s) => originOf(s.tiles))])]
