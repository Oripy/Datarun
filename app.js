const STORAGE_KEY = 'datarun-recordings-v1';
const palette = ['#6f9a8d', '#df8c68', '#718bb0', '#b69a62', '#956f91', '#79a05f'];

let recordings = loadRecordings();
let selectedId = recordings[0]?.id || null;
let mapMarker = null;
let replayMarkers = [];
let chartReplayMarkers = new Map();
let chartReplayLabels = new Map();
let chartReplayPositionFor = new Map();
let chartRoutePositions = new Map();
let replayPlaying = false;
let replayElapsed = 0;
let replaySyncMode = 'synchronized';
let replaySpeed = Number(document.querySelector('#replaySpeed').value);
let replayFrame = null;
let replayLastTimestamp = null;
const mobileLayout = window.matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)');

const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([46.8, 2.5], 6);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

const elements = {
  sidebar: document.querySelector('#sidebar'),
  sidebarBackdrop: document.querySelector('#sidebarBackdrop'),
  menuButton: document.querySelector('#menuButton'),
  recordingsList: document.querySelector('#recordingsList'),
  dropZone: document.querySelector('#dropZone'),
  fileInput: document.querySelector('#fileInput'),
  emptyMap: document.querySelector('#emptyMap'),
  chart: document.querySelector('#elevationChart'),
  chartEmpty: document.querySelector('#chartEmpty'),
  chartTitle: document.querySelector('#chartTitle'),
  chartStats: document.querySelector('#chartStats'),
  workspace: document.querySelector('.workspace'),
  panelDivider: document.querySelector('#panelDivider'),
  clearAll: document.querySelector('#clearAllButton'),
  replayButton: document.querySelector('#replayButton'),
  replayRange: document.querySelector('#replayRange'),
  replaySpeed: document.querySelector('#replaySpeed'),
  replayTime: document.querySelector('#replayTime'),
  replayEndTime: document.querySelector('#replayEndTime')
};

function setSidebarOpen(isOpen) {
  elements.sidebar.classList.toggle('open', isOpen);
  elements.sidebarBackdrop.classList.toggle('visible', isOpen);
  elements.menuButton.setAttribute('aria-expanded', String(isOpen));
  elements.menuButton.setAttribute('aria-label', isOpen ? 'Close recordings menu' : 'Open recordings menu');
}

function loadRecordings() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(value)
      ? value.map(recording => ({ ...recording, enabled: recording.enabled !== false }))
      : [];
  } catch (_) {
    return [];
  }
}

function getEnabledRecordings() {
  return recordings.filter(recording => recording.enabled !== false);
}

