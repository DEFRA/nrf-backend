export const boundaryGeometryWgs84 = {
  type: 'Polygon',
  coordinates: [
    [
      [-1.0, 52.0],
      [-1.0, 52.001],
      [-0.999, 52.001],
      [-1.0, 52.0]
    ]
  ]
}

export const boundaryGeojson = {
  boundaryGeometryOriginal: {
    type: 'Polygon',
    coordinates: [
      [
        [582814.9267999995, 328188.88990000077],
        [582808.8858000003, 328203.7290000003],
        [582824.9649, 328210.16789999977],
        [582830.0904000001, 328196.99540000036],
        [582814.9267999995, 328188.88990000077]
      ]
    ],
    crs: {
      type: 'name',
      properties: {
        name: 'urn:ogc:def:crs:EPSG::27700'
      }
    }
  },
  boundaryGeometryWgs84,
  intersectingEdps: [
    {
      label: 'Norfolk Fens east',
      edpId: 123
    }
  ],
  intersectingExcludedAreas: [],
  boundaryMetadata: {}
}

/** The file name of an uploaded boundary */
export const boundaryFilename = 'site-boundary.shp'

// A boundary the user drew in request to use, as the certificate request sends it
export const drawnRequestToUseBoundary = {
  boundaryEntryType: 'draw',
  boundaryGeojson
}
