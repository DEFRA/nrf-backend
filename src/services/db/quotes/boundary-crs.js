const CRS_WGS84 = 4326

/**
 * The SRID a boundary geometry is stored with: the one named in its GeoJSON
 * `crs` member (e.g. `urn:ogc:def:crs:EPSG::27700`), or WGS84 when it has none.
 *
 * @param {import('../../impact-assessor/impact-assessor.js').GeoJson} geometry
 * @returns {number}
 */
export const getBoundaryCrs = (geometry) => {
  const crsFromGeometry = geometry.crs?.properties?.name.split('::')?.[1]
  return crsFromGeometry ? Number.parseInt(crsFromGeometry, 10) : CRS_WGS84
}