function saveRecordings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recordings));
  } catch (_) {
    alert('The browser could not save all recordings because storage is full.');
  }
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatDistance(meters) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function haversine(a, b) {
  const radius = 6371000;
  const lat1 = a.lat * Math.PI / 180;
  const lat2 = b.lat * Math.PI / 180;
  const deltaLat = (b.lat - a.lat) * Math.PI / 180;
  const deltaLon = (b.lon - a.lon) * Math.PI / 180;
  const h = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

function parseGPX(text, filename) {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('This file is not valid GPX XML.');
  const nodes = [...xml.querySelectorAll('trkpt')];
  if (!nodes.length) throw new Error('No track points found in this GPX file.');

  const waypoints = [...xml.querySelectorAll('wpt')]
    .map((node, index) => {
      const lat = Number(node.getAttribute('lat'));
      const lon = Number(node.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const elevationNode = node.querySelector('ele');
      return {
        lat,
        lon,
        ele: elevationNode ? Number.parseFloat(elevationNode.textContent) : null,
        name: node.querySelector('name')?.textContent?.trim() || `Waypoint ${index + 1}`,
        description: node.querySelector('desc')?.textContent?.trim() || ''
      };
    })
    .filter(Boolean);
  const points = [];
  let cumulativeDistance = 0;
  let previous = null;
  nodes.forEach((node) => {
    const lat = Number(node.getAttribute('lat'));
    const lon = Number(node.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const elevationNode = node.querySelector('ele');
    const timeNode = node.querySelector('time');
    const point = {
      lat,
      lon,
      ele: elevationNode ? Number.parseFloat(elevationNode.textContent) : null,
      time: timeNode ? Date.parse(timeNode.textContent) : null,
      distance: cumulativeDistance
    };
    if (previous) cumulativeDistance += haversine(previous, point);
    point.distance = cumulativeDistance;
    points.push(point);
    previous = point;
  });

  const elevationPoints = points.filter(point => Number.isFinite(point.ele));
  const times = points.filter(point => Number.isFinite(point.time)).map(point => point.time);
  const nameNode = xml.querySelector('trk > name') || xml.querySelector('metadata name');
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    name: nameNode?.textContent?.trim() || filename.replace(/\.gpx$/i, ''),
    filename,
    points,
    waypoints,
    distance: cumulativeDistance,
    elevationGain: calculateElevationGain(elevationPoints),
    duration: times.length > 1 ? (Math.max(...times) - Math.min(...times)) / 1000 : 0,
    startTime: times.length ? Math.min(...times) : null,
    endTime: times.length ? Math.max(...times) : null,
    color: palette[recordings.length % palette.length],
    enabled: true
  };
}

function calculateElevationGain(points) {
  let gain = 0;
  for (let i = 1; i < points.length; i++) {
    const change = points[i].ele - points[i - 1].ele;
    if (change > 0) gain += change;
  }
  return gain;
}

async function handleFiles(fileList) {
  const files = [...fileList].filter(file => /\.gpx$/i.test(file.name));
  if (!files.length) {
    alert('Please choose one or more GPX files.');
    return;
  }
  for (const file of files) {
    try {
      const text = await file.text();
      const recording = parseGPX(text, file.name);
      recordings.push(recording);
      selectedId = recording.id;
    } catch (error) {
      alert(error.message || `Could not read ${file.name}.`);
    }
  }
  stopReplay(true);
  saveRecordings();
  render(true);
}

function removeRecording(id) {
  recordings = recordings.filter(recording => recording.id !== id);
  if (selectedId === id) selectedId = recordings[0]?.id || null;
  stopReplay(true);
  saveRecordings();
  render(true);
}

function render(fitMap = false) {
  renderRecordings();
  renderMap(fitMap);
  renderChart();
  updateReplayUi();
}

function renderRecordings() {
  elements.recordingsList.innerHTML = recordings.map(recording => {
    const displayName = recording.filename || recording.name;
    return `
    <div class="recording-item ${recording.id === selectedId ? 'selected' : ''}" data-id="${recording.id}" title="${escapeHtml(displayName)}">
      <input class="recording-checkbox" type="checkbox" data-enabled="${recording.id}" aria-label="Include ${escapeHtml(displayName)}" ${recording.enabled !== false ? 'checked' : ''}>
      <span class="recording-dot" style="background:${recording.color}"></span>
      <div class="recording-info">
        <span class="recording-name">${escapeHtml(displayName)}</span>
        <span class="recording-meta">${formatDistance(recording.distance)} · ${formatDuration(recording.duration)}</span>
      </div>
      <button class="recording-remove" data-remove="${recording.id}" title="Remove">×</button>
    </div>
  `;
  }).join('');

  elements.recordingsList.querySelectorAll('.recording-item').forEach(item => {
    item.addEventListener('click', () => {
      selectedId = item.dataset.id;
      render(true);
    });
  });
  elements.recordingsList.querySelectorAll('[data-remove]').forEach(button => {
    button.addEventListener('click', event => {
      event.stopPropagation();
      removeRecording(button.dataset.remove);
    });
  });
  elements.recordingsList.querySelectorAll('[data-enabled]').forEach(checkbox => {
    checkbox.addEventListener('click', event => event.stopPropagation());
    checkbox.addEventListener('change', event => {
      const recording = recordings.find(item => item.id === checkbox.dataset.enabled);
      if (!recording) return;
      recording.enabled = event.target.checked;
      stopReplay(true);
      saveRecordings();
      render(false);
    });
  });
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}

function getStartTime(recording) {
  if (Number.isFinite(recording.startTime)) return recording.startTime;
  const times = recording.points.map(point => point.time).filter(Number.isFinite);
  return times.length ? Math.min(...times) : null;
}

function getEndTime(recording) {
  if (Number.isFinite(recording.endTime)) return recording.endTime;
  const times = recording.points.map(point => point.time).filter(Number.isFinite);
  return times.length ? Math.max(...times) : null;
}

function getRecordingDuration(recording) {
  const start = getStartTime(recording);
  const end = getEndTime(recording);
  if (Number.isFinite(start) && Number.isFinite(end)) return Math.max(0, (end - start) / 1000);
  return Number.isFinite(recording.duration) ? Math.max(0, recording.duration) : 0;
}

function getTimestampRange() {
  const timestampedRecordings = getEnabledRecordings()
    .filter(recording => Number.isFinite(getStartTime(recording)) && Number.isFinite(getEndTime(recording)));
  if (!timestampedRecordings.length) return null;
  return {
    start: Math.min(...timestampedRecordings.map(getStartTime)),
    end: Math.max(...timestampedRecordings.map(getEndTime))
  };
}

function getLongestRecording() {
  return getEnabledRecordings().reduce((longest, recording) =>
    !longest || recording.distance > longest.distance ? recording : longest,
  null);
}

function createRoutePositionMapper(route) {
  if (!route?.points?.length) {
    return {
      mapPoint: point => point.distance || 0,
      mapSequence: points => points.map(point => point.distance || 0)
    };
  }
  const referenceLatitude = route.points.reduce((sum, routePoint) => sum + routePoint.lat, 0) / route.points.length;
  const longitudeScale = Math.cos(referenceLatitude * Math.PI / 180);
  const toMeters = (lat, lon) => ({
    x: lon * longitudeScale * 111320,
    y: lat * 110540
  });
  const cellSize = 100;
  const maxIndexedSearchRadius = 16;
  const candidateTolerance = 20;
  const segmentsByCell = new Map();
  const routeSegments = [];
  const projectedPoints = route.points.map(point => toMeters(point.lat, point.lon));
  const cellKey = (x, y) => `${x},${y}`;
  let routeMinCellX = Infinity;
  let routeMaxCellX = -Infinity;
  let routeMinCellY = Infinity;
  let routeMaxCellY = -Infinity;

  for (let i = 1; i < projectedPoints.length; i++) {
    const start = projectedPoints[i - 1];
    const end = projectedPoints[i];
    const segmentMinCellX = Math.floor(Math.min(start.x, end.x) / cellSize);
    const segmentMaxCellX = Math.floor(Math.max(start.x, end.x) / cellSize);
    const segmentMinCellY = Math.floor(Math.min(start.y, end.y) / cellSize);
    const segmentMaxCellY = Math.floor(Math.max(start.y, end.y) / cellSize);
    const segment = {
      index: i,
      start,
      end,
      deltaX: end.x - start.x,
      deltaY: end.y - start.y,
      lengthSquared: (end.x - start.x) ** 2 + (end.y - start.y) ** 2
    };
    routeSegments.push(segment);
    routeMinCellX = Math.min(routeMinCellX, segmentMinCellX);
    routeMaxCellX = Math.max(routeMaxCellX, segmentMaxCellX);
    routeMinCellY = Math.min(routeMinCellY, segmentMinCellY);
    routeMaxCellY = Math.max(routeMaxCellY, segmentMaxCellY);
    for (let cellX = segmentMinCellX; cellX <= segmentMaxCellX; cellX++) {
      for (let cellY = segmentMinCellY; cellY <= segmentMaxCellY; cellY++) {
        const key = cellKey(cellX, cellY);
        const cellSegments = segmentsByCell.get(key) || [];
        cellSegments.push(segment);
        segmentsByCell.set(key, cellSegments);
      }
    }
  }

  const findCandidates = point => {
    if (projectedPoints.length === 1) {
      return [{ distanceSquared: 0, position: route.points[0].distance || 0, tangentX: 0, tangentY: 0 }];
    }
    const target = toMeters(point.lat, point.lon);
    const centerCellX = Math.floor(target.x / cellSize);
    const centerCellY = Math.floor(target.y / cellSize);
    const visited = new Set();
    const candidates = [];
    let closestDistanceSquared = Infinity;
    const considerSegment = segment => {
      if (visited.has(segment.index)) return;
      visited.add(segment.index);
      const fraction = segment.lengthSquared
        ? Math.max(0, Math.min(1, ((target.x - segment.start.x) * segment.deltaX
          + (target.y - segment.start.y) * segment.deltaY) / segment.lengthSquared))
        : 0;
      const deltaX = target.x - (segment.start.x + fraction * segment.deltaX);
      const deltaY = target.y - (segment.start.y + fraction * segment.deltaY);
      const distanceSquared = deltaX ** 2 + deltaY ** 2;
      const startPoint = route.points[segment.index - 1];
      const endPoint = route.points[segment.index];
      const position = (startPoint.distance || 0)
        + fraction * ((endPoint.distance || 0) - (startPoint.distance || 0));

      closestDistanceSquared = Math.min(closestDistanceSquared, distanceSquared);
      candidates.push({
        distanceSquared,
        position,
        tangentX: segment.lengthSquared ? segment.deltaX / Math.sqrt(segment.lengthSquared) : 0,
        tangentY: segment.lengthSquared ? segment.deltaY / Math.sqrt(segment.lengthSquared) : 0
      });
    };

    if (centerCellX < routeMinCellX || centerCellX > routeMaxCellX
      || centerCellY < routeMinCellY || centerCellY > routeMaxCellY) {
      routeSegments.forEach(considerSegment);
    } else {
      for (let radius = 0; ; radius++) {
        for (let offsetX = -radius; offsetX <= radius; offsetX++) {
          for (let offsetY = -radius; offsetY <= radius; offsetY++) {
            if (radius && Math.abs(offsetX) !== radius && Math.abs(offsetY) !== radius) continue;
            const segments = segmentsByCell.get(cellKey(centerCellX + offsetX, centerCellY + offsetY)) || [];
            segments.forEach(considerSegment);
          }
        }

        if (Number.isFinite(closestDistanceSquared)
          && Math.sqrt(closestDistanceSquared) + candidateTolerance <= radius * cellSize) break;
        if (visited.size === routeSegments.length || radius === maxIndexedSearchRadius) {
          routeSegments.forEach(considerSegment);
          break;
        }
      }
    }

    const maximumDistanceSquared = (Math.sqrt(closestDistanceSquared) + candidateTolerance) ** 2;
    return candidates.filter(candidate => candidate.distanceSquared <= maximumDistanceSquared);
  };

  const mapPoint = point => findCandidates(point).reduce((nearest, candidate) =>
    !nearest || candidate.distanceSquared < nearest.distanceSquared ? candidate : nearest,
  null)?.position || 0;

  const mapSequence = points => {
    let previousPosition = null;
    return points.map((point, index) => {
      const candidates = findCandidates(point);
      const previousPoint = points[index - 1];
      const nextPoint = points[index + 1];
      const directionPoint = previousPoint || nextPoint;
      let movementX = 0;
      let movementY = 0;
      let movementLength = 0;

      if (directionPoint) {
        const from = toMeters(directionPoint.lat, directionPoint.lon);
        const to = toMeters(point.lat, point.lon);
        movementX = previousPoint ? to.x - from.x : from.x - to.x;
        movementY = previousPoint ? to.y - from.y : from.y - to.y;
        movementLength = Math.hypot(movementX, movementY);
      }

      const sourceDistance = previousPoint && Number.isFinite(point.distance)
        && Number.isFinite(previousPoint.distance)
        ? Math.max(0, point.distance - previousPoint.distance)
        : movementLength;
      const chosen = candidates.reduce((best, candidate) => {
        let score = Math.sqrt(candidate.distanceSquared);
        if (previousPosition !== null) {
          const maximumStep = Math.max(30, sourceDistance * 4);
          score += Math.max(0, Math.abs(candidate.position - previousPosition) - maximumStep) * 0.75;
        }
        if (movementLength > 2) {
          const alignment = (movementX * candidate.tangentX + movementY * candidate.tangentY) / movementLength;
          score += (1 - alignment) * 8;
        }
        return !best || score < best.score ? { candidate, score } : best;
      }, null)?.candidate;

      const position = chosen?.position || 0;
      previousPosition = position;
      return position;
    });
  };

  return { mapPoint, mapSequence };
}

function getReplayDuration() {
  if (replaySyncMode === 'timestamps') {
    const range = getTimestampRange();
    return range ? Math.max(0, (range.end - range.start) / 1000) : 0;
  }
  return getEnabledRecordings().reduce((duration, recording) => Math.max(duration, getRecordingDuration(recording)), 0);
}

function formatReplayTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getReplayPoint(recording, elapsedSeconds) {
  if (replaySyncMode === 'timestamps') {
    const start = getStartTime(recording);
    const end = getEndTime(recording);
    const range = getTimestampRange();
    if (!range || !Number.isFinite(start) || !Number.isFinite(end)) return null;
    const target = range.start + elapsedSeconds * 1000;
    if (target < start || target > end) return null;
    const timedPoints = recording.points.filter(point => Number.isFinite(point.time));
    if (!timedPoints.length) return null;
    return timedPoints.reduce((nearest, point) =>
      Math.abs(point.time - target) < Math.abs(nearest.time - target) ? point : nearest
    );
  }

  const duration = getRecordingDuration(recording);
  if (elapsedSeconds > duration) return null;
  const timedPoints = recording.points.filter(point => Number.isFinite(point.time));
  if (timedPoints.length) {
    const target = getStartTime(recording) + elapsedSeconds * 1000;
    return timedPoints.reduce((nearest, point) =>
      Math.abs(point.time - target) < Math.abs(nearest.time - target) ? point : nearest
    );
  }
  if (!recording.points.length) return null;
  const fraction = duration ? Math.max(0, Math.min(1, elapsedSeconds / duration)) : 0;
  const index = Math.round(fraction * (recording.points.length - 1));
  return recording.points[index];
}

function clearReplayMarkers() {
  replayMarkers.forEach(marker => map.removeLayer(marker));
  replayMarkers = [];
}

function updateReplayMarkers() {
  clearReplayMarkers();
  getEnabledRecordings().forEach(recording => {
    const point = getReplayPoint(recording, replayElapsed);
    if (!point) return;
    const icon = L.divIcon({
      className: '',
      html: `<div class="map-marker-dot" style="background:${recording.color}"></div>`,
      iconSize: [12, 12]
    });
    replayMarkers.push(L.marker([point.lat, point.lon], { icon, zIndexOffset: 1000 }).addTo(map));
  });
}

function updateReplayUi() {
  const duration = getReplayDuration();
  replayElapsed = Math.max(0, Math.min(duration, replayElapsed));
  elements.replayRange.max = String(Math.ceil(duration));
  elements.replayRange.value = String(Math.floor(replayElapsed));
  elements.replayTime.textContent = formatReplayTime(replayElapsed);
  elements.replayEndTime.textContent = formatReplayTime(duration);
  elements.replayButton.disabled = !getEnabledRecordings().length || duration <= 0;
  updateReplayMarkers();
  highlightReplayInChart();
}

function highlightReplayInChart() {
  const activePositions = [];
  getEnabledRecordings().forEach(recording => {
    const marker = chartReplayMarkers.get(recording.id);
    const label = chartReplayLabels.get(recording.id);
    const getPosition = chartReplayPositionFor.get(recording.id);
    const point = getReplayPoint(recording, replayElapsed);
    if (!marker || !getPosition || !point) {
      if (marker) marker.style.display = 'none';
      if (label) label.style.display = 'none';
      return;
    }
    const position = getPosition(point);
    if (!position) {
      marker.style.display = 'none';
      label.style.display = 'none';
      return;
    }
    marker.setAttribute('cx', position.x);
    marker.setAttribute('cy', position.y);
    marker.style.display = 'block';
    activePositions.push({ recording, marker, label, position });
  });

  if (!activePositions.length) return;
  const slowestDistance = Math.min(...activePositions.map(item => item.position.distance));
  activePositions.forEach(({ label, recording, position }) => {
    const difference = position.distance - slowestDistance;
    if (difference < 1) {
      label.style.display = 'none';
      return;
    }
    label.setAttribute('x', position.x);
    label.setAttribute('y', position.y - 9);
    label.textContent = `+${(difference / 1000).toFixed(2)} km`;
    label.style.display = 'block';
  });
}

function stopReplay(reset = false) {
  replayPlaying = false;
  if (replayFrame) cancelAnimationFrame(replayFrame);
  replayFrame = null;
  replayLastTimestamp = null;
  elements.replayButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7Z"/></svg>';
  elements.replayButton.setAttribute('aria-label', 'Play synchronized replay');
  if (reset) {
    replayElapsed = 0;
    updateReplayUi();
  }
}

function replayStep(timestamp) {
  if (!replayPlaying) return;
  if (replayLastTimestamp !== null) {
    replayElapsed += (timestamp - replayLastTimestamp) / 1000 * replaySpeed;
  }
  replayLastTimestamp = timestamp;
  const duration = getReplayDuration();
  if (replayElapsed >= duration) {
    replayElapsed = duration;
    updateReplayUi();
    stopReplay(false);
    return;
  }
  updateReplayUi();
  replayFrame = requestAnimationFrame(replayStep);
}

function toggleReplay() {
  if (!getEnabledRecordings().length || getReplayDuration() <= 0) return;
  if (replayPlaying) {
    stopReplay(false);
  } else {
    if (replayElapsed >= getReplayDuration()) replayElapsed = 0;
    replayPlaying = true;
    replayLastTimestamp = null;
    elements.replayButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z"/></svg>';
    elements.replayButton.setAttribute('aria-label', 'Pause synchronized replay');
    replayFrame = requestAnimationFrame(replayStep);
  }
}

let polylines = [];
let waypointMarkers = [];
function renderMap(fitMap) {
  polylines.forEach(layer => map.removeLayer(layer));
  polylines = [];
  waypointMarkers.forEach(marker => map.removeLayer(marker));
  waypointMarkers = [];
  clearReplayMarkers();
  if (mapMarker) {
    map.removeLayer(mapMarker);
    mapMarker = null;
  }

  if (!recordings.length) {
    elements.emptyMap.classList.remove('hidden');
    if (fitMap) map.setView([46.8, 2.5], 6);
    return;
  }
  elements.emptyMap.classList.add('hidden');

  const bounds = [];
  recordings.forEach(recording => {
    const coordinates = recording.points.map(point => [point.lat, point.lon]);
    if (!coordinates.length) return;
    const isSelected = recording.id === selectedId;
    const isEnabled = recording.enabled !== false;
    const line = L.polyline(coordinates, {
      color: isEnabled ? recording.color : 'CornflowerBlue',
      weight: isSelected ? 6 : 3,
      opacity: isEnabled ? 1 : 0.85
    }).addTo(map);
    line.on('click', event => {
      const nearest = getNearestPoint(recording, event.latlng.lat, event.latlng.lng);
      selectMapPoint(recording, nearest);
    });
    polylines.push(line);
    bounds.push(...coordinates);

    if (isEnabled) {
      (recording.waypoints || []).forEach(waypoint => {
        const icon = L.divIcon({
          className: 'waypoint-marker-icon',
          html: `<svg class="map-waypoint-pin" viewBox="0 0 24 30" aria-hidden="true"><path d="M12 29S2 18.2 2 11a10 10 0 1 1 20 0c0 7.2-10 18-10 18Z" fill="${recording.color}" stroke="white" stroke-width="1.5"/><circle cx="12" cy="11" r="3.5" fill="white"/></svg>`,
          iconSize: [24, 30],
          iconAnchor: [12, 29],
          popupAnchor: [0, -28],
          tooltipAnchor: [0, -27]
        });
        const marker = L.marker([waypoint.lat, waypoint.lon], {
          icon,
          title: waypoint.name,
          alt: waypoint.name,
          zIndexOffset: 500
        }).addTo(map);
        marker.bindTooltip(escapeHtml(waypoint.name), { direction: 'top' });
        if (waypoint.description) {
          marker.bindPopup(`<strong>${escapeHtml(waypoint.name)}</strong><br>${escapeHtml(waypoint.description)}`);
        }
        waypointMarkers.push(marker);
        bounds.push([waypoint.lat, waypoint.lon]);
      });
    }
  });
  if (fitMap) {
    const selectedRecording = recordings.find(recording => recording.id === selectedId);
    const selectedCoordinates = selectedRecording?.points.map(point => [point.lat, point.lon]) || [];
    if (selectedCoordinates.length) {
      map.fitBounds(selectedCoordinates, { padding: [30, 30] });
    } else if (bounds.length) {
      map.fitBounds(bounds, { padding: [30, 30] });
    }
  }
}

function getNearestPoint(recording, lat, lon) {
  let nearest = recording.points[0];
  let nearestDistance = Infinity;
  recording.points.forEach(point => {
    const distance = (point.lat - lat) ** 2 + (point.lon - lon) ** 2;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = point;
    }
  });
  return nearest;
}

function selectMapPoint(recording, point) {
  selectedId = recording.id;
  renderRecordings();
  renderMap(false);
  renderChart();
  if (mapMarker) map.removeLayer(mapMarker);
  const icon = L.divIcon({ className: '', html: `<div class="map-marker-dot" style="background:${recording.color}"></div>`, iconSize: [12, 12] });
  mapMarker = L.marker([point.lat, point.lon], { icon }).addTo(map);
  highlightChartPoint(recording, point);
}

function renderChart() {
  const recording = recordings.find(item => item.id === selectedId);
  elements.chart.innerHTML = '';
  chartReplayMarkers = new Map();
  chartReplayLabels = new Map();
  chartReplayPositionFor = new Map();
  chartRoutePositions = new Map();
  if (!recording) {
    elements.chartTitle.textContent = 'No recording selected';
    elements.chartStats.innerHTML = '';
    elements.chartEmpty.style.display = 'block';
    elements.chartEmpty.textContent = 'Elevation data will appear here';
    return;
  }

  elements.chartTitle.textContent = recording.name;
  elements.chartEmpty.style.display = 'none';
  elements.chartStats.innerHTML = `
    <div class="stat"><span class="stat-value">${formatDistance(recording.distance)}</span><span class="stat-label">Distance</span></div>
    <div class="stat"><span class="stat-value">${Math.round(recording.elevationGain)} m</span><span class="stat-label">Elevation gain</span></div>
  `;

  const chartRecordings = getEnabledRecordings()
    .map(item => ({ recording: item, points: item.points.filter(point => Number.isFinite(point.ele)) }))
    .filter(item => item.points.length);
  if (!chartRecordings.length) {
    elements.chartEmpty.style.display = 'block';
    elements.chartEmpty.textContent = 'No elevation data in these recordings';
    return;
  }

  const rect = elements.chart.getBoundingClientRect();
  const width = Math.max(rect.width, 300);
  const height = Math.max(rect.height, 120);
  const margin = { top: 8, right: 8, bottom: 24, left: 42 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  elements.chart.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const allElevationPoints = chartRecordings.flatMap(item => item.points);
  const minElevation = Math.floor(Math.min(...allElevationPoints.map(p => p.ele)) / 50) * 50;
  const maxElevation = Math.ceil(Math.max(...allElevationPoints.map(p => p.ele)) / 50) * 50;
  const elevationRange = maxElevation - minElevation || 100;
  const longestRecording = getLongestRecording();
  const routeDistance = longestRecording?.distance || 1;
  const routeMapper = createRoutePositionMapper(longestRecording);
  getEnabledRecordings().forEach(item => {
    const positions = item.id === longestRecording?.id
      ? item.points.map(point => point.distance)
      : routeMapper.mapSequence(item.points);
    item.points.forEach((point, index) => chartRoutePositions.set(point, positions[index]));
  });
  const routePosition = (recording, point) => recording.id === longestRecording?.id
    ? point.distance
    : chartRoutePositions.get(point) ?? routeMapper.mapPoint(point);
  const elevationProfiles = chartRecordings.map(item => ({
    recording: item.recording,
    points: item.points
      .map(point => ({ distance: routePosition(item.recording, point), elevation: point.ele }))
      .sort((a, b) => a.distance - b.distance)
      .reduce((profile, point) => {
        const previous = profile.at(-1);
        if (previous && Math.abs(previous.distance - point.distance) < 0.1) {
          previous.elevation = (previous.elevation * previous.count + point.elevation) / (previous.count + 1);
          previous.count++;
        } else {
          profile.push({ ...point, count: 1 });
        }
        return profile;
      }, [])
  }));
  const getProfileElevation = (profile, distance) => {
    if (!profile.length || distance < profile[0].distance || distance > profile.at(-1).distance) return null;
    let low = 0;
    let high = profile.length - 1;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (profile[middle].distance <= distance) low = middle;
      else high = middle;
    }
    const start = profile[low];
    const end = profile[high];
    if (start.distance === end.distance) return start.elevation;
    const fraction = (distance - start.distance) / (end.distance - start.distance);
    return start.elevation + fraction * (end.elevation - start.elevation);
  };
  const getAverageElevation = distance => {
    const elevations = elevationProfiles
      .map(profile => getProfileElevation(profile.points, distance))
      .filter(Number.isFinite);
    return elevations.length
      ? elevations.reduce((sum, elevation) => sum + elevation, 0) / elevations.length
      : null;
  };
  const sampleCount = Math.min(1000, Math.max(200, longestRecording?.points.length || 200));
  const averageProfile = Array.from({ length: sampleCount }, (_, index) => {
    const distance = routeDistance * index / (sampleCount - 1);
    return { distance, elevation: getAverageElevation(distance) };
  }).filter(point => Number.isFinite(point.elevation));
  const x = distance => margin.left + (Math.max(0, Math.min(routeDistance, distance)) / routeDistance) * innerWidth;
  const y = elevation => margin.top + innerHeight - ((elevation - minElevation) / elevationRange) * innerHeight;

  const ns = 'http://www.w3.org/2000/svg';
  for (let i = 0; i <= 4; i++) {
    const elevation = minElevation + elevationRange * i / 4;
    const yPos = y(elevation);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('class', 'grid-line');
    line.setAttribute('x1', margin.left); line.setAttribute('x2', width - margin.right);
    line.setAttribute('y1', yPos); line.setAttribute('y2', yPos);
    elements.chart.appendChild(line);
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('class', 'axis-label');
    label.setAttribute('x', 0); label.setAttribute('y', yPos + 3);
    label.textContent = `${Math.round(elevation)} m`;
    elements.chart.appendChild(label);
  }

  for (let i = 0; i <= 4; i++) {
    const distance = routeDistance * i / 4;
    const xPos = x(distance);
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('class', 'axis-label');
    label.setAttribute('text-anchor', i === 0 ? 'start' : i === 4 ? 'end' : 'middle');
    label.setAttribute('x', xPos); label.setAttribute('y', height - 4);
    label.textContent = formatDistance(distance);
    elements.chart.appendChild(label);
  }

  const hoverLine = document.createElementNS(ns, 'line');
  hoverLine.setAttribute('class', 'hover-line');
  hoverLine.setAttribute('id', 'chartHoverLine');
  hoverLine.setAttribute('y1', margin.top); hoverLine.setAttribute('y2', margin.top + innerHeight);
  hoverLine.style.display = 'none';
  elements.chart.appendChild(hoverLine);

  if (averageProfile.length) {
    const lineData = averageProfile.map(point => `${x(point.distance)},${y(point.elevation)}`).join(' ');
    const areaData = `${x(averageProfile[0].distance)},${margin.top + innerHeight} ${lineData} ${x(averageProfile.at(-1).distance)},${margin.top + innerHeight}`;
    const area = document.createElementNS(ns, 'polygon');
    area.setAttribute('class', 'elevation-area');
    area.setAttribute('fill', '#6f9a8d');
    area.setAttribute('points', areaData);
    elements.chart.appendChild(area);

    const line = document.createElementNS(ns, 'polyline');
    line.setAttribute('class', 'elevation-line average-elevation-line');
    line.setAttribute('stroke', '#55796f');
    line.setAttribute('stroke-width', '2.5');
    line.setAttribute('points', lineData);
    elements.chart.appendChild(line);
  }

  getEnabledRecordings().forEach(item => {
    (item.waypoints || []).forEach(waypoint => {
      const distance = routeMapper.mapPoint(waypoint);
      const nearestProfilePoint = averageProfile.reduce((nearest, point) =>
        !nearest || Math.abs(point.distance - distance) < Math.abs(nearest.distance - distance) ? point : nearest,
      null);
      const elevation = getAverageElevation(distance) ?? nearestProfilePoint?.elevation ?? waypoint.ele;
      if (!Number.isFinite(elevation)) return;
      const group = document.createElementNS(ns, 'g');
      group.setAttribute('class', 'chart-waypoint');
      group.setAttribute('transform', `translate(${x(distance) - 9},${y(elevation) - 23})`);
      group.setAttribute('role', 'img');
      group.setAttribute('aria-label', waypoint.name);
      const title = document.createElementNS(ns, 'title');
      title.textContent = waypoint.description
        ? `${waypoint.name}: ${waypoint.description}`
        : waypoint.name;
      group.appendChild(title);
      const pin = document.createElementNS(ns, 'path');
      pin.setAttribute('class', 'chart-waypoint-pin');
      pin.setAttribute('d', 'M9 22S1 13.4 1 8a8 8 0 1 1 16 0c0 5.4-8 14-8 14Z');
      pin.setAttribute('fill', item.color);
      group.appendChild(pin);
      const center = document.createElementNS(ns, 'circle');
      center.setAttribute('cx', '9');
      center.setAttribute('cy', '8');
      center.setAttribute('r', '2.5');
      center.setAttribute('fill', '#fff');
      group.appendChild(center);
      elements.chart.appendChild(group);
    });
  });

  getEnabledRecordings().forEach(item => {
    const marker = document.createElementNS(ns, 'circle');
    marker.setAttribute('class', 'replay-position-marker');
    marker.setAttribute('r', item.id === selectedId ? '5' : '4');
    marker.setAttribute('fill', item.color);
    marker.setAttribute('stroke', '#fbfcfa');
    marker.setAttribute('stroke-width', '2');
    marker.setAttribute('data-recording-id', item.id);
    marker.style.display = 'none';
    elements.chart.appendChild(marker);
    chartReplayMarkers.set(item.id, marker);
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('class', 'replay-distance-label');
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('fill', item.color);
    label.setAttribute('data-recording-id', item.id);
    label.style.display = 'none';
    elements.chart.appendChild(label);
    chartReplayLabels.set(item.id, label);
    chartReplayPositionFor.set(item.id, point => {
      const distance = routePosition(item, point);
      const elevation = getAverageElevation(distance);
      return Number.isFinite(elevation) ? { x: x(distance), y: y(elevation), distance } : null;
    });
  });

  elements.chart.onmousemove = event => {
    const bounds = elements.chart.getBoundingClientRect();
    const svgX = (event.clientX - bounds.left) * width / bounds.width;
    const svgY = (event.clientY - bounds.top) * height / bounds.height;
    const distance = Math.max(0, Math.min(routeDistance, (svgX - margin.left) / innerWidth * routeDistance));
    const elevation = getAverageElevation(distance);
    if (!Number.isFinite(elevation)) return;
    let nearest = null;
    let nearestDistance = Infinity;
    chartRecordings.forEach(item => item.points.forEach(point => {
      const pointX = x(routePosition(item.recording, point));
      const pointY = y(point.ele);
      const screenDistance = (pointX - svgX) ** 2 + (pointY - svgY) ** 2;
      if (screenDistance < nearestDistance) {
        nearestDistance = screenDistance;
        nearest = { recording: item.recording, point };
      }
    }));
    if (!nearest) return;
    const displayX = x(distance);
    hoverLine.setAttribute('x1', displayX);
    hoverLine.setAttribute('x2', displayX);
    hoverLine.style.display = 'block';
    if (mapMarker) map.removeLayer(mapMarker);
    const icon = L.divIcon({ className: '', html: `<div class="map-marker-dot" style="background:${nearest.recording.color}"></div>`, iconSize: [12, 12] });
    mapMarker = L.marker([nearest.point.lat, nearest.point.lon], { icon }).addTo(map);
  };
}

function highlightChartPoint(recording, point) {
  const hoverLine = document.querySelector('#chartHoverLine');
  if (!hoverLine) return;
  const rect = elements.chart.getBoundingClientRect();
  const width = rect.width || 300;
  const marginLeft = 42;
  const innerWidth = width - marginLeft - 8;
  const longestRecording = getLongestRecording();
  const routeDistance = longestRecording?.distance || 1;
  const routeMapper = createRoutePositionMapper(longestRecording);
  const distance = longestRecording?.id === recording.id
    ? point.distance
    : chartRoutePositions.get(point) ?? routeMapper.mapPoint(point);
  const xPosition = marginLeft + (Math.max(0, Math.min(routeDistance, distance)) / routeDistance) * innerWidth;
  const viewWidth = parseFloat(elements.chart.getAttribute('viewBox')?.split(' ')[2] || width);
  const scaled = xPosition * viewWidth / width;
  hoverLine.setAttribute('x1', scaled);
  hoverLine.setAttribute('x2', scaled);
  hoverLine.style.display = 'block';
}

elements.dropZone.addEventListener('click', () => elements.fileInput.click());
elements.dropZone.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') elements.fileInput.click();
});
elements.fileInput.addEventListener('change', event => {
  handleFiles(event.target.files);
  setSidebarOpen(false);
});
['dragenter', 'dragover'].forEach(type => elements.dropZone.addEventListener(type, event => {
  event.preventDefault();
  elements.dropZone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach(type => elements.dropZone.addEventListener(type, event => {
  event.preventDefault();
  elements.dropZone.classList.remove('dragging');
}));
elements.dropZone.addEventListener('drop', event => handleFiles(event.dataTransfer.files));

elements.clearAll.addEventListener('click', () => {
  if (!recordings.length || !confirm('Remove all recordings from this browser?')) return;
  recordings = [];
  selectedId = null;
  stopReplay(true);
  saveRecordings();
  render(true);
});

elements.replayButton.addEventListener('click', toggleReplay);
elements.menuButton.addEventListener('click', () => {
  setSidebarOpen(elements.menuButton.getAttribute('aria-expanded') !== 'true');
});
elements.sidebarBackdrop.addEventListener('click', () => {
  setSidebarOpen(false);
  elements.menuButton.focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && elements.menuButton.getAttribute('aria-expanded') === 'true') {
    setSidebarOpen(false);
    elements.menuButton.focus();
  }
});
document.querySelectorAll('input[name="replaySyncMode"]').forEach(radio => {
  radio.addEventListener('change', event => {
    replaySyncMode = event.target.value;
    stopReplay(true);
  });
});
elements.replayRange.addEventListener('input', event => {
  stopReplay(false);
  replayElapsed = Number(event.target.value);
  updateReplayUi();
});
elements.replaySpeed.addEventListener('change', event => {
  replaySpeed = Number(event.target.value);
});

function setMapPanelSize(clientY) {
  if (mobileLayout.matches) {
    elements.workspace.style.gridTemplateRows = '';
    return;
  }
  const workspaceRect = elements.workspace.getBoundingClientRect();
  const availableHeight = elements.workspace.clientHeight - elements.panelDivider.offsetHeight;
  const minimumMapHeight = availableHeight * 0.2;
  const maximumMapHeight = availableHeight * 0.8;
  const mapHeight = Math.max(minimumMapHeight, Math.min(maximumMapHeight, clientY - workspaceRect.top));
  const chartHeight = availableHeight - mapHeight;
  const minimumMapTrackHeight = Math.min(120, minimumMapHeight);
  const minimumChartTrackHeight = Math.min(180, minimumMapHeight);
  elements.workspace.style.gridTemplateRows = `minmax(${minimumMapTrackHeight}px, ${mapHeight}fr) 10px minmax(${minimumChartTrackHeight}px, ${chartHeight}fr)`;
  elements.panelDivider.setAttribute('aria-valuemin', String(Math.ceil(minimumMapHeight / availableHeight * 100)));
  elements.panelDivider.setAttribute('aria-valuemax', String(Math.floor(maximumMapHeight / availableHeight * 100)));
  elements.panelDivider.setAttribute('aria-valuenow', String(Math.round(mapHeight / availableHeight * 100)));
}

elements.panelDivider.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  elements.panelDivider.setPointerCapture(event.pointerId);
  setMapPanelSize(event.clientY);
});
elements.panelDivider.addEventListener('pointermove', event => {
  if (elements.panelDivider.hasPointerCapture(event.pointerId)) setMapPanelSize(event.clientY);
});
elements.panelDivider.addEventListener('keydown', event => {
  const currentValue = Number(elements.panelDivider.getAttribute('aria-valuenow'));
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    const direction = event.key === 'ArrowUp' ? -1 : 1;
    const workspaceRect = elements.workspace.getBoundingClientRect();
    const availableHeight = elements.workspace.clientHeight - elements.panelDivider.offsetHeight;
    setMapPanelSize(workspaceRect.top + availableHeight * (currentValue / 100 + direction * 0.02));
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    const workspaceRect = elements.workspace.getBoundingClientRect();
    const availableHeight = elements.workspace.clientHeight - elements.panelDivider.offsetHeight;
    setMapPanelSize(workspaceRect.top + availableHeight * (event.key === 'Home' ? 0.2 : 0.8));
  }
});

const layoutObserver = new ResizeObserver(entries => {
  entries.forEach(entry => {
    if (entry.target === elements.chart.parentElement) renderChart();
    if (entry.target.id === 'map') map.invalidateSize();
  });
});
layoutObserver.observe(elements.chart.parentElement);
layoutObserver.observe(document.querySelector('#map'));

const workspaceBounds = elements.workspace.getBoundingClientRect();
const usableWorkspaceHeight = elements.workspace.clientHeight - elements.panelDivider.offsetHeight;
setMapPanelSize(workspaceBounds.top + usableWorkspaceHeight * 0.62);

window.addEventListener('resize', () => {
  if (mobileLayout.matches) {
    elements.workspace.style.gridTemplateRows = '';
  }
  if (!mobileLayout.matches && elements.menuButton.getAttribute('aria-expanded') === 'true') {
    setSidebarOpen(false);
  }
  map.invalidateSize();
  renderChart();
});

render(true);
