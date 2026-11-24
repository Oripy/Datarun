# Project description

Datarun is a tool to visualise and compare recordings of running sessions.

## App

The App is a single page showing on the top right a map (using most of the screen, tiles from OpenStreetMap or similar), on the bottom right an elevation chart (with synchronized time on the x axis) and on the left an area with the menu buttons, a scrollable list of traces uploaded by the user (if any) and a drag and drop area where the user will be able to upload new traces.

When a user uploads a new trace, this trace is added to the map. The user can click on a point of the trace to see the corresponding elevation and position of the run on the elevation chart.

The recording list scrolls independently from the drag-and-drop area, keeping the upload area visible even when several recordings are present.

The app provides synchronized replay controls below the elevation chart. Each run starts at elapsed time zero, regardless of its calendar date or time, and runs progress together using their own recorded timestamps. The shared timeline lasts as long as the longest run; shorter runs stop when they end. Runs can be played or paused at 30×, 60×, or 120× speed. The replay timeline can be scrubbed manually, and the current position marker is displayed on each run while it is active.

## Requirements

All user data stays in browser storage (for example, Local Storage). GPX files are parsed and processed only in the browser and are never uploaded to a server.