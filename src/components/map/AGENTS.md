# src/components/map
- MapTiler key (MAPTILER_API_KEY) never reaches the browser: geocodeAddress searches server-side and map images go through /api/tiles/$z/$x/$y with the short-lived token from getMapSession (TILE_TOKEN_SECRET). Leaflet is loaded only via React.lazy (src/components/map); geocoding failure never blocks saving a job.
