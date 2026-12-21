# Offline Geography Sources

Country outlines: world-atlas 2.0.2, derived from Natural Earth 4.1.0, ISC redistribution. State/province outlines: Natural Earth 5.1.2, public domain. Natural Earth terms: https://www.naturalearthdata.com/about/terms-of-use/ . Map boundaries are cartographic source data, not a statement of territorial status, delivery eligibility or facility coordinates.

The build selects US, CA, UK, DE, AU, JP, CN and TW subdivisions, using 50m data where available and 10m elsewhere. UK constituent countries are assembled using the original geonunit field. Coordinates are rounded to four decimal places. Exact source URLs and checksums are in geography-manifest.json.

Projection: d3-geo 3.1.1 (ISC). Topology conversion: topojson-client 3.1.0 (ISC). Rendering: Three.js 0.180.0 (MIT). Bundled license files remain beside the offline runtime. Business records carry country/subdivision scope only; markers do not represent warehouse street addresses.
