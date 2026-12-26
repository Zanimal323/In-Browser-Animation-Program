# Flipbook Studio

A lightweight, dependency-free drawing and frame-animation app that runs in your browser.

## Run it

Open `index.html` in a modern browser. Frames last for the current page session. Saved and recent colors persist in local storage.

## Features

- Pen with adjustable brush size, fill bucket, eyedropper, and drag-to-outline lasso fill.
- Color picker with editable hex values, recent colors, and saved swatches.
- Frame timeline with new, duplicate, delete, and drag-to-reorder actions.
- Sound mode for uploading audio files, previewing them, and adding cues to specific frames.
- Onion skin for one or two preceding frames.
- Animation playback with adjustable speed from 1 to 24 FPS.
- Download the animation as WebM, or MP4 when that is the browser's supported format.

Sound files and cues are kept in memory for the current page session. A cue plays when animation playback reaches its frame. Video exports contain the animation visuals but not its sound cues.

## Publish with GitHub Pages

The included GitHub Actions workflow deploys this static site whenever changes are pushed to `main`. Enable GitHub Pages for the repository and select **GitHub Actions** as the build and deployment source. The repository must be public for anyone to access the site on a GitHub Free plan.

## Keyboard shortcuts

- `Space`: play or pause.
- `Z` or `Ctrl+Z`: undo the last drawing or timeline action.
- `N`: add a blank frame after the current frame.
- `Left` / `Right`: move between frames.
- `B`: pen, `G`: fill bucket, `I`: eyedropper, `L`: lasso fill.
