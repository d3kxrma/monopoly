# Music Styles

This directory stores background music styles for the game.

Every subfolder inside `music/` is automatically discovered by the server as a separate music style and appears in the style selector in the UI settings. All audio tracks inside a style folder play in a loop.

## Structure

```text
music/
  default/          # Default music (tracked in git)
    01-lounge.mp3
    02-lounge.mp3
  jazz/             # Custom style (ignored by git)
    track-1.mp3
    track-2.mp3
```

- Supported formats: `.mp3`, `.ogg`, `.wav`, `.m4a`, `.aac`, `.flac`, `.webm`.
- Tracks inside a folder are sorted naturally by filename (e.g. `1`, `2`, `10`) and looped continuously.
- If `music/default/` contains no audio files, the **Default** style falls back to the built-in background synth music.
- Only `music/default/` and this README are tracked in git; all other subfolders in `music/` are listed in `.gitignore`.
