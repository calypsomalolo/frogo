/**
 * The one mooring map source used by the whole app. The Captain's Log snorkel
 * destination picker and the Crew Resources mooring section both read this
 * constant, so a change here updates both places at once and no copy of the
 * map data exists in the app.
 *
 * Source: Mālama Kai Foundation interactive mooring map (ArcGIS Instant Apps).
 */
export const MOORING_MAP_URL =
  'https://malamakaifoundat.maps.arcgis.com/apps/instant/basic/index.html?appid=fc5e057ca2224310a8c366bc70f34a71&locale=en&center=-157.1417;20.5612&level=7';

/** The map's own published title, shown as the viewer heading. */
export const MOORING_MAP_TITLE = 'Mālama Kai Foundation mooring map';
