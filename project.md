# Project description

Datarun is a tool to visualise and compare recordings of running sessions.

## App

The App is a single page showing on the top right a map (using most of the screen, tiles from OpenStreetMap or similar), on the bottom right an elevation chart (with distance along the longest run on the x axis) and on the left an area with the menu buttons, a scrollable list of traces uploaded by the user (if any) and a drag and drop area where the user will be able to upload new traces.

When a user uploads a new trace, this trace is added to the map. The user can click on a point of the trace to see the corresponding elevation and position of the run on the elevation chart.

If a GPX file contains waypoints, pins are shown at their locations on the map and elevation chart. Waypoint names and descriptions are available from the pins.

The recording list scrolls independently from the drag-and-drop area, keeping the upload area visible even when several recordings are present.

The elevation chart shows a single average profile, synchronized by route position: the longest run defines the distance scale, and points from the other runs are projected to their nearest position on that route before elevations are averaged. During replay, each run's colored dot follows its route position on the shared average profile. Each active dot except the slowest displays its distance lead over the slowest run in kilometers. Replay remains time-based: each run starts at elapsed time zero, regardless of its calendar date or time, and runs progress together using their own recorded timestamps. The shared replay timeline lasts as long as the longest run; shorter runs stop when they end. Runs can be played or paused at 30×, 60×, or 120× speed. The replay timeline can be scrubbed manually.

## Requirements

All user data stays in browser storage (for example, Local Storage). GPX files are parsed and processed only in the browser and are never uploaded to a server.