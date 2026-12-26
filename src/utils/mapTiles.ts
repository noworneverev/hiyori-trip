import L from 'leaflet';

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/**
 * Attaches an API-key-free OpenStreetMap tile layer paired with Hiyori's CSS
 * editorial grading (low-saturation warm stone in light mode, restrained
 * monochrome obsidian in dark mode via `.leaflet-tile-pane` filters in index.css).
 */
export function attachEditorialTileLayer(map: L.Map): () => void {
  const tileLayer = L.tileLayer(OSM_TILE_URL, {
    maxZoom: 19,
    crossOrigin: true,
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
