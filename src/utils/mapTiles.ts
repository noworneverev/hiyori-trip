import L from 'leaflet';

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const LEGACY_OSM_CACHE_NAME = 'osm-tiles-cache';

let purgedLegacyCache = false;

function purgeLegacyPoisonedTileCache() {
  if (purgedLegacyCache) return;
  purgedLegacyCache = true;
  if (typeof window !== 'undefined' && 'caches' in window) {
    window.caches.delete(LEGACY_OSM_CACHE_NAME).catch(() => {});
  }
}

/**
 * Attaches an API-key-free OpenStreetMap tile layer paired with Hiyori's CSS
 * editorial grading (low-saturation warm stone in light mode, restrained
 * monochrome obsidian in dark mode via `.leaflet-tile-pane` filters in index.css).
 *
 * Explicitly sends origin-only `Referer` (`strict-origin-when-cross-origin`)
 * to comply with OpenStreetMap's Tile Usage Policy without leaking query strings.
 */
export function attachEditorialTileLayer(map: L.Map): () => void {
  purgeLegacyPoisonedTileCache();

  const tileLayer = L.tileLayer(OSM_TILE_URL, {
    maxZoom: 19,
    crossOrigin: true,
    referrerPolicy: 'strict-origin-when-cross-origin',
  }).addTo(map);

  const attribution = L.control
    .attribution({
      prefix: false,
      position: 'bottomright',
    })
    .addAttribution(
      '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
    )
    .addTo(map);

  return () => {
    try {
      map.removeLayer(tileLayer);
      attribution.remove();
    } catch {
      // Map may already be tearing down
    }
  };
}
